import { Request, Response, NextFunction } from 'express'
import { TooManyRequestsError } from '@/constants/app-error.js'

interface Bucket {
  count: number
  resetAt: number
}

export interface RateLimitOptions {
  windowMs: number
  max: number
  /** Builds the bucket key; defaults to the client IP. */
  key?: (req: Request) => string
  message?: string
}

/**
 * Small fixed-window, in-memory rate limiter.
 *
 * Sufficient for a single API instance. If the API is scaled horizontally the
 * counters are per instance; move them to a shared store (e.g. Redis) then.
 */
export const createRateLimiter = (options: RateLimitOptions) => {
  const buckets = new Map<string, Bucket>()
  const keyOf = options.key ?? ((req: Request) => req.ip ?? 'unknown')

  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key)
    }
  }, options.windowMs)
  sweep.unref()

  const middleware = (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    const key = keyOf(req)
    let bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs }
      buckets.set(key, bucket)
    }
    bucket.count += 1

    res.setHeader('RateLimit-Limit', String(options.max))
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - bucket.count)))

    if (bucket.count > options.max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)))
      return next(new TooManyRequestsError(options.message))
    }
    next()
  }

  return Object.assign(middleware, { reset: () => buckets.clear() })
}

const emailOf = (req: Request): string => {
  const email: unknown = req.body?.email
  return typeof email === 'string' ? email.toLowerCase().trim() : ''
}

/** Brute-force protection: per IP+email and per IP. */
export const signinLimiterPerAccount = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  key: (req) => `${req.ip}|${emailOf(req)}`,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
})

export const signinLimiterPerIp = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
})

export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100,
})
