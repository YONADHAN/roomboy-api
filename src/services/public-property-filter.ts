import { Types } from 'mongoose'
import type { FieldDefinitionLike } from '@/services/dynamic-attribute-validation.service.js'
import { PublicPropertyQueryDTO, RESERVED_PUBLIC_QUERY_KEYS } from '@/validations/public-property.validation.js'
import { escapeRegex } from '@/validations/common.validation.js'

/** Attribute key used for price display, price filters and price sorting. */
export const PRICE_ATTRIBUTE = 'monthly_rent'

/** Multi-select filters that require ALL selected values (others match ANY). */
const MATCH_ALL_FIELDS = new Set(['amenities'])

const MAX_FILTER_VALUES = 20

type RawQuery = Record<string, unknown>
type Filter = Record<string, unknown>

const toStringList = (value: unknown): string[] => {
  const list = Array.isArray(value) ? value : [value]
  return list
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, MAX_FILTER_VALUES)
}

const toNumber = (value: unknown): number | undefined => {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  const num = Number(raw)
  return Number.isFinite(num) ? num : undefined
}

const addRange = (filter: Filter, path: string, min?: number, max?: number) => {
  if (min === undefined && max === undefined) return
  const range: Record<string, number> = { ...((filter[path] as Record<string, number>) ?? {}) }
  if (min !== undefined) range.$gte = min
  if (max !== undefined) range.$lte = max
  filter[path] = range
}

export interface BuildFilterInput {
  query: PublicPropertyQueryDTO
  rawQuery: RawQuery
  /** Active field definitions for "property". */
  definitions: FieldDefinitionLike[]
  /** Resolved id of `query.location`, or null when the slug did not match a location. */
  locationId: Types.ObjectId | null
  /** Inactive/deleted locations: their properties are never listed. */
  hiddenLocationIds?: Types.ObjectId[]
}

/**
 * Builds the MongoDB filter for the public property listing.
 *
 * Only query keys that correspond to active field definitions are used, and
 * values are coerced/validated per data type, so arbitrary query parameters
 * (utm_source, $where, …) can neither break the query nor reach MongoDB.
 */
export const buildPublicPropertyFilter = ({
  query,
  rawQuery,
  definitions,
  locationId,
  hiddenLocationIds = [],
}: BuildFilterInput): Filter => {
  const filter: Filter = { status: 'active', isDeleted: { $ne: true } }
  if (hiddenLocationIds.length > 0) filter.location = { $nin: hiddenLocationIds }
  const and: Filter[] = []

  if (query.search) {
    const pattern = { $regex: escapeRegex(query.search), $options: 'i' }
    and.push({ $or: [{ title: pattern }, { 'address.city': pattern }, { 'address.locality': pattern }] })
  }

  if (query.city) {
    filter['address.city'] = { $regex: `^${escapeRegex(query.city)}$`, $options: 'i' }
  }

  if (query.locality) {
    filter['address.locality'] = { $regex: escapeRegex(query.locality), $options: 'i' }
  }

  if (query.location) {
    if (locationId) {
      filter.location = locationId
    } else {
      // Unknown slug: fall back to a broad text match on the address (e.g. "kakkanad-kochi").
      const parts = query.location.split('-').filter(Boolean).map(escapeRegex)
      if (parts.length > 0) {
        const pattern = { $regex: parts.join('|'), $options: 'i' }
        and.push({ $or: [{ 'address.city': pattern }, { 'address.locality': pattern }] })
      }
    }
  }

  // Legacy price filter names used by the public site.
  addRange(filter, `attributes.${PRICE_ATTRIBUTE}`, toNumber(rawQuery.min_rent), toNumber(rawQuery.max_rent))

  const byKey = new Map(definitions.map((def) => [def.fieldKey, def]))

  for (const [key, value] of Object.entries(rawQuery)) {
    if (RESERVED_PUBLIC_QUERY_KEYS.has(key) || key === 'min_rent' || key === 'max_rent') continue

    // Generic number ranges: <fieldKey>_min / <fieldKey>_max
    const rangeMatch = /^(.+)_(min|max)$/.exec(key)
    if (rangeMatch && byKey.get(rangeMatch[1])?.dataType === 'number' && !byKey.has(key)) {
      const num = toNumber(value)
      const path = `attributes.${rangeMatch[1]}`
      if (rangeMatch[2] === 'min') addRange(filter, path, num, undefined)
      else addRange(filter, path, undefined, num)
      continue
    }

    const def = byKey.get(key)
    if (!def) continue // Unknown parameter: ignore.
    const path = `attributes.${key}`

    switch (def.dataType) {
      case 'select':
      case 'multi-select': {
        const values = toStringList(value).filter((v) => !def.options || def.options.includes(v))
        if (values.length === 0) break
        filter[path] =
          def.dataType === 'multi-select' && MATCH_ALL_FIELDS.has(key) ? { $all: values } : { $in: values }
        break
      }
      case 'boolean': {
        const [raw] = toStringList(value)
        if (raw === 'true' || raw === 'false') filter[path] = raw === 'true'
        break
      }
      case 'number': {
        const num = toNumber(value)
        if (num !== undefined) filter[path] = num
        break
      }
      case 'string': {
        const [text] = toStringList(value)
        if (text) filter[path] = { $regex: escapeRegex(text.slice(0, 100)), $options: 'i' }
        break
      }
    }
  }

  if (and.length > 0) filter.$and = and
  return filter
}

export const buildPublicPropertySort = (sort: PublicPropertyQueryDTO['sort']): Record<string, 1 | -1> => {
  switch (sort) {
    case 'oldest':
      return { createdAt: 1, _id: 1 }
    case 'price_asc':
      return { [`attributes.${PRICE_ATTRIBUTE}`]: 1, createdAt: -1, _id: -1 }
    case 'price_desc':
      return { [`attributes.${PRICE_ATTRIBUTE}`]: -1, createdAt: -1, _id: -1 }
    case 'newest':
    default:
      return { createdAt: -1, _id: -1 }
  }
}
