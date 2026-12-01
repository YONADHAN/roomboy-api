import { Types } from 'mongoose'
import { UploadModel, IUpload, UploadStatus } from '@/models/upload.model.js'
import { PropertyModel } from '@/models/property.model.js'

export interface ConfirmedImage {
  url: string
  format: string
  bytes: number
  width: number
  height: number
}

const unlocked = (now: Date) => ({ $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lte: now } }] })

export class UploadRepository {
  async createPending(data: { uploadId: string; publicId: string; createdBy: string; expiresAt: Date }) {
    return await UploadModel.create({ ...data, createdBy: new Types.ObjectId(data.createdBy), status: 'pending' })
  }

  async findByUploadId(uploadId: string): Promise<IUpload | null> {
    return await UploadModel.findOne({ uploadId })
  }

  async findByUrls(urls: string[]): Promise<IUpload[]> {
    return await UploadModel.find({ url: { $in: urls } })
  }

  /** Only a pending upload can become ready (protects against double confirmation). */
  async markReady(uploadId: string, image: ConfirmedImage): Promise<IUpload | null> {
    return await UploadModel.findOneAndUpdate(
      { uploadId, status: 'pending' },
      { $set: { status: 'ready', ...image } },
      { returnDocument: 'after' }
    )
  }

  async markAttached(urls: string[]): Promise<void> {
    if (urls.length === 0) return
    await UploadModel.updateMany(
      { url: { $in: urls }, status: { $in: ['ready', 'orphaned'] } },
      { $set: { status: 'attached' }, $unset: { orphanedAt: 1 } }
    )
  }

  /**
   * Re-uses an orphaned image (e.g. removed and added back before cleanup ran).
   * Fails while a cleanup run holds the record, so a deletion in progress is never undone.
   */
  async reviveOrphan(url: string, now = new Date()): Promise<boolean> {
    const result = await UploadModel.updateOne(
      { url, status: 'orphaned', ...unlocked(now) },
      { $set: { status: 'attached' }, $unset: { orphanedAt: 1 } }
    )
    return result.modifiedCount === 1
  }

  async markOrphaned(urls: string[], now = new Date()): Promise<void> {
    if (urls.length === 0) return
    await UploadModel.updateMany(
      { url: { $in: urls }, status: { $in: ['ready', 'attached'] } },
      { $set: { status: 'orphaned', orphanedAt: now } }
    )
  }

  async setStatus(id: Types.ObjectId, status: UploadStatus, extra: Record<string, unknown> = {}) {
    await UploadModel.updateOne({ _id: id }, { $set: { status, ...extra }, $unset: { lockedUntil: 1 } })
  }

  async delete(id: Types.ObjectId): Promise<void> {
    await UploadModel.deleteOne({ _id: id })
  }

  async recordDeleteFailure(id: Types.ObjectId, error: string, retryAt: Date): Promise<void> {
    await UploadModel.updateOne(
      { _id: id },
      { $inc: { deleteAttempts: 1 }, $set: { lastError: error.slice(0, 500), lockedUntil: retryAt } }
    )
  }

  /** Atomically claims one record matching `filter` for `lockMs`, or returns null. */
  async claim(filter: Record<string, unknown>, lockMs: number, now = new Date()): Promise<IUpload | null> {
    return await UploadModel.findOneAndUpdate(
      { ...filter, ...unlocked(now) },
      { $set: { lockedUntil: new Date(now.getTime() + lockMs) } },
      { returnDocument: 'after', sort: { updatedAt: 1 } }
    )
  }

  /** True when any property (including soft-deleted ones, which can be restored) uses the URL. */
  async isReferenced(url: string): Promise<boolean> {
    return (await PropertyModel.exists({ images: url })) !== null
  }
}
