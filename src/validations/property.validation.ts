import { z } from 'zod'
import { PROPERTY_STATUSES } from '@/models/property.model.js'
import { httpsUrlSchema, objectIdSchema } from '@/validations/common.validation.js'

const addressSchema = z.object({
  street: z.string().trim().max(300).optional(),
  city: z.string().trim().max(100).optional(),
  locality: z.string().trim().max(200).optional(),
})

const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})

export const MAX_PROPERTY_IMAGES = 30

export const CreatePropertySchema = z.object({
  title: z.string().trim().min(3).max(200),
  status: z.enum(PROPERTY_STATUSES).optional(),
  location: objectIdSchema, // Location ObjectId as string from frontend
  address: addressSchema,
  coordinates: coordinatesSchema,
  // Values are validated against field definitions in DynamicAttributeValidationService.
  attributes: z.record(z.string(), z.unknown()).optional(),
  images: z.array(httpsUrlSchema).max(MAX_PROPERTY_IMAGES).optional(),
})

export const UpdatePropertySchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  status: z.enum(PROPERTY_STATUSES).optional(),
  location: objectIdSchema.optional(),
  address: addressSchema.partial().optional(),
  coordinates: coordinatesSchema.optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  images: z.array(httpsUrlSchema).max(MAX_PROPERTY_IMAGES).optional(),
})

export const PropertyQuerySchema = z.object({
  status: z.enum(PROPERTY_STATUSES).optional(),
  city: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const UpdatePropertyStatusSchema = z.object({
  status: z.enum(PROPERTY_STATUSES),
})

export type CreatePropertyDTO = z.infer<typeof CreatePropertySchema>
export type UpdatePropertyDTO = z.infer<typeof UpdatePropertySchema>
export type PropertyQueryDTO = z.infer<typeof PropertyQuerySchema>
export type UpdatePropertyStatusDTO = z.infer<typeof UpdatePropertyStatusSchema>
