import { createHash } from 'crypto'
import type { CloudinaryConfig } from '@/config/env.js'
import { BadGatewayError } from '@/constants/app-error.js'

export type SignableParams = Record<string, string | number>

/**
 * Cloudinary request signature: the parameters sorted by name as `k=v` pairs joined
 * with "&", followed by the API secret, hashed with SHA-1 (hex).
 * `file`, `cloud_name`, `resource_type` and `api_key` are never signed.
 */
export const signCloudinaryParams = (params: SignableParams, apiSecret: string): string => {
  const payload = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  return createHash('sha1').update(payload + apiSecret).digest('hex')
}

/** The fields of an uploaded asset this API relies on (Admin API "resource" response). */
export interface CloudinaryResource {
  public_id: string
  resource_type: string
  type: string
  format: string
  bytes: number
  width: number
  height: number
  secure_url: string
}

const REQUEST_TIMEOUT_MS = 15_000

export class CloudinaryClient {
  constructor(
    private readonly config: CloudinaryConfig,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  get cloudName() {
    return this.config.cloudName
  }

  get apiKey() {
    return this.config.apiKey
  }

  get folder() {
    return this.config.folder
  }

  get uploadUrl() {
    return `${this.config.apiUrl}/v1_1/${this.config.cloudName}/image/upload`
  }

  /** Delivery URLs of this account's uploaded images start with this prefix. */
  get deliveryPrefix() {
    return `https://res.cloudinary.com/${this.config.cloudName}/image/upload/`
  }

  sign(params: SignableParams): string {
    return signCloudinaryParams(params, this.config.apiSecret)
  }

  /** Fetches an uploaded image's metadata, or null when it does not exist. */
  async getResource(publicId: string): Promise<CloudinaryResource | null> {
    const path = publicId.split('/').map(encodeURIComponent).join('/')
    const auth = Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString('base64')
    const response = await this.request(`${this.config.apiUrl}/v1_1/${this.config.cloudName}/resources/image/upload/${path}`, {
      headers: { Authorization: `Basic ${auth}` },
    })
    if (response.status === 404) return null
    if (!response.ok) throw new BadGatewayError(`Cloudinary lookup failed (HTTP ${response.status})`, 'CLOUDINARY_ERROR')
    return (await response.json()) as CloudinaryResource
  }

  /** Deletes an image. Resolves for "ok" and "not found" (already gone); throws otherwise. */
  async destroy(publicId: string): Promise<'ok' | 'not found'> {
    const params = { invalidate: 'true', public_id: publicId, timestamp: Math.floor(Date.now() / 1000) }
    const body = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      api_key: this.config.apiKey,
      signature: this.sign(params),
    })
    const response = await this.request(`${this.config.apiUrl}/v1_1/${this.config.cloudName}/image/destroy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const data = (await response.json().catch(() => ({}))) as { result?: string }
    if (response.ok && (data.result === 'ok' || data.result === 'not found')) return data.result
    throw new BadGatewayError(
      `Cloudinary delete failed (HTTP ${response.status}${data.result ? `, ${data.result}` : ''})`,
      'CLOUDINARY_ERROR'
    )
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new BadGatewayError(`Cloudinary is unreachable: ${reason}`, 'CLOUDINARY_UNREACHABLE')
    }
  }
}
