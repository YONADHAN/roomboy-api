import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEnv, EnvValidationError, durationToMs, rateLimitStoreKind, getCloudinaryConfig } from '@/config/env.js'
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

/** Settings production additionally requires (shared rate limiting, signed uploads). */
const PROD_SERVICES = {
  REDIS_URL: 'redis://127.0.0.1:6379',
  CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  CLOUDINARY_API_KEY: '123456789012345',
  CLOUDINARY_API_SECRET: 'cloudinary-test-secret',
}

test('production requires Redis (or an explicit memory store) and Cloudinary', () => {
  const prod = { ...base, NODE_ENV: 'production', ADMIN_URL: 'https://admin.example.com', FRONTEND_URL: 'https://www.example.com' }
  assert.throws(() => parseEnv(prod), /REDIS_URL is required in production/)
  assert.throws(() => parseEnv(prod), /CLOUDINARY_API_SECRET are required in production/)

  const ok = parseEnv({ ...prod, ...PROD_SERVICES })
  assert.equal(rateLimitStoreKind(ok), 'redis')
  assert.equal(getCloudinaryConfig(ok)?.folder, 'roomboy/properties')

  const { REDIS_URL: _r, ...withoutRedis } = PROD_SERVICES
  const single = parseEnv({ ...prod, ...withoutRedis, RATE_LIMIT_STORE: 'memory' })
  assert.equal(rateLimitStoreKind(single), 'memory')

  assert.throws(
    () => parseEnv({ ...prod, ...PROD_SERVICES, CLOUDINARY_API_URL: 'http://127.0.0.1:9999' }),
    /CLOUDINARY_API_URL cannot be overridden in production/
  )
})

test('development defaults to the memory store and allows Cloudinary to be unset', () => {
  const env = parseEnv(base)
  assert.equal(rateLimitStoreKind(env), 'memory')
  assert.equal(getCloudinaryConfig(env), null)
  assert.equal(rateLimitStoreKind(parseEnv({ ...base, REDIS_URL: 'redis://127.0.0.1:6390' })), 'redis')
  assert.throws(() => parseEnv({ ...base, RATE_LIMIT_STORE: 'redis' }), /REDIS_URL is required when RATE_LIMIT_STORE=redis/)
  assert.throws(() => parseEnv({ ...base, REDIS_URL: 'http://cache' }), /REDIS_URL must start with redis/)
  assert.throws(() => parseEnv({ ...base, CLOUDINARY_CLOUD_NAME: 'x' }), /must be set together/)
  assert.throws(() => parseEnv({ ...base, ...PROD_SERVICES, CLOUDINARY_UPLOAD_FOLDER: '../etc' }), /CLOUDINARY_UPLOAD_FOLDER/)
})

test('production rejects localhost and plain-http origins', () => {
  const prod = { ...base, ...PROD_SERVICES, NODE_ENV: 'production', ADMIN_URL: 'https://admin.example.com' }
  assert.throws(() => parseEnv({ ...prod, FRONTEND_URL: 'http://localhost:3000' }), /FRONTEND_URL must only contain public https/)
  assert.throws(() => parseEnv({ ...prod, FRONTEND_URL: 'http://www.example.com' }), /FRONTEND_URL must only contain public https/)
  const env = parseEnv({ ...prod, FRONTEND_URL: 'https://www.example.com' })
  assert.deepEqual(env.FRONTEND_URL, ['https://www.example.com'])
})

test('RENDER=true implies production (unless NODE_ENV is set) and one trusted proxy hop', () => {
  const { NODE_ENV: _n, TRUST_PROXY: _t, ADMIN_URL: _a, FRONTEND_URL: _f, ...rest } = base
  // Missing origins on Render must fail loudly instead of falling back to localhost.
  assert.throws(() => parseEnv({ ...rest, RENDER: 'true' }), /ADMIN_URL is required in production/)

  const urls = { ...PROD_SERVICES, ADMIN_URL: 'https://admin.example.com', FRONTEND_URL: 'https://www.example.com' }
  const env = parseEnv({ ...rest, ...urls, RENDER: 'true' })
  assert.equal(env.NODE_ENV, 'production')
  assert.equal(env.TRUST_PROXY, 1)

  assert.equal(parseEnv({ ...rest, ...urls, RENDER: 'true', NODE_ENV: 'development' }).NODE_ENV, 'development')
})

test('TRUST_PROXY defaults to false and accepts a hop count', () => {
  const { TRUST_PROXY: _t, ...rest } = base
  assert.equal(parseEnv(rest).TRUST_PROXY, false)
  assert.equal(parseEnv({ ...rest, TRUST_PROXY: 'true' }).TRUST_PROXY, 1)
  assert.equal(parseEnv({ ...rest, TRUST_PROXY: '2' }).TRUST_PROXY, 2)
  assert.equal(parseEnv({ ...rest, TRUST_PROXY: '0' }).TRUST_PROXY, false)
  assert.throws(() => parseEnv({ ...rest, TRUST_PROXY: 'yes' }), /TRUST_PROXY/)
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
