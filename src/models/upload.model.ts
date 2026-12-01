import { Schema, model, Document, Types } from 'mongoose'

/**
 * Lifecycle of an image uploaded through a signed Cloudinary upload:
 *
 * - `pending`  – a signature was issued; the browser may or may not have uploaded yet.
 * - `ready`    – the upload was confirmed and validated on the server. The URL may be
 *                stored on properties. Not saved on any property yet.
 * - `attached` – saved on at least one property.
 * - `orphaned` – no property references the image any more; it is deleted from
 *                Cloudinary after a grace period (references are re-checked first).
 *
 * Uploads that stay `pending` or `ready` (form abandoned) are deleted by the same
 * cleanup. A record is removed only after Cloudinary confirmed the deletion, so a
 * failed delete is retried later instead of leaving an untracked file behind.
 */
export const UPLOAD_STATUSES = ['pending', 'ready', 'attached', 'orphaned'] as const
export type UploadStatus = (typeof UPLOAD_STATUSES)[number]

export interface IUpload extends Document<Types.ObjectId> {
  /** Random id issued with the signature; also the last segment of `publicId`. */
  uploadId: string
  publicId: string
  status: UploadStatus
  createdBy: Types.ObjectId
  url?: string
  format?: string
  bytes?: number
  width?: number
  height?: number
  /** Pending uploads must be confirmed before this time. */
  expiresAt: Date
  orphanedAt?: Date
  /** Cleanup claim so several API instances never process the same record at once. */
  lockedUntil?: Date
  deleteAttempts: number
  lastError?: string
  createdAt: Date
  updatedAt: Date
}

const UploadSchema = new Schema<IUpload>(
  {
    uploadId: { type: String, required: true, unique: true },
    publicId: { type: String, required: true, unique: true },
    status: { type: String, enum: UPLOAD_STATUSES, required: true, default: 'pending' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    url: { type: String },
    format: { type: String },
    bytes: { type: Number },
    width: { type: Number },
    height: { type: Number },
    expiresAt: { type: Date, required: true },
    orphanedAt: { type: Date },
    lockedUntil: { type: Date },
    deleteAttempts: { type: Number, default: 0 },
    lastError: { type: String },
  },
  { timestamps: true }
)

UploadSchema.index({ url: 1 }, { unique: true, partialFilterExpression: { url: { $type: 'string' } } })
UploadSchema.index({ status: 1, updatedAt: 1 })

export const UploadModel = model<IUpload>('Upload', UploadSchema)
