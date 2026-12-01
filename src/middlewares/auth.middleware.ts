import { Request, Response, NextFunction } from 'express'
import { JWTService } from '@/services/jwt.service.js'
import { AUTH_CONSTANTS } from '@/constants/auth.constants.js'
import { SessionExpiredError } from '@/constants/auth-errors.js'
import { ForbiddenError } from '@/constants/app-error.js'
import { UserRepository, AuthUserSnapshot } from '@/repositories/user.repository.js'
import type { UserRole } from '@/models/user.model.js'

export interface AuthUser {
  userId: string
  role: UserRole
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser
  }
}

/** Kept for existing imports: every Request may now carry `user`. */
export type AuthenticatedRequest = Request

export type AuthUserLoader = (userId: string) => Promise<AuthUserSnapshot | null>

const jwtService = new JWTService()
const userRepository = new UserRepository()

/**
 * Verifies the access-token cookie and re-checks the user in the database so that
 * deleted users, role changes and revoked sessions (logout / password change)
 * take effect immediately instead of when the token expires.
 */
export const createAuthMiddleware =
  (loadUser: AuthUserLoader) => async (req: Request, _res: Response, next: NextFunction) => {
    const token: unknown = req.cookies?.[AUTH_CONSTANTS.ACCESS_TOKEN_COOKIE]
    if (typeof token !== 'string' || token.length === 0) {
      return next(new SessionExpiredError('Unauthorized'))
    }

    let payload
    try {
      payload = jwtService.verifyAccessToken(token)
    } catch {
      return next(new SessionExpiredError('Invalid or expired token'))
    }

    const user = await loadUser(payload.userId)
    if (!user || user.tokenVersion !== payload.tv) {
      return next(new SessionExpiredError('Session is no longer valid'))
    }

    req.user = { userId: user.id, role: user.role }
    next()
  }

export const authMiddleware = createAuthMiddleware((id) => userRepository.findAuthSnapshot(id))

/** Must run after `authMiddleware`. */
export const requireRole =
  (...roles: UserRole[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new SessionExpiredError('Unauthorized'))
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError('You do not have permission to perform this action'))
    }
    next()
  }

/** Convenience guard for every /api/v1/admin route. */
export const adminOnly = [authMiddleware, requireRole('admin')]
