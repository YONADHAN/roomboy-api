import 'dotenv/config' // Load env vars BEFORE everything else
import type { Server } from 'http'
import {
  loadEnv,
  EnvValidationError,
  getAllowedOrigins,
  getCloudinaryConfig,
  rateLimitStoreKind,
} from '@/config/env.js'
import { connectDB, disconnectDB } from '@/config/db.js'

const startServer = async () => {
  let env
  try {
    env = loadEnv()
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(`❌ ${error.message}`)
      console.error('   Copy .env.example to .env and fill in the values, then restart.')
      process.exit(1)
    }
    throw error
  }

  // Imported after env validation so modules never run with missing configuration.
  const { createApp } = await import('@/app.js')
  const { seedAdmin } = await import('@/services/admin.seed.js')
  const { PropertyService } = await import('@/services/property.service.js')

  const { ensureIndexes } = await import('@/config/indexes.js')
  const { connectRedis } = await import('@/config/redis.js')
  const { configureRateLimitStore } = await import('@/middlewares/rate-limit.middleware.js')
  const { RedisRateLimitStore, MemoryRateLimitStore, redisCommands } = await import('@/services/rate-limit-store.js')
  const { startUploadCleanup } = await import('@/services/upload.service.js')

  // Rate-limit counters: Redis is shared by all instances. Production never falls back
  // to memory on its own (env validation requires REDIS_URL or RATE_LIMIT_STORE=memory),
  // and an unreachable Redis stops the startup instead of silently degrading.
  let redis: Awaited<ReturnType<typeof connectRedis>> | null = null
  if (rateLimitStoreKind(env) === 'redis' && env.REDIS_URL) {
    redis = await connectRedis(env.REDIS_URL)
    configureRateLimitStore(new RedisRateLimitStore(redisCommands(redis)))
  } else {
    configureRateLimitStore(new MemoryRateLimitStore())
    if (env.NODE_ENV === 'production') {
      console.warn('⚠️  RATE_LIMIT_STORE=memory: rate limits are per instance. Run a single instance only.')
    }
  }

  await connectDB()

  // Slugs first: the unique slug index cannot be built while legacy rows lack one.
  const backfilled = await new PropertyService().backfillSlugs()
  if (backfilled > 0) console.log(`ℹ️  Generated slugs for ${backfilled} existing properties`)

  await ensureIndexes()
  await seedAdmin()

  const cloudinary = getCloudinaryConfig(env)
  const stopCleanup = cloudinary ? startUploadCleanup() : () => undefined
  if (!cloudinary) console.warn('⚠️  Cloudinary is not configured: image uploads are disabled.')

  const app = createApp()
  const server: Server = app.listen(env.PORT, () => {
    console.log('----------------------------------------')
    console.log(`🚀 Env: ${env.NODE_ENV}`)
    console.log(`🚀 Server running on port ${env.PORT}`)
    console.log(`🚀 Allowed origins: ${getAllowedOrigins().join(', ')}`)
    console.log(`🚀 Rate limit store: ${redis ? 'redis' : 'memory'}`)
    console.log('----------------------------------------')
  })

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down…`)
    stopCleanup()
    server.close(() => {
      Promise.all([disconnectDB(), redis?.close()])
        .catch((error) => console.error('Error while disconnecting', error))
        .finally(() => process.exit(0))
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason)
})

startServer().catch((error) => {
  console.error('❌ Failed to start server:', error instanceof Error ? error.message : error)
  process.exit(1)
})
