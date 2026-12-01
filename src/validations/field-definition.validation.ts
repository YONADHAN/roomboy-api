import { z } from 'zod'
import { ENTITY_TYPES, FIELD_DATA_TYPES } from '@/models/field-definition.model.js'
import { booleanQuerySchema } from '@/validations/common.validation.js'

// Validation for fieldKey: lowercase, alphanumeric, underscore only
const fieldKeyRegex = /^[a-z0-9_]+$/

const isSelectType = (dataType?: string) => dataType === 'select' || dataType === 'multi-select'

const optionsSchema = z
  .array(z.string().trim().min(1, 'Options cannot be empty').max(100))
  .max(100)
  .refine((options) => new Set(options).size === options.length, 'Options must be unique')

const regexSchema = z
  .string()
  .max(500)
  .refine((pattern) => {
    try {
      new RegExp(pattern)
      return true
    } catch {
      return false
    }
  }, 'Regex is not a valid regular expression')

// `null` lets the admin form clear a previously set rule.
const rulesSchema = z
  .object({
    min: z.number().finite().nullable().optional(),
    max: z.number().finite().nullable().optional(),
    regex: z.union([regexSchema, z.literal('')]).nullable().optional(),
  })
  .refine((rules) => rules.min == null || rules.max == null || rules.min <= rules.max, {
    message: 'Minimum must be less than or equal to maximum',
    path: ['max'],
  })

export const CreateFieldDefinitionSchema = z
  .object({
    entityType: z.enum(ENTITY_TYPES),
    fieldKey: z
      .string()
      .trim()
      .min(1, 'Field key is required')
      .max(64)
      .regex(fieldKeyRegex, 'Field key must be lowercase, alphanumeric, and underscore only'),
    label: z.string().trim().min(1, 'Label is required').max(100),
    dataType: z.enum(FIELD_DATA_TYPES),
    required: z.boolean().default(false),
    options: optionsSchema.optional(),
    rules: rulesSchema.optional(),
    isActive: z.boolean().default(true),
  })
  .refine((data) => !isSelectType(data.dataType) || (data.options && data.options.length > 0), {
    message: 'Options are required for select and multi-select data types',
    path: ['options'],
  })

// fieldKey and entityType are immutable: they are stripped from updates.
export const UpdateFieldDefinitionSchema = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    dataType: z.enum(FIELD_DATA_TYPES).optional(),
    required: z.boolean().optional(),
    options: optionsSchema.optional(),
    rules: rulesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => !isSelectType(data.dataType) || (data.options && data.options.length > 0), {
    message: 'Options are required when updating to select or multi-select data types',
    path: ['options'],
  })

export const FieldDefinitionQuerySchema = z.object({
  entityType: z.enum(ENTITY_TYPES).optional(),
  isActive: booleanQuerySchema,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export type CreateFieldDefinitionDTO = z.infer<typeof CreateFieldDefinitionSchema>
export type UpdateFieldDefinitionDTO = z.infer<typeof UpdateFieldDefinitionSchema>
export type FieldDefinitionQueryDTO = z.infer<typeof FieldDefinitionQuerySchema>

/** Converts the validated `rules` object into a Mongo-ready value (empty/null rules dropped). */
export const normaliseRules = (rules?: CreateFieldDefinitionDTO['rules']) => {
  if (!rules) return undefined
  const result: { min?: number; max?: number; regex?: string } = {}
  if (rules.min != null) result.min = rules.min
  if (rules.max != null) result.max = rules.max
  if (rules.regex) result.regex = rules.regex
  return result
}
