import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEnv, EnvValidationError, durationToMs } from '@/config/env.js'
import { redactMongoUri } from '@/config/db.js'
import { TEST_ENV } from './helpers/test-env.js'

const base = { ...TEST_ENV, NODE_ENV: 'development' }

test('reports every missing required variable by name', () => {
  assert.throws(
    () => parseEnv({}),
    (error: unknown) => {
      assert.ok(error instanceof EnvValidationError)
      const text = error.problems.join('\n')
      for (const key of ['MONGODB_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
        assert.match(text, new RegExp(`${key} is required`))
      }
      return true
    }
  )
})

test('accepts legacy MONGO_URI when MONGODB_URI is not set', () => {
  const { MONGODB_URI, ...rest } = base
  const env = parseEnv({ ...rest, MONGO_URI: MONGODB_URI })
  assert.equal(env.MONGODB_URI, MONGODB_URI)
})

test('rejects non-mongodb URIs, short secrets and identical secrets', () => {
  assert.throws(() => parseEnv({ ...base, MONGODB_URI: 'http://example.com' }), /MONGODB_URI/)
  assert.throws(() => parseEnv({ ...base, JWT_ACCESS_SECRET: 'short' }), /JWT_ACCESS_SECRET/)
  assert.throws(
    () => parseEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_ACCESS_SECRET }),
    /JWT_REFRESH_SECRET must be different/
  )
})

test('requires ADMIN_URL and FRONTEND_URL in production but defaults them in development', () => {
  const { ADMIN_URL: _a, FRONTEND_URL: _f, ...withoutUrls } = base
  assert.throws(() => parseEnv({ ...withoutUrls, NODE_ENV: 'production' }), /ADMIN_URL is required in production/)

  const dev = parseEnv(withoutUrls)
  assert.deepEqual(dev.ADMIN_URL, ['http://localhost:5173'])
  assert.deepEqual(dev.FRONTEND_URL, ['http://localhost:3000'])
})

test('parses comma-separated origins and strips trailing slashes', () => {
  const env = parseEnv({ ...base, FRONTEND_URL: 'https://a.example.com/, https://b.example.com' })
  assert.deepEqual(env.FRONTEND_URL, ['https://a.example.com', 'https://b.example.com'])
  assert.throws(() => parseEnv({ ...base, FRONTEND_URL: 'javascript:alert(1)' }), /FRONTEND_URL/)
})

test('admin seed variables must be provided together', () => {
  assert.throws(() => parseEnv({ ...base, ADMIN_SEED_EMAIL: 'admin@example.com' }), /must be set together/)
  assert.throws(
    () => parseEnv({ ...base, ADMIN_SEED_EMAIL: 'admin@example.com', ADMIN_SEED_PASSWORD: 'short' }),
    /ADMIN_SEED_PASSWORD/
  )
  const env = parseEnv({ ...base, ADMIN_SEED_EMAIL: 'admin@example.com', ADMIN_SEED_PASSWORD: 'a-long-enough-password' })
  assert.equal(env.ADMIN_SEED_EMAIL, 'admin@example.com')
})

test('empty values are treated as unset', () => {
  const env = parseEnv({ ...base, ADMIN_SEED_EMAIL: '', ADMIN_SEED_PASSWORD: '' })
  assert.equal(env.ADMIN_SEED_EMAIL, undefined)
})

test('token expiry durations are validated and converted', () => {
  assert.equal(durationToMs('15m'), 15 * 60 * 1000)
  assert.equal(durationToMs('30d'), 30 * 24 * 60 * 60 * 1000)
  assert.throws(() => parseEnv({ ...base, ACCESS_TOKEN_EXPIRY: '15 minutes' }), /ACCESS_TOKEN_EXPIRY/)
})

test('MongoDB credentials are redacted before logging', () => {
  assert.equal(
    redactMongoUri('mongodb+srv://user:p%40ss@cluster0.example.net/db'),
    'mongodb+srv://<credentials>@cluster0.example.net/db'
  )
  assert.equal(redactMongoUri('mongodb://localhost:27017/db'), 'mongodb://localhost:27017/db')
})
