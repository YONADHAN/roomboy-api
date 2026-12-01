import { z } from 'zod'
import { ENTITY_TYPES } from '@/models/field-definition.model.js'

export const PUBLIC_SORT_OPTIONS = ['newest', 'oldest', 'price_asc', 'price_desc'] as const

/** Accepts `?x=a` or `?x=a&x=b` and returns the first value. */
const single = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (Array.isArray(value) ? value[0] : value), schema)

// Public property list query. Dynamic attribute filters are parsed separately
// against the active field definitions (see buildPublicPropertyFilter).
export const PublicPropertyQuerySchema = z.object({
  city: single(z.string().trim().max(100).optional()),
  location: single(z.string().trim().toLowerCase().max(120).optional()), // Location slug
  locality: single(z.string().trim().max(100).optional()),
  search: single(z.string().trim().max(100).optional()),
  sort: single(z.enum(PUBLIC_SORT_OPTIONS).default('newest')),
  page: single(z.coerce.number().int().min(1).max(1000).default(1)),
  limit: single(z.coerce.number().int().min(1).max(50).default(20)),
})

export const RESERVED_PUBLIC_QUERY_KEYS = new Set(Object.keys(PublicPropertyQuerySchema.shape))

// Field definition query for public use
export const PublicFieldDefinitionQuerySchema = z.object({
  entityType: single(z.enum(ENTITY_TYPES)),
})

export const PublicSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9-]+$/, 'Invalid slug')

export type PublicPropertyQueryDTO = z.infer<typeof PublicPropertyQuerySchema>
export type PublicFieldDefinitionQueryDTO = z.infer<typeof PublicFieldDefinitionQuerySchema>
