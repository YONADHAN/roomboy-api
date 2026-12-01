import mongoose from 'mongoose'
import { getEnv } from '@/config/env.js'

mongoose.set('strictQuery', true)

/** Strips credentials from a MongoDB URI so it can be logged safely. */
export const redactMongoUri = (uri: string): string =>
  uri.replace(/^(mongodb(?:\+srv)?:\/\/)[^@/]+@/, '$1<credentials>@')

export const connectDB = async (): Promise<void> => {
  const { MONGODB_URI } = getEnv()

  mongoose.connection.on('disconnected', () => console.warn('⚠️  MongoDB disconnected'))
  mongoose.connection.on('reconnected', () => console.log('✅ MongoDB reconnected'))
  mongoose.connection.on('error', (error) => console.error('❌ MongoDB error:', error.message))

  try {
    // Indexes are created explicitly (and verified) by ensureIndexes() at startup.
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10_000, autoIndex: false })
    console.log(`✅ MongoDB connected (${redactMongoUri(MONGODB_URI)})`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(
      `Could not connect to MongoDB at ${redactMongoUri(MONGODB_URI)}: ${message}. ` +
        'Check MONGODB_URI, network access/IP allow-list and credentials.'
    )
  }
}

export const disconnectDB = async (): Promise<void> => {
  await mongoose.disconnect()
}
