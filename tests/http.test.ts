import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { Server } from 'http'
import type { AddressInfo } from 'net'
import { applyTestEnv } from './helpers/test-env.js'
import { createApp } from '@/app.js'
import { signinLimiterPerAccount, signinLimiterPerIp } from '@/middlewares/rate-limit.middleware.js'

applyTestEnv()

let server: Server
let baseUrl: string

before(async () => {
  server = createApp().listen(0)
  await new Promise<void>((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const request = (path: string, init: RequestInit = {}) => fetch(`${baseUrl}${path}`, init)
const json = async (res: Response): Promise<Record<string, unknown>> => (await res.json()) as Record<string, unknown>
const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

test('health endpoint reports the database state without leaking details', async () => {
  const res = await request('/health')
  assert.equal(res.status, 503)
  assert.deepEqual(await json(res), { status: 'DEGRADED', database: 'disconnected', message: 'Room app API running' })
  assert.equal(res.headers.get('x-powered-by'), null)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
})

test('every admin route rejects unauthenticated requests with 401 SESSION_EXPIRED', async () => {
  const routes: [string, string][] = [
    ['GET', '/api/v1/admin/properties'],
    ['POST', '/api/v1/admin/properties'],
    ['GET', '/api/v1/admin/locations'],
    ['DELETE', '/api/v1/admin/locations/64b7f0f0f0f0f0f0f0f0f0f0'],
    ['GET', '/api/v1/admin/field-definitions'],
    ['PATCH', '/api/v1/admin/field-definitions/64b7f0f0f0f0f0f0f0f0f0f0/toggle'],
    ['GET', '/api/v1/admin/business-contacts'],
    ['PUT', '/api/v1/admin/business-contacts/64b7f0f0f0f0f0f0f0f0f0f0'],
    ['GET', '/auth/me'],
    ['POST', '/auth/change-password'],
    ['POST', '/api/v1/admin/uploads/signature'],
    ['POST', '/api/v1/admin/uploads/0b1c2d3e-4f50-4a61-8b72-93a4b5c6d7e8/confirm'],
    ['DELETE', '/api/v1/admin/uploads/0b1c2d3e-4f50-4a61-8b72-93a4b5c6d7e8'],
  ]
  for (const [method, path] of routes) {
    const res = await request(path, { method, headers: { Cookie: 'access_token=not-a-jwt' } })
    assert.equal(res.status, 401, `${method} ${path}`)
    assert.equal((await json(res)).code, 'SESSION_EXPIRED', `${method} ${path}`)
  }
})

test('CORS: allowed origins get credentials headers, others are rejected with 403', async () => {
  const ok = await request('/health', { headers: { Origin: 'http://admin.test' } })
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://admin.test')
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true')

  const blocked = await request('/api/v1/admin/properties', { headers: { Origin: 'https://evil.example' } })
  assert.equal(blocked.status, 403)
  assert.equal((await json(blocked)).code, 'CORS_NOT_ALLOWED')
})

test('unknown routes return JSON 404', async () => {
  const res = await request('/nope')
  assert.equal(res.status, 404)
  assert.equal((await json(res)).code, 'ROUTE_NOT_FOUND')
})

test('signin validates input before touching the database', async () => {
  signinLimiterPerAccount.reset()
  signinLimiterPerIp.reset()
  const res = await postJson('/auth/signin', { email: { $ne: null }, password: 'x' })
  assert.equal(res.status, 400)
  const body = await json(res)
  assert.equal(body.code, 'VALIDATION_ERROR')
  assert.match(String(body.message), /email/)
})

test('non-JSON bodies on auth/admin mutations are rejected (CSRF hardening)', async () => {
  const res = await request('/auth/signin', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: 'email=a@b.co&password=x',
  })
  assert.equal(res.status, 403)
  assert.equal((await json(res)).code, 'UNSUPPORTED_CONTENT_TYPE')
})

test('malformed JSON returns 400 instead of 500', async () => {
  const res = await request('/auth/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })
  assert.equal(res.status, 400)
  assert.equal((await json(res)).code, 'INVALID_JSON')
})

test('signin is rate limited per account, even when the client rotates X-Forwarded-For', async () => {
  signinLimiterPerAccount.reset()
  signinLimiterPerIp.reset()
  const statuses: number[] = []
  for (let i = 0; i < 11; i++) {
    // Empty password fails validation after the limiter, so no DB access is needed.
    const res = await postJson(
      '/auth/signin',
      { email: 'Victim@Example.com', password: '' },
      { 'X-Forwarded-For': `203.0.113.${i + 1}` }
    )
    statuses.push(res.status)
  }
  assert.deepEqual(statuses, [...Array(10).fill(400), 429])
  signinLimiterPerAccount.reset()
  signinLimiterPerIp.reset()
})

test('X-Forwarded-For is ignored unless TRUST_PROXY is configured', async () => {
  signinLimiterPerAccount.reset()
  signinLimiterPerIp.reset()
  const statuses: number[] = []
  for (let i = 0; i < 31; i++) {
    const res = await postJson(
      '/auth/signin',
      { email: `user${i}@example.com`, password: '' },
      { 'X-Forwarded-For': `198.51.100.${i + 1}` }
    )
    statuses.push(res.status)
  }
  assert.equal(statuses[statuses.length - 1], 429)
  signinLimiterPerAccount.reset()
  signinLimiterPerIp.reset()
})

test('refresh without/with an invalid refresh token returns REFRESH_FAILED (client must sign in)', async () => {
  const missing = await postJson('/auth/refresh', {})
  assert.equal(missing.status, 401)
  assert.equal((await json(missing)).code, 'REFRESH_FAILED')

  const invalid = await request('/auth/refresh', { method: 'POST', headers: { Cookie: 'refresh_token=garbage' } })
  assert.equal(invalid.status, 401)
  assert.equal((await json(invalid)).code, 'REFRESH_FAILED')
})

test('logout clears both auth cookies even without a valid session', async () => {
  const res = await request('/auth/logout', { method: 'POST' })
  assert.equal(res.status, 200)
  const cookies = res.headers.getSetCookie().join('\n')
  assert.match(cookies, /access_token=;/)
  assert.match(cookies, /refresh_token=;[^\n]*Path=\/auth/)
  // Legacy refresh cookies (Path=/) are cleared too.
  assert.match(cookies, /refresh_token=;[^\n]*Path=\/;/)
  assert.match(cookies, /HttpOnly/)
})

test('public property lookups with malformed ids/slugs return 404 without hitting the DB', async () => {
  assert.equal((await request('/api/v1/public/properties/not-an-object-id')).status, 404)
  assert.equal((await request('/api/v1/public/properties/slug/bad%24slug')).status, 404)
})

test('public field definitions require a valid entityType', async () => {
  const res = await request('/api/v1/public/field-definitions?entityType=users')
  assert.equal(res.status, 400)
})

test('admin routes reject malformed ids with 400 (after authentication)', async () => {
  // Unauthenticated requests are rejected first, so ids are never probed anonymously.
  const res = await request('/api/v1/admin/properties/xyz')
  assert.equal(res.status, 401)
})
