import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import { applyTestEnv } from './helpers/test-env.js'
import { JWTService } from '@/services/jwt.service.js'
import { createAuthMiddleware, requireRole } from '@/middlewares/auth.middleware.js'
import { SessionExpiredError } from '@/constants/auth-errors.js'
import { ForbiddenError } from '@/constants/app-error.js'

// Configuration is read lazily, so applying the env after the imports is sufficient.
applyTestEnv()

const jwtService = new JWTService()
const userId = '64b7f0f0f0f0f0f0f0f0f0f0'

const run = async (middleware: (req: Request, res: Response, next: NextFunction) => unknown, req: Partial<Request>) => {
  let nextArg: unknown = 'not-called'
  await middleware(req as Request, {} as Response, (arg?: unknown) => {
    nextArg = arg
  })
  return nextArg
}

const withCookie = (token: string) => ({ cookies: { access_token: token } }) as Partial<Request>

before(() => applyTestEnv())

test('rejects requests without an access token', async () => {
  const middleware = createAuthMiddleware(async () => assert.fail('must not load user'))
  assert.ok((await run(middleware, { cookies: {} })) instanceof SessionExpiredError)
})

test('rejects tampered tokens and refresh tokens used as access tokens', async () => {
  const middleware = createAuthMiddleware(async () => assert.fail('must not load user'))
  const token = jwtService.signAccessToken({ userId, role: 'admin', tv: 0 })
  const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa')
  assert.ok((await run(middleware, withCookie(tampered))) instanceof SessionExpiredError)

  const refresh = jwtService.signRefreshToken({ userId, role: 'admin', tv: 0, sid: 's1', jti: 'j1' })
  assert.ok((await run(middleware, withCookie(refresh))) instanceof SessionExpiredError)
})

test('refresh tokens carry a session id and token id; tokens without them are rejected', () => {
  const token = jwtService.signRefreshToken({ userId, role: 'admin', tv: 1, sid: 's1', jti: 'j1' })
  assert.deepEqual(jwtService.verifyRefreshToken(token), { userId, role: 'admin', tv: 1, sid: 's1', jti: 'j1' })

  const legacy = jwt.sign({ userId, role: 'admin', tv: 1 }, process.env.JWT_REFRESH_SECRET as string, {
    audience: 'roomboy-refresh',
    issuer: 'roomboy-api',
  })
  assert.throws(() => jwtService.verifyRefreshToken(legacy))
})

test('access tokens do not carry refresh session identifiers', () => {
  const refreshPayload = { userId, role: 'admin' as const, tv: 0, sid: 's1', jti: 'j1' }
  const access = jwtService.signAccessToken(refreshPayload)
  const decoded = jwt.decode(access) as Record<string, unknown>
  assert.equal(decoded.sid, undefined)
  assert.equal(decoded.jti, undefined)
})

test('accepts a valid token and takes the role from the database, not the token', async () => {
  const middleware = createAuthMiddleware(async (id) => ({ id, role: 'user', tokenVersion: 0 }))
  const req = withCookie(jwtService.signAccessToken({ userId, role: 'admin', tv: 0 }))
  assert.equal(await run(middleware, req), undefined)
  assert.deepEqual(req.user, { userId, role: 'user' })
})

test('revoked sessions (token version bumped by logout/password change) are rejected', async () => {
  const middleware = createAuthMiddleware(async (id) => ({ id, role: 'admin', tokenVersion: 3 }))
  const token = jwtService.signAccessToken({ userId, role: 'admin', tv: 2 })
  assert.ok((await run(middleware, withCookie(token))) instanceof SessionExpiredError)
})

test('deleted users are rejected', async () => {
  const middleware = createAuthMiddleware(async () => null)
  const token = jwtService.signAccessToken({ userId, role: 'admin', tv: 0 })
  assert.ok((await run(middleware, withCookie(token))) instanceof SessionExpiredError)
})

test('requireRole("admin") forbids non-admin users', async () => {
  const guard = requireRole('admin')
  assert.ok((await run(guard, { user: { userId, role: 'user' } })) instanceof ForbiddenError)
  assert.equal(await run(guard, { user: { userId, role: 'admin' } }), undefined)
  assert.ok((await run(guard, {})) instanceof SessionExpiredError)
})

test('tokens with an unexpected payload shape are rejected', async () => {
  const forged = jwt.sign({ userId, role: 'superuser', tv: 0 }, process.env.JWT_ACCESS_SECRET as string, {
    audience: 'roomboy-access',
    issuer: 'roomboy-api',
  })
  const middleware = createAuthMiddleware(async () => assert.fail('must not load user'))
  assert.ok((await run(middleware, withCookie(forged))) instanceof SessionExpiredError)
})
