// End-to-end smoke test for roomboy-api (requires a running API + MongoDB).
//
// ⚠️  Run ONLY against a DISPOSABLE database: it creates locations, fields, properties and
// contacts, and CHANGES THE ADMIN PASSWORD. Start the API with an empty database and:
//   ADMIN_SEED_EMAIL=smoke-admin@example.com ADMIN_SEED_PASSWORD=smoke-password-123
// then run:
//   SMOKE_CONFIRM=disposable-db node scripts/smoke-test.mjs http://localhost:5000
import assert from 'node:assert/strict'

if (process.env.SMOKE_CONFIRM !== 'disposable-db') {
  console.error('Refusing to run: set SMOKE_CONFIRM=disposable-db to confirm the target database is disposable.')
  process.exit(2)
}

const BASE = process.argv[2] ?? 'http://localhost:5000'
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error(`Refusing to run against non-local URL ${BASE}`)
  process.exit(2)
}

let cookies = {}
const results = []

const cookieHeader = () => Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ')
const storeCookies = (res) => {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';')
    const [k, v] = pair.split('=')
    if (v === '') delete cookies[k]
    else cookies[k] = v
  }
}
const call = async (method, path, body, { auth = true } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Cookie: cookieHeader() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  storeCookies(res)
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}
const step = async (name, fn) => {
  try {
    await fn()
    results.push(['PASS', name])
  } catch (e) {
    results.push(['FAIL', name, e.message])
  }
}

let rentId, typeId, amenId, locId, loc2Id, prop1, prop2

