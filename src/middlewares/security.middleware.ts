import { Request, Response, NextFunction } from 'express'
import { getAllowedOrigins } from '@/config/env.js'
import { ForbiddenError } from '@/constants/app-error.js'
import type { CorsOptions } from 'cors'

/** Minimal hardening headers for a JSON API (no new dependency needed). */
export const securityHeaders = (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  next()
}

export const buildCorsOptions = (): CorsOptions => ({
  origin(origin, callback) {
    // Non-browser clients (curl, server-side rendering in Next.js) send no Origin header.
    if (!origin) return callback(null, true)
    if (getAllowedOrigins().includes(origin)) return callback(null, true)
    callback(new ForbiddenError('Origin not allowed by CORS', 'CORS_NOT_ALLOWED'))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type'],
  maxAge: 600,
})

/** Admin mutations must be JSON so that cross-site HTML form posts (CSRF) are rejected. */
export const requireJsonBody = (req: Request, _res: Response, next: NextFunction) => {
  const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding']
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
    return next(new ForbiddenError('Content-Type must be application/json', 'UNSUPPORTED_CONTENT_TYPE'))
  }
  next()
}
