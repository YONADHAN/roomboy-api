import { randomUUID } from 'crypto'
import { getCloudinaryConfig } from '@/config/env.js'
import { CloudinaryClient, CloudinaryResource } from '@/services/cloudinary.service.js'
import { UploadRepository } from '@/repositories/upload.repository.js'
import type { IUpload } from '@/models/upload.model.js'
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '@/constants/app-error.js'

/** Cloudinary reports JPEG files as "jpg". */
export const ALLOWED_IMAGE_FORMATS = ['jpg', 'png', 'webp'] as const
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_IMAGE_DIMENSION = 8000

/** Cloudinary rejects signatures older than one hour; confirm well within that. */
const SIGNATURE_TTL_MS = 55 * 60 * 1000
/** Uploads confirmed but never saved on a property are removed after this long. */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000
/** Removed images are kept this long (and references re-checked) before deletion. */
const ORPHAN_GRACE_MS = 10 * 60 * 1000
const CLAIM_MS = 5 * 60 * 1000
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000

export interface UploadSignature {
  uploadId: string
  publicId: string
  uploadUrl: string
  /** Form fields to send to `uploadUrl` together with `file`. */
  fields: Record<string, string>
  maxBytes: number
  allowedFormats: readonly string[]
}

export interface ConfirmedUpload {
  uploadId: string
  publicId: string
  url: string
  format: string
  bytes: number
  width: number
  height: number
}

const toConfirmed = (upload: IUpload): ConfirmedUpload => ({
  uploadId: upload.uploadId,
  publicId: upload.publicId,
  url: upload.url ?? '',
  format: upload.format ?? '',
  bytes: upload.bytes ?? 0,
  width: upload.width ?? 0,
  height: upload.height ?? 0,
})

