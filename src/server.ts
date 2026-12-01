import 'dotenv/config' // Load env vars BEFORE everything else
import type { Server } from 'http'
import { loadEnv, EnvValidationError, getAllowedOrigins } from '@/config/env.js'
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

  await connectDB()
  await seedAdmin()

  const backfilled = await new PropertyService().backfillSlugs()
  if (backfilled > 0) console.log(`ℹ️  Generated slugs for ${backfilled} existing properties`)

  const app = createApp()
  const server: Server = app.listen(env.PORT, () => {
    console.log('----------------------------------------')
    console.log(`🚀 Env: ${env.NODE_ENV}`)
    console.log(`🚀 Server running on port ${env.PORT}`)
    console.log(`🚀 Allowed origins: ${getAllowedOrigins().join(', ')}`)
    console.log('----------------------------------------')
  })

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down…`)
    server.close(() => {
      disconnectDB()
        .catch((error) => console.error('Error while disconnecting MongoDB', error))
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
