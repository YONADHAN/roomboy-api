import { Schema, model, Document } from 'mongoose'

export const ENTITY_TYPES = ['property', 'product', 'service'] as const
export const FIELD_DATA_TYPES = ['string', 'number', 'boolean', 'select', 'multi-select'] as const

export type EntityType = (typeof ENTITY_TYPES)[number]
export type FieldDataType = (typeof FIELD_DATA_TYPES)[number]

export interface IFieldDefinition extends Document {
  entityType: EntityType

  fieldKey: string // rent, price, color
  label: string // Monthly Rent
  dataType: FieldDataType

  required: boolean
  options?: string[] // for select / multi-select

  rules?: {
    min?: number
    max?: number
    regex?: string
  }

  isActive: boolean
  isDeleted: boolean
  createdAt: Date
  updatedAt: Date
}

const FieldDefinitionSchema = new Schema<IFieldDefinition>(
  {
    entityType: {
      type: String,
      enum: ENTITY_TYPES,
      required: true,
    },
    fieldKey: {
      type: String,
      required: true,
      trim: true,
      match: /^[a-z0-9_]+$/,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    dataType: {
      type: String,
      enum: FIELD_DATA_TYPES,
      required: true,
    },
    required: {
      type: Boolean,
      default: false,
    },
    options: [String],
    rules: {
      min: Number,
      max: Number,
      regex: String,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
)

// fieldKey is unique per entity type (including soft-deleted rows, which are revived on re-create).
FieldDefinitionSchema.index({ entityType: 1, fieldKey: 1 }, { unique: true })
FieldDefinitionSchema.index({ entityType: 1, isDeleted: 1, isActive: 1 })

export const FieldDefinitionModel = model<IFieldDefinition>('FieldDefinition', FieldDefinitionSchema)
