import { createHash } from 'crypto'
import { Request, Response, NextFunction } from 'express'
import { ServiceUnavailableError, TooManyRequestsError } from '@/constants/app-error.js'
import { MemoryRateLimitStore, RateLimitStore } from '@/services/rate-limit-store.js'

export interface RateLimitOptions {
  /** Unique name; part of every counter key. */
  name: string
  windowMs: number
  max: number
  /** Builds the bucket key; defaults to the client IP (see TRUST_PROXY). */
  key?: (req: Request) => string
  /** Do not count requests that end with a status below 400. */
  skipSuccessful?: boolean
  /**
   * What to do when the counter store is unreachable:
   * - "closed": reject with 503 (security-critical limits such as sign-in);
   * - "open": log and let the request through (limits that only protect capacity).
   */
  onStoreError: 'closed' | 'open'
  message?: string
}

// Replaced at startup by configureRateLimitStore() (see server.ts). Production must
// choose a store explicitly; the env validation enforces that.
let store: RateLimitStore = new MemoryRateLimitStore()

export const configureRateLimitStore = (next: RateLimitStore) => {
  store = next
}

export const getRateLimitStore = () => store

/** Counter keys never contain raw emails/IPs. */
const hashKey = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 32)

export const createRateLimiter = (options: RateLimitOptions) => {
  const keyOf = options.key ?? ((req: Request) => req.ip ?? 'unknown')
  const prefix = `${options.name}:`

  const middleware = async (req: Request, res: Response, next: NextFunction) => {
    const key = prefix + hashKey(keyOf(req))
    const current = store

    let result
    try {
      result = await current.hit(key, options.windowMs)
    } catch (error) {
      console.error(`Rate limiter "${options.name}" store error:`, error instanceof Error ? error.message : error)
      if (options.onStoreError === 'open') return next()
      return next(
        new ServiceUnavailableError('Sign-in is temporarily unavailable. Please try again shortly.', 'RATE_LIMIT_UNAVAILABLE')
      )
    }

    res.setHeader('RateLimit-Limit', String(options.max))
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - result.count)))

    if (result.count > options.max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(result.resetInMs / 1000))))
      return next(new TooManyRequestsError(options.message))
    }

    if (options.skipSuccessful) {
      res.once('finish', () => {
        if (res.statusCode >= 400) return
        current.undo(key).catch((error: unknown) => {
          console.error(`Rate limiter "${options.name}" undo failed:`, error instanceof Error ? error.message : error)
        })
      })
    }
    next()
  }

  return Object.assign(middleware, { reset: () => store.reset(prefix) })
}

const emailOf = (req: Request): string => {
  const email: unknown = req.body?.email
  return typeof email === 'string' ? email.toLowerCase().trim() : ''
}

const SIGNIN_MESSAGE = 'Too many sign-in attempts. Please wait 15 minutes and try again.'

/**
 * Brute-force protection per account, independent of the client IP, so rotating
 * IPs or a spoofed X-Forwarded-For cannot bypass it. Only failed attempts count,
 * so the owner can still sign in once while an attack is not in progress.
 */
export const signinLimiterPerAccount = createRateLimiter({
  name: 'signin-account',
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: (req) => emailOf(req),
  skipSuccessful: true,
  onStoreError: 'closed',
  message: SIGNIN_MESSAGE,
})

/** Additional limit per client IP across all accounts. */
export const signinLimiterPerIp = createRateLimiter({
  name: 'signin-ip',
  windowMs: 15 * 60 * 1000,
  max: 30,
  onStoreError: 'closed',
  message: SIGNIN_MESSAGE,
})

/** Capacity protection for refresh/logout/me; failing open keeps sessions working. */
export const authLimiter = createRateLimiter({
  name: 'auth-ip',
  windowMs: 15 * 60 * 1000,
  max: 100,
  onStoreError: 'open',
})

/** Upload signatures per admin user. */
export const uploadSignatureLimiter = createRateLimiter({
  name: 'upload-signature',
  windowMs: 15 * 60 * 1000,
  max: 120,
  key: (req) => req.user?.userId ?? req.ip ?? 'unknown',
  onStoreError: 'open',
  message: 'Too many uploads. Please wait a few minutes and try again.',
})
