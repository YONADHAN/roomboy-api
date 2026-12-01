import { Schema, model, Document, Types } from 'mongoose'
import { randomUUID } from 'crypto'
import type { Attributes } from '@/services/dynamic-attribute-validation.service.js'

export const PROPERTY_STATUSES = ['active', 'blocked', 'pending'] as const
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number]

export interface IPropertyBase {
  propertyId: string
  /** SEO-friendly public identifier, unique. Older documents may lack it until backfilled. */
  slug?: string
  title: string
  entityType: 'property'
  attributes: Attributes
  location: Types.ObjectId
  address: {
    street?: string
    city?: string
    locality?: string
  }
  coordinates: {
    lat: number
    lng: number
  }
  images: string[]
  status: PropertyStatus
  isDeleted: boolean
  createdAt: Date
  updatedAt: Date
}

export interface IProperty extends IPropertyBase, Document<Types.ObjectId> {}

const PropertySchema = new Schema<IProperty>(
  {
    propertyId: {
      type: String,
      default: () => randomUUID(),
      unique: true,
    },
    slug: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    entityType: {
      type: String,
      default: 'property',
    },
    attributes: {
      type: Schema.Types.Mixed,
      default: {},
    },
    location: {
      type: Schema.Types.ObjectId,
      ref: 'Location',
      required: true,
    },
    address: {
      street: String,
      city: String, // Cached for easier display if needed
      locality: String,
    },
    coordinates: {
      lat: { type: Number, required: true, min: -90, max: 90 },
      lng: { type: Number, required: true, min: -180, max: 180 },
    },
    images: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: PROPERTY_STATUSES,
      default: 'pending',
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
)

PropertySchema.index({
  title: 'text',
  'address.city': 1,
  'address.locality': 1,
})
// Public listing: active, non-deleted, newest first.
PropertySchema.index({ status: 1, isDeleted: 1, createdAt: -1 })
PropertySchema.index({ location: 1, isDeleted: 1 })
// Image reference checks before deleting an uploaded image (multikey).
PropertySchema.index({ images: 1 })

export const PropertyModel = model<IProperty>('Property', PropertySchema)
