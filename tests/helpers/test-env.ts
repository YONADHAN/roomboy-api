import mongoose from 'mongoose'
import { resetEnvCache } from '@/config/env.js'

/** Dummy values for unit/HTTP tests. No database is contacted by these tests. */
export const TEST_ENV = {
  NODE_ENV: 'test',
  PORT: '5000',
  MONGODB_URI: 'mongodb://127.0.0.1:1/roomboy-test-never-connected',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789-abcdefghij',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789-abcdefghij',
  ADMIN_URL: 'http://admin.test',
  FRONTEND_URL: 'http://public.test',
  TRUST_PROXY: 'false',
} as const

export const applyTestEnv = () => {
  for (const key of ['MONGO_URI', 'ADMIN_SEED_EMAIL', 'ADMIN_SEED_PASSWORD']) delete process.env[key]
  Object.assign(process.env, TEST_ENV)
  resetEnvCache()
  // Any accidental DB access fails immediately instead of hanging for 10s.
  mongoose.set('bufferCommands', false)
}
