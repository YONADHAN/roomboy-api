import { z } from 'zod'
import { booleanQuerySchema } from '@/validations/common.validation.js'

const text = (max: number) => z.string().trim().min(2).max(max)

export const CreateLocationSchema = z.object({
  name: text(100),
  city: text(100),
  state: text(100),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().default(true).optional(),
})

export const UpdateLocationSchema = z.object({
  name: text(100).optional(),
  city: text(100).optional(),
  state: text(100).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
})

export const LocationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  // "true"/"false" strings: z.coerce.boolean() would turn "false" into true.
  isActive: booleanQuerySchema,
})

export type CreateLocationDTO = z.infer<typeof CreateLocationSchema>
export type UpdateLocationDTO = z.infer<typeof UpdateLocationSchema>
export type LocationQueryDTO = z.infer<typeof LocationQuerySchema>
