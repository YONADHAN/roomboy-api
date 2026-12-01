import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response } from 'express'
import { z } from 'zod'
import mongoose from 'mongoose'
import { errorMiddleware } from '@/middlewares/error.middleware.js'
import { NotFoundError } from '@/constants/app-error.js'
import { createRateLimiter } from '@/middlewares/rate-limit.middleware.js'

const invoke = (err: unknown) => {
  const result: { status?: number; body?: Record<string, unknown> } = {}
  const res = {
    status(code: number) {
      result.status = code
      return this
    },
    json(body: Record<string, unknown>) {
      result.body = body
      return this
    },
  } as unknown as Response
  const req = { method: 'GET', originalUrl: '/x' } as Request

  const originalError = console.error
  console.error = () => {}
  try {
    errorMiddleware(err, req, res, () => {})
  } finally {
    console.error = originalError
  }
  return result
}

test('unknown errors return a generic 500 without leaking the message', () => {
  const { status, body } = invoke(new Error('connect ECONNREFUSED 10.0.0.5:27017 password=secret'))
  assert.equal(status, 500)
  assert.deepEqual(body, { message: 'Internal server error', code: 'INTERNAL_ERROR' })
})

test('AppErrors keep their status and code', () => {
  const { status, body } = invoke(new NotFoundError('Property'))
  assert.equal(status, 404)
  assert.deepEqual(body, { message: 'Property not found', code: 'NOT_FOUND' })
})

test('Zod errors become 400 with a readable first message and per-field errors', () => {
  const result = z.object({ title: z.string().min(3) }).safeParse({ title: 'a' })
  assert.ok(!result.success)
  const { status, body } = invoke(result.error)
  assert.equal(status, 400)
  assert.match(String(body?.message), /^Validation failed: title:/)
  assert.equal((body?.errors as unknown[]).length, 1)
})

test('duplicate keys become 409 and cast errors 400', () => {
  assert.equal(invoke({ code: 11000, keyPattern: { slug: 1 } }).status, 409)
  const cast = new mongoose.Error.CastError('ObjectId', 'zzz', '_id')
  assert.equal(invoke(cast).status, 400)
})

test('rate limiter blocks after the configured number of requests', async () => {
  const limiter = createRateLimiter({ name: 'em-test', windowMs: 60_000, max: 2, key: () => 'k', onStoreError: 'closed' })
  const res = { setHeader: () => undefined } as unknown as Response
  const outcomes: unknown[] = []
  for (let i = 0; i < 3; i++) await limiter({} as Request, res, (err?: unknown) => outcomes.push(err))
  assert.equal(outcomes[0], undefined)
  assert.equal(outcomes[1], undefined)
  assert.equal((outcomes[2] as { statusCode: number }).statusCode, 429)
})
