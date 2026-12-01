import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CloudinaryClient, signCloudinaryParams, CloudinaryResource } from '@/services/cloudinary.service.js'
import { validateUploadedResource, MAX_IMAGE_BYTES } from '@/services/upload.service.js'
import { BadGatewayError } from '@/constants/app-error.js'

const config = {
  cloudName: 'demo-cloud',
  apiKey: '123456789012345',
  apiSecret: 'test-secret-value',
  folder: 'roomboy/properties',
  apiUrl: 'https://api.cloudinary.com',
}

test('signature matches the example in the Cloudinary documentation', () => {
  const signature = signCloudinaryParams(
    { timestamp: 1315060510, public_id: 'sample_image', eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop' },
    'abcd'
  )
  assert.equal(signature, 'bfd09f95f331f558cbd1320e67aa8d488770583e')
})

const resource = (overrides: Partial<CloudinaryResource> = {}): CloudinaryResource => ({
  public_id: 'roomboy/properties/abc',
  resource_type: 'image',
  type: 'upload',
  format: 'jpg',
  bytes: 120_000,
  width: 1600,
  height: 900,
  secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1700000000/roomboy/properties/abc.jpg',
  ...overrides,
})
const expected = { publicId: 'roomboy/properties/abc', deliveryPrefix: 'https://res.cloudinary.com/demo-cloud/image/upload/' }

test('a valid uploaded image passes validation', () => {
  assert.deepEqual(validateUploadedResource(resource(), expected), [])
  assert.deepEqual(validateUploadedResource(resource({ format: 'webp', secure_url: resource().secure_url.replace('.jpg', '.webp') }), expected), [])
})

test('uploaded files are rejected by format, size, dimensions, id, type and URL', () => {
  const cases: [Partial<CloudinaryResource>, RegExp][] = [
    [{ format: 'gif' }, /format "gif" is not allowed/],
    [{ format: 'svg' }, /format "svg" is not allowed/],
    [{ bytes: MAX_IMAGE_BYTES + 1 }, /larger than 5 MB/],
    [{ width: 9000 }, /dimensions/],
    [{ public_id: 'elsewhere/abc' }, /unexpected public id/],
    [{ resource_type: 'raw' }, /not an uploaded image/],
    [{ type: 'private' }, /not an uploaded image/],
    [{ secure_url: 'https://evil.example/roomboy/properties/abc.jpg' }, /unexpected delivery URL/],
    [{ secure_url: 'https://res.cloudinary.com/other-cloud/image/upload/roomboy/properties/abc.jpg' }, /unexpected delivery URL/],
  ]
  for (const [overrides, pattern] of cases) {
    assert.match(validateUploadedResource(resource(overrides), expected).join('; '), pattern, JSON.stringify(overrides))
  }
})

const fakeFetch = (handler: (url: string, init: RequestInit) => Response) => {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    calls.push({ url, init })
    return handler(url, init)
  }) as typeof fetch
  return { impl, calls }
}

test('getResource uses Basic auth, encodes the path and maps 404 to null', async () => {
  const { impl, calls } = fakeFetch(() => new Response('{}', { status: 404 }))
  const client = new CloudinaryClient(config, impl)
  assert.equal(await client.getResource('roomboy/properties/a b'), null)
  assert.equal(calls[0].url, 'https://api.cloudinary.com/v1_1/demo-cloud/resources/image/upload/roomboy/properties/a%20b')
  const auth = new Headers(calls[0].init.headers).get('authorization')
  assert.equal(auth, `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString('base64')}`)
})

test('destroy sends a signed request and treats "not found" as already deleted', async () => {
  const { impl, calls } = fakeFetch(() => Response.json({ result: 'not found' }))
  const client = new CloudinaryClient(config, impl)
  assert.equal(await client.destroy('roomboy/properties/abc'), 'not found')

  const body = new URLSearchParams(String(calls[0].init.body))
  assert.equal(body.get('public_id'), 'roomboy/properties/abc')
  assert.equal(body.get('api_key'), config.apiKey)
  assert.equal(body.get('api_secret'), null, 'the secret is never sent')
  const signed = { invalidate: body.get('invalidate') ?? '', public_id: body.get('public_id') ?? '', timestamp: body.get('timestamp') ?? '' }
  assert.equal(body.get('signature'), signCloudinaryParams(signed, config.apiSecret))
})

test('Cloudinary errors and outages surface as BadGatewayError', async () => {
  const failing = new CloudinaryClient(config, fakeFetch(() => Response.json({ error: { message: 'x' } }, { status: 500 })).impl)
  await assert.rejects(failing.destroy('roomboy/properties/abc'), BadGatewayError)
  await assert.rejects(failing.getResource('roomboy/properties/abc'), BadGatewayError)

  const offline = new CloudinaryClient(config, (async () => {
    throw new TypeError('fetch failed')
  }) as typeof fetch)
  await assert.rejects(offline.destroy('roomboy/properties/abc'), /unreachable/)
})
