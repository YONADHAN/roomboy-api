import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { getEnv } from '@/config/env.js'
import type { UserRole } from '@/models/user.model.js'

export interface TokenPayload {
  userId: string
  role: UserRole
  /** User.tokenVersion at the time the token was issued. */
  tv: number
}

const TokenPayloadSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(['user', 'admin']),
  tv: z.number().int().min(0),
})

const ACCESS_AUDIENCE = 'roomboy-access'
const REFRESH_AUDIENCE = 'roomboy-refresh'
const ISSUER = 'roomboy-api'

type ExpiresIn = NonNullable<jwt.SignOptions['expiresIn']>

export class JWTService {
  signAccessToken(payload: TokenPayload): string {
    const env = getEnv()
    return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      expiresIn: env.ACCESS_TOKEN_EXPIRY as ExpiresIn,
      audience: ACCESS_AUDIENCE,
      issuer: ISSUER,
      algorithm: 'HS256',
    })
  }

  signRefreshToken(payload: TokenPayload): string {
    const env = getEnv()
    return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
      expiresIn: env.REFRESH_TOKEN_EXPIRY as ExpiresIn,
      audience: REFRESH_AUDIENCE,
      issuer: ISSUER,
      algorithm: 'HS256',
    })
  }

  /** Throws (JsonWebTokenError / TokenExpiredError / ZodError) when the token is invalid. */
  verifyAccessToken(token: string): TokenPayload {
    const decoded = jwt.verify(token, getEnv().JWT_ACCESS_SECRET, {
      audience: ACCESS_AUDIENCE,
      issuer: ISSUER,
      algorithms: ['HS256'],
    })
    return TokenPayloadSchema.parse(decoded)
  }

  verifyRefreshToken(token: string): TokenPayload {
    const decoded = jwt.verify(token, getEnv().JWT_REFRESH_SECRET, {
      audience: REFRESH_AUDIENCE,
      issuer: ISSUER,
      algorithms: ['HS256'],
    })
    return TokenPayloadSchema.parse(decoded)
  }
}
