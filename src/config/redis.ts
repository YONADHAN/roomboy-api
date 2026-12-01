import { createClient } from '@redis/client'
import type { RedisClient } from '@/services/rate-limit-store.js'

/** Strips credentials from a Redis URL so it can be logged safely. */
export const redactRedisUrl = (url: string): string => url.replace(/^(rediss?:\/\/)[^@/]+@/, '$1<credentials>@')

/**
 * Connects to Redis and fails if it is unreachable at startup. Afterwards the client
 * reconnects on its own; commands issued while disconnected fail fast (no offline
 * queue), so rate limiters can apply their fail-open/fail-closed policy immediately.
 */
export const connectRedis = async (url: string): Promise<RedisClient> => {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => Math.min(retries * 200, 5_000),
    },
  }) as RedisClient

  let lastError = ''
  client.on('error', (error: Error) => {
    // Log each distinct error once instead of on every reconnect attempt.
    if (error.message !== lastError) console.error('❌ Redis error:', error.message)
    lastError = error.message
  })
  client.on('ready', () => {
    if (lastError) console.log('✅ Redis reconnected')
    lastError = ''
  })

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('timed out after 10s')), 10_000).unref()
  )
  try {
    await Promise.race([client.connect(), timeout])
  } catch (error) {
    client.destroy()
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Could not connect to Redis at ${redactRedisUrl(url)}: ${message}`)
  }
  console.log(`✅ Redis connected (${redactRedisUrl(url)})`)
  return client
}
