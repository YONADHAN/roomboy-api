import { Schema, model, Document } from 'mongoose'

export interface ILocation extends Document {
  name: string
  city: string
  state: string
  slug: string
  description?: string
  isActive: boolean
  isDeleted: boolean
  createdAt: Date
  updatedAt: Date
}

const LocationSchema = new Schema<ILocation>(
  {
    name: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
)

LocationSchema.index({ isDeleted: 1, isActive: 1, createdAt: -1 })

export const LocationModel = model<ILocation>('Location', LocationSchema)
