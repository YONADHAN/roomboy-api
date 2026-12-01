import { z } from 'zod'
import { Request, Response, NextFunction } from 'express'
import { isValidObjectId } from 'mongoose'
import { BadRequestError } from '@/constants/app-error.js'

export const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'must be a valid id')

/** Only http(s) URLs: blocks `javascript:` / `data:` URLs that `z.url()` would accept. */
export const httpUrlSchema = z.url({ protocol: /^https?$/, message: 'must be a valid http(s) URL' }).max(2048)

/** Images are embedded in HTTPS pages: plain http would be blocked or flagged as mixed content. */
export const httpsUrlSchema = z.url({ protocol: /^https$/, message: 'must be a valid https URL' }).max(2048)

/** Parses "true"/"false" query strings; anything else is rejected (z.coerce.boolean treats "false" as true). */
export const booleanQuerySchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional()

/** Escapes user input before embedding it in a RegExp / $regex (prevents ReDoS and regex errors). */
export const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `router.param('id', validateObjectIdParam)` – rejects malformed ids with a clean 400. */
export const validateObjectIdParam = (
  _req: Request,
  _res: Response,
  next: NextFunction,
  value: string
) => {
  if (!isValidObjectId(value) || !/^[a-f\d]{24}$/i.test(value)) {
    return next(new BadRequestError('Invalid id', 'INVALID_ID'))
  }
  next()
}

/** Express 5 types route params as `string | string[]`; our routes only use single segments. */
export const paramOf = (req: Request, name: string): string => {
  const value = req.params[name]
  return Array.isArray(value) ? value[0] : value
}