/** Returns the reasons a stored asset does not match what was signed/allowed (empty = valid). */
export const validateUploadedResource = (
  resource: CloudinaryResource,
  expected: { publicId: string; deliveryPrefix: string }
): string[] => {
  const problems: string[] = []
  if (resource.public_id !== expected.publicId) problems.push('unexpected public id')
  if (resource.resource_type !== 'image' || resource.type !== 'upload') problems.push('not an uploaded image')
  if (!(ALLOWED_IMAGE_FORMATS as readonly string[]).includes(resource.format)) {
    problems.push(`format "${resource.format}" is not allowed (jpg, png, webp)`)
  }
  if (!Number.isFinite(resource.bytes) || resource.bytes <= 0 || resource.bytes > MAX_IMAGE_BYTES) {
    problems.push('file is larger than 5 MB')
  }
  if (!(resource.width > 0 && resource.height > 0) || resource.width > MAX_IMAGE_DIMENSION || resource.height > MAX_IMAGE_DIMENSION) {
    problems.push(`image dimensions must be at most ${MAX_IMAGE_DIMENSION}px`)
  }
  if (
    typeof resource.secure_url !== 'string' ||
    !resource.secure_url.startsWith(expected.deliveryPrefix) ||
    !resource.secure_url.includes(`/${expected.publicId}.`)
  ) {
    problems.push('unexpected delivery URL')
  }
  return problems
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

export class UploadService {
  constructor(
    private readonly repository = new UploadRepository(),
    private readonly clientFactory: () => CloudinaryClient | null = () => {
      const config = getCloudinaryConfig()
      return config ? new CloudinaryClient(config) : null
    }
  ) {}

  private requireClient(): CloudinaryClient {
    const client = this.clientFactory()
    if (!client) {
      throw new ServiceUnavailableError(
        'Image uploads are not configured on the server (CLOUDINARY_* variables).',
        'UPLOADS_NOT_CONFIGURED'
      )
    }
    return client
  }

  /** Issues a signature that only allows one upload, of an image, to a fixed public id. */
  async createSignature(userId: string): Promise<UploadSignature> {
    const client = this.requireClient()
    const uploadId = randomUUID()
    const publicId = `${client.folder}/${uploadId}`
    const timestamp = Math.floor(Date.now() / 1000)
    // overwrite=false: re-using the signature cannot replace an image after it was confirmed.
    const signed = { allowed_formats: ALLOWED_IMAGE_FORMATS.join(','), overwrite: 'false', public_id: publicId, timestamp }

    await this.repository.createPending({
      uploadId,
      publicId,
      createdBy: userId,
      expiresAt: new Date(Date.now() + SIGNATURE_TTL_MS),
    })

    return {
      uploadId,
      publicId,
      uploadUrl: client.uploadUrl,
      fields: {
        api_key: client.apiKey,
        timestamp: String(timestamp),
        public_id: publicId,
        allowed_formats: signed.allowed_formats,
        overwrite: signed.overwrite,
        signature: client.sign(signed),
      },
      maxBytes: MAX_IMAGE_BYTES,
      allowedFormats: ALLOWED_IMAGE_FORMATS,
    }
  }

  private async findOwned(uploadId: string, userId: string): Promise<IUpload> {
    const upload = await this.repository.findByUploadId(uploadId)
    if (!upload) throw new NotFoundError('Upload')
    if (String(upload.createdBy) !== userId) {
      throw new ForbiddenError('This upload belongs to another user', 'UPLOAD_NOT_OWNED')
    }
    return upload
  }

  /**
   * Verifies with Cloudinary what was actually stored (format, size, dimensions, id)
   * and only then makes the image usable on properties. Invalid files are deleted.
   */
  async confirm(uploadId: string, userId: string): Promise<ConfirmedUpload> {
    const upload = await this.findOwned(uploadId, userId)
    if (upload.status !== 'pending') {
      if (upload.url && (upload.status === 'ready' || upload.status === 'attached')) return toConfirmed(upload)
      throw new ConflictError('This upload can no longer be confirmed', 'UPLOAD_NOT_PENDING')
    }
    if (upload.expiresAt.getTime() < Date.now()) {
      throw new BadRequestError('The upload expired. Please upload the image again.', 'UPLOAD_EXPIRED')
    }

    const client = this.requireClient()
    const resource = await client.getResource(upload.publicId)
    if (!resource) {
      throw new BadRequestError('The image was not received by the upload service', 'UPLOAD_NOT_FOUND')
    }

    const problems = validateUploadedResource(resource, {
      publicId: upload.publicId,
      deliveryPrefix: client.deliveryPrefix,
    })
    if (problems.length > 0) {
      await this.deleteFromCloudinary(client, upload)
      throw new BadRequestError(`Image rejected: ${problems.join('; ')}`, 'INVALID_UPLOAD')
    }

    const ready = await this.repository.markReady(uploadId, {
      url: resource.secure_url,
      format: resource.format,
      bytes: resource.bytes,
      width: resource.width,
      height: resource.height,
    })
    if (!ready) throw new ConflictError('This upload can no longer be confirmed', 'UPLOAD_NOT_PENDING')
    return toConfirmed(ready)
  }

  /**
   * Deletes an upload that is not saved on any property (e.g. removed from the form
   * before saving). Images used by a property are released when the property is saved.
   */
  async remove(uploadId: string, userId: string): Promise<'deleted' | 'scheduled'> {
    const upload = await this.findOwned(uploadId, userId)
    if (upload.url && (await this.repository.isReferenced(upload.url))) {
      throw new ConflictError('The image is used by a property; remove it there and save instead', 'IMAGE_IN_USE')
    }
    const client = this.requireClient()
    return (await this.deleteFromCloudinary(client, upload)) ? 'deleted' : 'scheduled'
  }

  /**
   * Deletes the file, then the record. If Cloudinary fails the record is kept as
   * orphaned so the cleanup retries; database state never claims a deletion that
   * did not happen.
   */
  private async deleteFromCloudinary(client: CloudinaryClient, upload: IUpload): Promise<boolean> {
    try {
      await client.destroy(upload.publicId)
    } catch (error) {
      console.error(`Cloudinary delete of ${upload.publicId} failed:`, errorMessage(error))
      await this.repository.setStatus(upload._id, 'orphaned', { orphanedAt: new Date(), lastError: errorMessage(error) })
      return false
    }
    await this.repository.delete(upload._id)
    return true
  }

  /**
   * Images newly added to a property must be uploads confirmed by this server.
   * Images the property already has are kept as they are (including legacy URLs).
   */
  async assertImagesAllowed(images: string[], existing: string[]): Promise<string[]> {
    const added = [...new Set(images.filter((url) => !existing.includes(url)))]
    if (added.length === 0) return []

    const records = new Map((await this.repository.findByUrls(added)).map((record) => [record.url, record]))
    const invalid: string[] = []
    for (const url of added) {
      const record = records.get(url)
      if (!record || record.status === 'pending') {
        invalid.push(url)
      } else if (record.status === 'orphaned' && !(await this.repository.reviveOrphan(url))) {
        throw new ConflictError('An image is being deleted; please upload it again', 'IMAGE_BEING_DELETED')
      }
    }
    if (invalid.length > 0) {
      throw new BadRequestError('Images must be uploaded through the dashboard', 'INVALID_IMAGE', [
        ...invalid.map((url) => ({ path: 'images', message: `not an uploaded image: ${url}` })),
      ])
    }
    return added
  }

  async markAttached(urls: string[]): Promise<void> {
    await this.repository.markAttached(urls)
  }

  /** Called after a property stopped using `urls`; unreferenced uploads become orphaned. */
  async release(urls: string[]): Promise<void> {
    const unreferenced: string[] = []
    for (const url of new Set(urls)) {
      if (!(await this.repository.isReferenced(url))) unreferenced.push(url)
    }
    await this.repository.markOrphaned(unreferenced)
  }

  /**
   * Deletes abandoned and orphaned uploads. Safe to run on several instances at once:
   * every record is claimed atomically, and references are re-checked right before
   * deleting so an image that was re-used in the meantime is kept.
   */
  async cleanup(now = new Date(), limit = 100): Promise<{ deleted: number; kept: number; failed: number }> {
    const client = this.clientFactory()
    const stats = { deleted: 0, kept: 0, failed: 0 }
    if (!client) return stats

    const filters = [
      // Signature expired without a confirmed upload (the file may or may not exist).
      { status: 'pending', expiresAt: { $lt: now } },
      // Confirmed but never saved on a property. (createdAt: claims update updatedAt.)
      { status: 'ready', createdAt: { $lt: new Date(now.getTime() - ABANDONED_AFTER_MS) } },
      // Removed from every property, after a grace period.
      { status: 'orphaned', orphanedAt: { $lt: new Date(now.getTime() - ORPHAN_GRACE_MS) } },
    ]

    for (const filter of filters) {
      while (stats.deleted + stats.kept + stats.failed < limit) {
        const upload = await this.repository.claim(filter, CLAIM_MS, now)
        if (!upload) break

        if (upload.url && (await this.repository.isReferenced(upload.url))) {
          await this.repository.setStatus(upload._id, 'attached', { orphanedAt: null })
          stats.kept += 1
          continue
        }
        try {
          await client.destroy(upload.publicId)
          await this.repository.delete(upload._id)
          stats.deleted += 1
        } catch (error) {
          const delay = Math.min(2 ** upload.deleteAttempts * 60_000, MAX_RETRY_DELAY_MS)
          await this.repository.recordDeleteFailure(upload._id, errorMessage(error), new Date(now.getTime() + delay))
          stats.failed += 1
          if (!(error instanceof AppError)) throw error
        }
      }
    }
    return stats
  }
}

/** Runs the cleanup periodically; returns a stop function. */
export const startUploadCleanup = (service = new UploadService(), everyMs = 15 * 60 * 1000) => {
  const run = () =>
    service
      .cleanup()
      .then((stats) => {
        if (stats.deleted || stats.failed) console.log(`🧹 Upload cleanup: ${JSON.stringify(stats)}`)
      })
      .catch((error: unknown) => console.error('Upload cleanup failed:', errorMessage(error)))
  const first = setTimeout(run, 60_000)
  const timer = setInterval(run, everyMs)
  first.unref()
  timer.unref()
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
