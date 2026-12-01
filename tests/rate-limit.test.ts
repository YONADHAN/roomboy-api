import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response, NextFunction } from 'express'
import { EventEmitter } from 'node:events'
import { applyTestEnv } from './helpers/test-env.js'
import { configureRateLimitStore, createRateLimiter } from '@/middlewares/rate-limit.middleware.js'
import { MemoryRateLimitStore, RateLimitStore, RedisRateLimitStore, RedisCommands } from '@/services/rate-limit-store.js'
import { ServiceUnavailableError, TooManyRequestsError } from '@/constants/app-error.js'

applyTestEnv()
after(() => configureRateLimitStore(new MemoryRateLimitStore()))

const fakeRes = () => {
  const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string>; setHeader: (k: string, v: string) => void }
  res.statusCode = 200
  res.headers = {}
  res.setHeader = (k, v) => {
    res.headers[k] = v
  }
  return res
}

const call = async (middleware: (req: Request, res: Response, next: NextFunction) => unknown, res = fakeRes()) => {
  let nextArg: unknown = 'not-called'
  await middleware({ ip: '203.0.113.9', body: {} } as Request, res as unknown as Response, (arg?: unknown) => {
    nextArg = arg
  })
  return { nextArg, res }
}

test('memory store: counts within a window and starts a new one after expiry', async () => {
  const store = new MemoryRateLimitStore()
  assert.equal((await store.hit('k', 50)).count, 1)
  assert.equal((await store.hit('k', 50)).count, 2)
  await store.undo('k')
  assert.equal((await store.hit('k', 50)).count, 2)
  await new Promise((r) => setTimeout(r, 60))
  assert.equal((await store.hit('k', 50)).count, 1)
})

test('limiter rejects with 429 and Retry-After once the limit is exceeded', async () => {
  configureRateLimitStore(new MemoryRateLimitStore())
  const limiter = createRateLimiter({ name: 't429', windowMs: 60_000, max: 2, onStoreError: 'closed' })
  assert.equal((await call(limiter)).nextArg, undefined)
  assert.equal((await call(limiter)).nextArg, undefined)
  const { nextArg, res } = await call(limiter)
  assert.ok(nextArg instanceof TooManyRequestsError)
  assert.ok(Number(res.headers['Retry-After']) >= 1)
})

const brokenStore: RateLimitStore = {
  kind: 'redis',
  hit: async () => {
    throw new Error('ECONNREFUSED')
  },
  undo: async () => undefined,
  reset: async () => undefined,
}

test('store outage: security limiters fail closed (503), capacity limiters fail open', async () => {
  configureRateLimitStore(brokenStore)
  const closed = createRateLimiter({ name: 'tc', windowMs: 1000, max: 5, onStoreError: 'closed' })
  const open = createRateLimiter({ name: 'to', windowMs: 1000, max: 5, onStoreError: 'open' })
  const errors = console.error
  console.error = () => undefined
  try {
    const rejected = (await call(closed)).nextArg
    assert.ok(rejected instanceof ServiceUnavailableError)
    assert.equal(rejected.code, 'RATE_LIMIT_UNAVAILABLE')
    assert.equal((await call(open)).nextArg, undefined)
  } finally {
    console.error = errors
    configureRateLimitStore(new MemoryRateLimitStore())
  }
})

test('skipSuccessful un-counts requests that finish below 400', async () => {
  const store = new MemoryRateLimitStore()
  configureRateLimitStore(store)
  const limiter = createRateLimiter({ name: 'ts', windowMs: 60_000, max: 1, skipSuccessful: true, onStoreError: 'closed' })
  for (let i = 0; i < 3; i++) {
    const { nextArg, res } = await call(limiter)
    assert.equal(nextArg, undefined)
    res.emit('finish') // 200
    await new Promise((r) => setImmediate(r))
  }
  const failed = fakeRes()
  failed.statusCode = 401
  await call(limiter, failed)
  failed.emit('finish')
  assert.ok((await call(limiter)).nextArg instanceof TooManyRequestsError)
})

test('counter keys are hashed (no raw email or IP in the store)', async () => {
  const keys: string[] = []
  const recording: RateLimitStore = {
    kind: 'memory',
    hit: async (key) => {
      keys.push(key)
      return { count: 1, resetInMs: 1000 }
    },
    undo: async () => undefined,
    reset: async () => undefined,
  }
  configureRateLimitStore(recording)
  const limiter = createRateLimiter({ name: 'th', windowMs: 1000, max: 5, key: () => 'victim@example.com', onStoreError: 'closed' })
  await call(limiter)
  assert.match(keys[0], /^th:[0-9a-f]{32}$/)
  configureRateLimitStore(new MemoryRateLimitStore())
})

test('redis store: one atomic script per hit with namespaced key and window in ms', async () => {
  const evals: { script: string; keys: string[]; args?: string[] }[] = []
  const commands: RedisCommands = {
    eval: async (script, { keys, arguments: args }) => {
      evals.push({ script, keys, args })
      return script.includes('INCR') ? [3, 4500] : 2
    },
    scanIterator: async function* () {
      yield ['roomboy:rl:x:1']
    },
    del: async () => 1,
  }
  const store = new RedisRateLimitStore(commands)
  assert.deepEqual(await store.hit('signin-ip:abc', 900_000), { count: 3, resetInMs: 4500 })
  assert.deepEqual(evals[0].keys, ['roomboy:rl:signin-ip:abc'])
  assert.deepEqual(evals[0].args, ['900000'])
  assert.match(evals[0].script, /INCR[\s\S]*PEXPIRE/)
  await store.undo('signin-ip:abc')
  assert.match(evals[1].script, /DECR/)
})

test('redis store: a Redis that does not answer times out instead of hanging the request', async () => {
  const hanging = new RedisRateLimitStore(
    { eval: () => new Promise(() => undefined), scanIterator: async function* () {}, del: async () => 0 },
    'roomboy:rl:',
    50
  )
  const started = Date.now()
  await assert.rejects(hanging.hit('k', 1000), /did not answer within 50ms/)
  assert.ok(Date.now() - started < 1000)
})

test('redis store: malformed script replies are errors, not silent passes', async () => {
  const store = new RedisRateLimitStore({ eval: async () => null, scanIterator: async function* () {}, del: async () => 0 })
  await assert.rejects(store.hit('k', 1000), /Unexpected reply/)
})
