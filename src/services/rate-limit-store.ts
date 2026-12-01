import type { RedisClientType } from '@redis/client'

export interface HitResult {
  /** Requests counted in the current window, including this one. */
  count: number
  /** Milliseconds until the window resets. */
  resetInMs: number
}

/** Fixed-window counters keyed by an opaque string. */
export interface RateLimitStore {
  readonly kind: 'memory' | 'redis'
  /** Atomically counts one request; starts a new window when the previous one expired. */
  hit(key: string, windowMs: number): Promise<HitResult>
  /** Un-counts one request (used to ignore successful sign-ins). Never goes below zero. */
  undo(key: string): Promise<void>
  /** Removes every counter whose key starts with `prefix`. */
  reset(prefix: string): Promise<void>
}

/**
 * Per-process counters. Correct for exactly one API instance; with several
 * instances every instance would allow the full limit.
 */
export class MemoryRateLimitStore implements RateLimitStore {
  readonly kind = 'memory' as const
  private buckets = new Map<string, { count: number; resetAt: number }>()

  constructor(sweepEveryMs = 60_000) {
    const sweep = setInterval(() => {
      const now = Date.now()
      for (const [key, bucket] of this.buckets) if (bucket.resetAt <= now) this.buckets.delete(key)
    }, sweepEveryMs)
    sweep.unref()
  }

  async hit(key: string, windowMs: number): Promise<HitResult> {
    const now = Date.now()
    let bucket = this.buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs }
      this.buckets.set(key, bucket)
    }
    bucket.count += 1
    return { count: bucket.count, resetInMs: bucket.resetAt - now }
  }

  async undo(key: string): Promise<void> {
    const bucket = this.buckets.get(key)
    if (bucket && bucket.count > 0) bucket.count -= 1
  }

  async reset(prefix: string): Promise<void> {
    for (const key of this.buckets.keys()) if (key.startsWith(prefix)) this.buckets.delete(key)
  }
}

/**
 * INCR and the expiry are applied in one Lua script, so concurrent requests on any
 * instance see one consistent count and a key can never be left without an expiry
 * (which would block an account forever).
 */
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`

/** Decrements only an existing, positive counter and keeps its expiry. */
const UNDO_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`

export type RedisClient = RedisClientType

/** The Redis commands the store needs (keeps it testable without a server). */
export interface RedisCommands {
  eval(script: string, options: { keys: string[]; arguments?: string[] }): Promise<unknown>
  scanIterator(options: { MATCH: string; COUNT: number }): AsyncIterable<string[]>
  del(keys: string[]): Promise<unknown>
}

export const redisCommands = (client: RedisClient): RedisCommands => ({
  eval: (script, options) => client.eval(script, options),
  scanIterator: (options) => client.scanIterator(options),
  del: (keys) => client.del(keys),
})

/**
 * A Redis that is reachable but not answering (paused, partitioned, overloaded) would
 * otherwise make requests hang; the timeout turns that into a store error so the
 * limiter's fail-closed/fail-open policy applies.
 */
const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Redis did not answer within ${ms}ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })

export class RedisRateLimitStore implements RateLimitStore {
  readonly kind = 'redis' as const

  constructor(
    private readonly client: RedisCommands,
    private readonly namespace = 'roomboy:rl:',
    private readonly timeoutMs = 1_500
  ) {}

  async hit(key: string, windowMs: number): Promise<HitResult> {
    const reply = await withTimeout(
      this.client.eval(HIT_SCRIPT, { keys: [this.namespace + key], arguments: [String(windowMs)] }),
      this.timeoutMs
    )
    if (!Array.isArray(reply) || reply.length !== 2) {
      throw new Error('Unexpected reply from Redis rate-limit script')
    }
    return { count: Number(reply[0]), resetInMs: Number(reply[1]) }
  }

  async undo(key: string): Promise<void> {
    await withTimeout(this.client.eval(UNDO_SCRIPT, { keys: [this.namespace + key] }), this.timeoutMs)
  }

  async reset(prefix: string): Promise<void> {
    for await (const keys of this.client.scanIterator({ MATCH: `${this.namespace}${prefix}*`, COUNT: 100 })) {
      if (keys.length > 0) await this.client.del(keys)
    }
  }
}
