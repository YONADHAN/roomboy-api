import { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'
import mongoose from 'mongoose'
import { AppError } from '@/constants/app-error.js'

interface ErrorBody {
  message: string
  code?: string
  errors?: { path: string; message: string }[]
}

const formatZodIssues = (error: ZodError) =>
  error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))

const hasNumericCode = (err: unknown, code: number): err is { code: number; keyPattern?: object } =>
  typeof err === 'object' && err !== null && (err as { code?: unknown }).code === code

/** body-parser errors carry `type` and `status`. */
const bodyParserError = (err: unknown): { status: number; type: string } | null => {
  if (typeof err !== 'object' || err === null) return null
  const { type, status } = err as { type?: unknown; status?: unknown }
  return typeof type === 'string' && typeof status === 'number' ? { type, status } : null
}

export const errorMiddleware = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const send = (status: number, body: ErrorBody) => res.status(status).json(body)

  if (err instanceof ZodError) {
    const errors = formatZodIssues(err)
    const first = errors[0]
    return send(400, {
      message: first ? `Validation failed: ${first.path ? `${first.path}: ` : ''}${first.message}` : 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors,
    })
  }

  if (err instanceof AppError) {
    const body: ErrorBody = { message: err.message, code: err.code }
    if (Array.isArray(err.details)) body.errors = err.details
    return send(err.statusCode, body)
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.entries(err.errors).map(([path, e]) => ({ path, message: e.message }))
    return send(400, { message: 'Validation failed', code: 'VALIDATION_ERROR', errors })
  }

  if (err instanceof mongoose.Error.CastError) {
    return send(400, { message: `Invalid value for ${err.path}`, code: 'INVALID_ID' })
  }

  if (hasNumericCode(err, 11000)) {
    const field = Object.keys(err.keyPattern ?? {})[0] ?? 'field'
    return send(409, { message: `A record with this ${field} already exists`, code: 'DUPLICATE_KEY' })
  }

  const parserError = bodyParserError(err)
  if (parserError) {
    if (parserError.type === 'entity.parse.failed') {
      return send(400, { message: 'Malformed JSON body', code: 'INVALID_JSON' })
    }
    if (parserError.type === 'entity.too.large') {
      return send(413, { message: 'Request body is too large', code: 'PAYLOAD_TOO_LARGE' })
    }
    if (parserError.status >= 400 && parserError.status < 500) {
      return send(parserError.status, { message: 'Invalid request body', code: 'INVALID_BODY' })
    }
  }

  // Unknown / system errors: log the details, never leak them to the client.
  console.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, err)
  return send(500, { message: 'Internal server error', code: 'INTERNAL_ERROR' })
}

export const notFoundHandler = (req: Request, res: Response) => {
  res.status(404).json({ message: `Route ${req.method} ${req.path} not found`, code: 'ROUTE_NOT_FOUND' })
}
