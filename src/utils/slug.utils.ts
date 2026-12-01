import { randomBytes } from 'crypto'
import { isDuplicateKeyError } from '@/utils/db-errors.js'

/**
 * Creates a URL-friendly slug from a string.
 * @param text The text to slugify (e.g., "Kakkanad Kochi")
 * @returns A slugified string (e.g., "kakkanad-kochi")
 */
export const createSlug = (
  text: string,
  options: {
    lower?: boolean
    separator?: string
    strict?: boolean
  } = {}
): string => {
  const { lower = true, separator = '-', strict = false } = options
  const sep = separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  let slug = text.trim()

  if (lower) {
    slug = slug.toLowerCase()
  }

  // Remove accents/diacritics
  slug = slug.normalize('NFD').replace(/[̀-ͯ]/g, '')

  // Replace whitespace, underscores and dots with the separator
  slug = slug.replace(/[\s_.]+/g, separator)

  if (strict) {
    slug = slug.replace(new RegExp(`[^a-zA-Z0-9${sep}]`, 'g'), '')
  } else {
    slug = slug.replace(new RegExp(`[^a-zA-Z0-9${sep}-]`, 'g'), '')
  }

  // Collapse consecutive separators and trim them from both ends
  slug = slug.replace(new RegExp(`${sep}+`, 'g'), separator)
  slug = slug.replace(new RegExp(`^${sep}+|${sep}+$`, 'g'), '')

  return slug
}

const MAX_SLUG_LENGTH = 80

/**
 * Returns `base` (or `base-2`, `base-3`, …) that does not exist yet according to `exists`.
 * Falls back to a random suffix after `maxAttempts` collisions.
 *
 * A unique index on the slug column is still the final guard against races.
 */
export const generateUniqueSlug = async (
  text: string,
  exists: (slug: string) => Promise<boolean>,
  { fallback = 'item', maxAttempts = 20 }: { fallback?: string; maxAttempts?: number } = {}
): Promise<string> => {
  const base = createSlug(text, { strict: true }).slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '') || fallback

  if (!(await exists(base))) return base

  for (let i = 2; i <= maxAttempts; i++) {
    const candidate = `${base}-${i}`
    if (!(await exists(candidate))) return candidate
  }

  return `${base}-${randomBytes(3).toString('hex')}`
}

/**
 * Runs `save(slug)` with a freshly generated slug, retrying with a new one when a
 * concurrent writer claimed the same slug between the existence check and the
 * insert (the unique index reports that as E11000 on `slug`).
 */
export const withUniqueSlug = async <T>(
  generate: () => Promise<string>,
  save: (slug: string) => Promise<T>,
  attempts = 5
): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save(await generate())
    } catch (error) {
      if (attempt >= attempts || !isDuplicateKeyError(error, 'slug')) throw error
    }
  }
}
