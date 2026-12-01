import { FieldDefinitionModel, FieldDataType, EntityType } from '@/models/field-definition.model.js'
import { BadRequestError } from '@/constants/app-error.js'

export type AttributeValue = string | number | boolean | string[]
export type Attributes = Record<string, AttributeValue>

/** The subset of a field definition the validator needs (plain object, DB-agnostic). */
export interface FieldDefinitionLike {
  fieldKey: string
  label: string
  dataType: FieldDataType
  required: boolean
  isActive: boolean
  options?: string[]
  rules?: { min?: number | null; max?: number | null; regex?: string | null }
}

export interface AttributeIssue {
  path: string
  message: string
}

export interface AttributeValidationResult {
  /** Normalised attributes for active fields only (empty values removed). */
  attributes: Attributes
  /**
   * Field keys of all existing-but-inactive definitions. Submitted values for them are
   * ignored; callers may preserve previously stored values for these keys.
   */
  inactiveKeys: string[]
}

const MAX_STRING_LENGTH = 5000

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0)

/**
 * Validates and normalises dynamic attributes against field definitions.
 *
 * - Unknown keys (no definition at all, or deleted definition) are rejected.
 * - Submitted keys of inactive definitions are ignored.
 * - Empty values ('' / null / []) are treated as "not provided".
 * - Required active fields must be provided.
 * - Numeric strings are accepted for number fields and converted.
 *
 * Throws BadRequestError listing every problem found.
 */
export const validateAttributes = (
  definitions: FieldDefinitionLike[],
  input: Record<string, unknown>
): AttributeValidationResult => {
  const issues: AttributeIssue[] = []
  const byKey = new Map(definitions.map((def) => [def.fieldKey, def]))
  const attributes: Attributes = {}
  const inactiveKeys = definitions.filter((def) => !def.isActive).map((def) => def.fieldKey)

  for (const [key, rawValue] of Object.entries(input)) {
    const def = byKey.get(key)
    if (!def) {
      issues.push({ path: `attributes.${key}`, message: `"${key}" is not a valid field` })
      continue
    }
    if (!def.isActive) continue
    if (isEmpty(rawValue)) continue

    const result = normaliseValue(def, rawValue)
    if (typeof result === 'string') {
      issues.push({ path: `attributes.${key}`, message: result })
    } else {
      attributes[key] = result.value
    }
  }

  for (const def of definitions) {
    if (def.isActive && def.required && attributes[def.fieldKey] === undefined) {
      const alreadyReported = issues.some((issue) => issue.path === `attributes.${def.fieldKey}`)
      if (!alreadyReported) {
        issues.push({ path: `attributes.${def.fieldKey}`, message: `"${def.label}" is required` })
      }
    }
  }

  if (issues.length > 0) {
    throw new BadRequestError(issues[0].message, 'INVALID_ATTRIBUTES', issues)
  }

  return { attributes, inactiveKeys }
}

/** Returns the normalised value, or an error message string. */
const normaliseValue = (
  def: FieldDefinitionLike,
  value: unknown
): { value: AttributeValue } | string => {
  const label = `"${def.label}"`

  switch (def.dataType) {
    case 'string': {
      if (typeof value !== 'string') return `${label} must be text`
      const text = value.trim()
      if (text.length > MAX_STRING_LENGTH) return `${label} must be at most ${MAX_STRING_LENGTH} characters`
      if (def.rules?.regex) {
        let pattern: RegExp
        try {
          pattern = new RegExp(def.rules.regex)
        } catch {
          return `${label} has an invalid validation pattern; please fix the field definition`
        }
        if (!pattern.test(text)) return `${label} format is invalid`
      }
      return { value: text }
    }

    case 'number': {
      const num =
        typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
      if (!Number.isFinite(num)) return `${label} must be a number`
      if (def.rules?.min !== undefined && def.rules.min !== null && num < def.rules.min) {
        return `${label} must be at least ${def.rules.min}`
      }
      if (def.rules?.max !== undefined && def.rules.max !== null && num > def.rules.max) {
        return `${label} must be at most ${def.rules.max}`
      }
      return { value: num }
    }

    case 'boolean':
      if (typeof value !== 'boolean') return `${label} must be true or false`
      return { value }

    case 'select':
      if (typeof value !== 'string' || !def.options?.includes(value)) {
        return `${label} must be one of: ${(def.options ?? []).join(', ')}`
      }
      return { value }

    case 'multi-select': {
      if (!Array.isArray(value)) return `${label} must be a list`
      const invalid = value.find((item) => typeof item !== 'string' || !def.options?.includes(item))
      if (invalid !== undefined) return `"${String(invalid)}" is not a valid option for ${label}`
      return { value: Array.from(new Set(value as string[])) }
    }

    default:
      return `Unsupported data type for ${label}`
  }
}

export class DynamicAttributeValidationService {
  /** Loads all non-deleted definitions for the entity and validates `attributes` against them. */
  async validate(entityType: EntityType, attributes: Record<string, unknown>): Promise<AttributeValidationResult> {
    const definitions = await FieldDefinitionModel.find({ entityType, isDeleted: { $ne: true } })
      .select('fieldKey label dataType required isActive options rules')
      .lean<FieldDefinitionLike[]>()

    return validateAttributes(definitions, attributes)
  }
}
