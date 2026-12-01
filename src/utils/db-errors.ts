/** True for a MongoDB duplicate-key error (E11000), optionally only when it concerns `field`. */
export const isDuplicateKeyError = (error: unknown, field?: string): boolean => {
  if (typeof error !== 'object' || error === null || (error as { code?: unknown }).code !== 11000) return false
  if (!field) return true
  const { keyPattern, keyValue } = error as { keyPattern?: object; keyValue?: object }
  return field in (keyPattern ?? keyValue ?? {})
}