await step('wrong password rejected with generic message', async () => {
  const r = await call('POST', '/auth/signin', { email: 'smoke-admin@example.com', password: 'wrong-password' })
  assert.equal(r.status, 401)
  assert.equal(r.data.message, 'Invalid email or password')
})
await step('admin signin sets HttpOnly cookies (email case-insensitive)', async () => {
  const r = await call('POST', '/auth/signin', { email: ' Smoke-Admin@Example.com ', password: 'smoke-password-123' })
  assert.equal(r.status, 200, JSON.stringify(r.data))
  assert.equal(r.data.user.role, 'admin')
  assert.ok(cookies.access_token && cookies.refresh_token)
})
await step('GET /auth/me', async () => {
  const r = await call('GET', '/auth/me')
  assert.equal(r.status, 200)
  assert.equal(r.data.user.email, 'smoke-admin@example.com')
  assert.equal(r.data.user.password, undefined)
})
await step('create field definitions (number required, select, multi-select)', async () => {
  let r = await call('POST', '/api/v1/admin/field-definitions', { entityType: 'property', fieldKey: 'monthly_rent', label: 'Monthly Rent', dataType: 'number', required: true, rules: { min: 1000 } })
  assert.equal(r.status, 201, JSON.stringify(r.data)); rentId = r.data._id
  r = await call('POST', '/api/v1/admin/field-definitions', { entityType: 'property', fieldKey: 'property_type', label: 'Property Type', dataType: 'select', options: ['Apartment', 'PG'] })
  assert.equal(r.status, 201); typeId = r.data._id
  r = await call('POST', '/api/v1/admin/field-definitions', { entityType: 'property', fieldKey: 'amenities', label: 'Amenities', dataType: 'multi-select', options: ['WiFi', 'AC'] })
  assert.equal(r.status, 201); amenId = r.data._id
})
await step('duplicate fieldKey -> 409', async () => {
  const r = await call('POST', '/api/v1/admin/field-definitions', { entityType: 'property', fieldKey: 'monthly_rent', label: 'X', dataType: 'number' })
  assert.equal(r.status, 409)
})
await step('create locations; duplicate name+city gets a unique slug', async () => {
  let r = await call('POST', '/api/v1/admin/locations', { name: 'Kakkanad', city: 'Kochi', state: 'Kerala', description: 'IT hub' })
  assert.equal(r.status, 201); locId = r.data._id
  assert.equal(r.data.slug, 'kakkanad-kochi'); assert.equal(r.data.description, 'IT hub')
  r = await call('POST', '/api/v1/admin/locations', { name: 'Kakkanad', city: 'Kochi', state: 'Kerala' })
  assert.equal(r.status, 201); loc2Id = r.data._id
  assert.equal(r.data.slug, 'kakkanad-kochi-2')
})
await step('location list isActive=false filter works', async () => {
  await call('PATCH', `/api/v1/admin/locations/${loc2Id}/toggle`)
  const r = await call('GET', '/api/v1/admin/locations?isActive=false')
  assert.equal(r.status, 200)
  assert.deepEqual(r.data.data.map((l) => l._id), [loc2Id])
})
const baseProperty = () => ({
  title: 'Sea View Apartment', status: 'active', location: locId,
  address: { city: 'Kochi', locality: 'Kakkanad', street: 'Main Rd' },
  coordinates: { lat: 10.01, lng: 76.35 },
  // Images must come from confirmed signed uploads (covered by the upload runtime checks).
  images: [],
})
await step('property create with empty optional attributes (admin form payload) succeeds', async () => {
  const r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), attributes: { monthly_rent: 15000, property_type: '', amenities: [] } })
  assert.equal(r.status, 201, JSON.stringify(r.data)); prop1 = r.data
  assert.equal(prop1.slug, 'sea-view-apartment')
  assert.deepEqual(prop1.attributes, { monthly_rent: 15000 })
})
await step('same title gets a unique slug', async () => {
  const r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), attributes: { monthly_rent: 9000, property_type: 'PG', amenities: ['WiFi', 'AC'] } })
  assert.equal(r.status, 201, JSON.stringify(r.data)); prop2 = r.data
  assert.equal(prop2.slug, 'sea-view-apartment-2')
})
await step('invalid attributes / missing required / unknown key rejected with field errors', async () => {
  let r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), attributes: { property_type: 'Castle', hack: 1 } })
  assert.equal(r.status, 400)
  const paths = r.data.errors.map((e) => e.path).sort()
  assert.deepEqual(paths, ['attributes.hack', 'attributes.monthly_rent', 'attributes.property_type'])
  r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), attributes: { monthly_rent: 10 } })
  assert.equal(r.status, 400); assert.match(r.data.message, /at least 1000/)
})
await step('property with inactive/non-existent location rejected', async () => {
  let r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), location: loc2Id, attributes: { monthly_rent: 5000 } })
  assert.equal(r.status, 400); assert.equal(r.data.code, 'INVALID_LOCATION')
  r = await call('POST', '/api/v1/admin/properties', { ...baseProperty(), location: '64b7f0f0f0f0f0f0f0f0f0f0', attributes: { monthly_rent: 5000 } })
  assert.equal(r.status, 400)
})
await step('partial address update merges instead of overwriting', async () => {
  const r = await call('PUT', `/api/v1/admin/properties/${prop1._id}`, { address: { street: 'New Street' } })
  assert.equal(r.status, 200, JSON.stringify(r.data))
  assert.deepEqual(r.data.address, { street: 'New Street', city: 'Kochi', locality: 'Kakkanad' })
})
await step('admin list: city filter and partial search work', async () => {
  let r = await call('GET', '/api/v1/admin/properties?city=kochi')
  assert.equal(r.data.pagination.total, 2)
  r = await call('GET', '/api/v1/admin/properties?search=sea%20vi')
  assert.equal(r.data.pagination.total, 2)
  r = await call('GET', '/api/v1/admin/properties?search=(((')
  assert.equal(r.status, 200)
})
await step('public listing: no auth, filters, sorting, safe DTO', async () => {
  let r = await call('GET', '/api/v1/public/properties', null, { auth: false })
  assert.equal(r.status, 200); assert.equal(r.data.meta.total, 2)
  const item = r.data.data[0]
  for (const k of ['status', 'isDeleted', '__v', 'location_id']) assert.equal(item[k], undefined, k)
  assert.ok(item.slug && item.mainImage && item.location.city)
  r = await call('GET', '/api/v1/public/properties?property_type=PG', null, { auth: false })
  assert.equal(r.data.meta.total, 1)
  r = await call('GET', '/api/v1/public/properties?amenities=WiFi&amenities=AC', null, { auth: false })
  assert.equal(r.data.meta.total, 1)
  r = await call('GET', '/api/v1/public/properties?min_rent=10000', null, { auth: false })
  assert.equal(r.data.meta.total, 1)
  r = await call('GET', '/api/v1/public/properties?sort=price_asc', null, { auth: false })
  assert.deepEqual(r.data.data.map((p) => p.price), [9000, 15000])
  r = await call('GET', '/api/v1/public/properties?utm_source=x&location=kakkanad-kochi', null, { auth: false })
  assert.equal(r.data.meta.total, 2)
})
await step('public slug lookup, legacy propertyId lookup, unknown slug 404', async () => {
  let r = await call('GET', '/api/v1/public/properties/slug/sea-view-apartment', null, { auth: false })
  assert.equal(r.status, 200); assert.equal(r.data._id, prop1._id)
  r = await call('GET', `/api/v1/public/properties/slug/${prop1.propertyId}`, null, { auth: false })
  assert.equal(r.status, 200); assert.equal(r.data.slug, 'sea-view-apartment')
  r = await call('GET', '/api/v1/public/properties/slug/nope', null, { auth: false })
  assert.equal(r.status, 404)
})
await step('blocked and deleted properties are not public', async () => {
  await call('PATCH', `/api/v1/admin/properties/${prop2._id}/status`, { status: 'blocked' })
  let r = await call('GET', `/api/v1/public/properties/slug/${prop2.slug}`, null, { auth: false })
  assert.equal(r.status, 404)
  await call('PATCH', `/api/v1/admin/properties/${prop2._id}/status`, { status: 'active' })
  r = await call('DELETE', `/api/v1/admin/properties/${prop2._id}`)
  assert.equal(r.status, 200)
  r = await call('GET', `/api/v1/public/properties/${prop2._id}`, null, { auth: false })
  assert.equal(r.status, 404)
  r = await call('GET', `/api/v1/admin/properties/${prop2._id}`)
  assert.equal(r.status, 404)
})
await step('deactivating a field hides it publicly and preserves its value on edit', async () => {
  await call('PUT', `/api/v1/admin/properties/${prop1._id}`, { attributes: { monthly_rent: 15000, property_type: 'Apartment' } })
  await call('PATCH', `/api/v1/admin/field-definitions/${typeId}/toggle`)
  let r = await call('GET', '/api/v1/public/properties/slug/sea-view-apartment', null, { auth: false })
  assert.equal(r.data.attributes.property_type, undefined)
  // Admin form now only sends active fields:
  r = await call('PUT', `/api/v1/admin/properties/${prop1._id}`, { attributes: { monthly_rent: 16000 } })
  assert.equal(r.status, 200, JSON.stringify(r.data))
  assert.deepEqual(r.data.attributes, { property_type: 'Apartment', monthly_rent: 16000 })
  await call('PATCH', `/api/v1/admin/field-definitions/${typeId}/toggle`)
})
await step('deleted field definition is no longer enforced/listed and can be re-created', async () => {
  let r = await call('DELETE', `/api/v1/admin/field-definitions/${amenId}`)
  assert.equal(r.status, 200)
  r = await call('GET', '/api/v1/public/field-definitions?entityType=property', null, { auth: false })
  assert.ok(!r.data.some((d) => d.fieldKey === 'amenities'))
  assert.ok(!('isDeleted' in r.data[0]))
  r = await call('POST', '/api/v1/admin/field-definitions', { entityType: 'property', fieldKey: 'amenities', label: 'Amenities v2', dataType: 'multi-select', options: ['Lift'] })
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.label, 'Amenities v2')
  r = await call('GET', `/api/v1/admin/field-definitions/${amenId}`)
  assert.equal(r.status, 200)
})
await step('location in use cannot be deleted (409); unused one can', async () => {
  let r = await call('DELETE', `/api/v1/admin/locations/${locId}`)
  assert.equal(r.status, 409); assert.equal(r.data.code, 'LOCATION_IN_USE')
  r = await call('DELETE', `/api/v1/admin/locations/${loc2Id}`)
  assert.equal(r.status, 200)
  r = await call('GET', `/api/v1/admin/locations/${loc2Id}`)
  assert.equal(r.status, 404)
})
await step('public locations: active only', async () => {
  const r = await call('GET', '/api/v1/public/locations', null, { auth: false })
  assert.deepEqual(r.data.map((l) => l.slug), ['kakkanad-kochi'])
})
await step('public contact: 404 before setup, public fields only after', async () => {
  let r = await call('GET', '/api/v1/public/contact', null, { auth: false })
  assert.equal(r.status, 404)
  r = await call('POST', '/api/v1/admin/business-contacts', { displayName: 'Roomboy', phoneNumbers: [{ label: 'Primary', number: '9876543210', isPrimary: true }], socialLinks: [{ platform: 'whatsapp', url: 'javascript:alert(1)' }] })
  assert.equal(r.status, 400)
  r = await call('POST', '/api/v1/admin/business-contacts', { displayName: 'Roomboy', phoneNumbers: [{ label: 'Primary', number: '9876543210', isPrimary: true }], email: '', website: '' })
  assert.equal(r.status, 201, JSON.stringify(r.data))
  r = await call('GET', '/api/v1/public/contact', null, { auth: false })
  assert.equal(r.status, 200)
  assert.equal(r.data.displayName, 'Roomboy')
  for (const k of ['_id', 'contactId', 'isActive', 'createdAt']) assert.equal(r.data[k], undefined, k)
})
await step('refresh rotates tokens', async () => {
  const before = cookies.refresh_token
  await new Promise((r) => setTimeout(r, 1100)) // ensure a different iat
  const r = await call('POST', '/auth/refresh')
  assert.equal(r.status, 200)
  assert.notEqual(cookies.refresh_token, before)
})
let stolenRefresh, stolenAccess
await step('change password revokes all sessions', async () => {
  stolenRefresh = cookies.refresh_token; stolenAccess = cookies.access_token
  let r = await call('POST', '/auth/change-password', { currentPassword: 'wrong', newPassword: 'another-password-1' })
  assert.equal(r.status, 400); assert.equal(r.data.code, 'INVALID_CURRENT_PASSWORD')
  r = await call('POST', '/auth/change-password', { currentPassword: 'smoke-password-123', newPassword: 'another-password-1' })
  assert.equal(r.status, 200)
  r = await fetch(BASE + '/api/v1/admin/properties', { headers: { Cookie: `access_token=${stolenAccess}` } })
  assert.equal(r.status, 401)
  r = await fetch(BASE + '/auth/refresh', { method: 'POST', headers: { Cookie: `refresh_token=${stolenRefresh}` } })
  assert.equal(r.status, 401)
})
await step('logout revokes the refresh token server-side', async () => {
  cookies = {}
  let r = await call('POST', '/auth/signin', { email: 'smoke-admin@example.com', password: 'another-password-1' })
  assert.equal(r.status, 200)
  const refresh = cookies.refresh_token
  r = await call('POST', '/auth/logout')
  assert.equal(r.status, 200)
  assert.equal(cookies.refresh_token, undefined)
  const res = await fetch(BASE + '/auth/refresh', { method: 'POST', headers: { Cookie: `refresh_token=${refresh}` } })
  assert.equal(res.status, 401)
})

for (const r of results) console.log(r.join(' | '))
const failed = results.filter((r) => r[0] === 'FAIL').length
console.log(`\n${results.length - failed}/${results.length} smoke checks passed`)
process.exit(failed ? 1 : 0)
