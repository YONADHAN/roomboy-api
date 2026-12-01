import bcrypt from 'bcrypt'
import { Response } from 'express'
import { UserRepository } from '@/repositories/user.repository.js'
import { JWTService, TokenPayload } from '@/services/jwt.service.js'
import { AUTH_CONSTANTS } from '@/constants/auth.constants.js'
import { getCookieOptions } from '@/constants/cookie.constants.js'
import { getEnv, durationToMs } from '@/config/env.js'
import { SignInDTO, ChangePasswordDTO } from '@/validations/auth.validation.js'
import { InvalidCredentialsError, RefreshFailedError } from '@/constants/auth-errors.js'
import { BadRequestError, NotFoundError } from '@/constants/app-error.js'

export const BCRYPT_ROUNDS = 12

const userRepo = new UserRepository()
const jwtService = new JWTService()

// Compared against when the email is unknown so response timing does not reveal
// whether an account exists.
const DUMMY_HASH = bcrypt.hashSync('roomboy-timing-equaliser', BCRYPT_ROUNDS)

export interface PublicUser {
  name: string
  email: string
  role: 'user' | 'admin'
}

export class AuthService {
  private issueSession(res: Response, payload: TokenPayload) {
    const env = getEnv()
    const cookieOptions = getCookieOptions()

    res.cookie(AUTH_CONSTANTS.ACCESS_TOKEN_COOKIE, jwtService.signAccessToken(payload), {
      ...cookieOptions,
      maxAge: durationToMs(env.ACCESS_TOKEN_EXPIRY),
    })
    res.cookie(AUTH_CONSTANTS.REFRESH_TOKEN_COOKIE, jwtService.signRefreshToken(payload), {
      ...cookieOptions,
      maxAge: durationToMs(env.REFRESH_TOKEN_EXPIRY),
    })
  }

  clearSession(res: Response) {
    // Cookies are only removed when the attributes (path, secure, sameSite) match.
    const cookieOptions = getCookieOptions()
    res.clearCookie(AUTH_CONSTANTS.ACCESS_TOKEN_COOKIE, cookieOptions)
    res.clearCookie(AUTH_CONSTANTS.REFRESH_TOKEN_COOKIE, cookieOptions)
  }

  async signin(data: SignInDTO, res: Response): Promise<PublicUser> {
    const user = await userRepo.findByEmailWithPassword(data.email)

    const isMatch = await bcrypt.compare(data.password, user?.password ?? DUMMY_HASH)
    if (!user || !isMatch) {
      throw new InvalidCredentialsError()
    }

    // Only administrators can use the dashboard.
    if (user.role !== 'admin') {
      throw new InvalidCredentialsError()
    }

    this.issueSession(res, {
      userId: user._id.toString(),
      role: user.role,
      tv: user.tokenVersion ?? 0,
    })

    return { name: user.name, email: user.email, role: user.role }
  }

  /** Rotates both tokens. Fails if the refresh token was revoked by logout/password change. */
  async refresh(token: string, res: Response): Promise<void> {
    let payload: TokenPayload
    try {
      payload = jwtService.verifyRefreshToken(token)
    } catch {
      throw new RefreshFailedError()
    }

    const user = await userRepo.findAuthSnapshot(payload.userId)
    if (!user || user.tokenVersion !== payload.tv || user.role !== 'admin') {
      throw new RefreshFailedError()
    }

    this.issueSession(res, { userId: user.id, role: user.role, tv: user.tokenVersion })
  }

  /** Revokes all outstanding tokens of the user identified by either cookie (if valid). */
  async logout(tokens: { access?: unknown; refresh?: unknown }): Promise<void> {
    const candidates: { token: unknown; verify: (t: string) => TokenPayload }[] = [
      { token: tokens.refresh, verify: (t) => jwtService.verifyRefreshToken(t) },
      { token: tokens.access, verify: (t) => jwtService.verifyAccessToken(t) },
    ]

    for (const { token, verify } of candidates) {
      if (typeof token !== 'string' || !token) continue
      try {
        const payload = verify(token)
        const user = await userRepo.findAuthSnapshot(payload.userId)
        if (user && user.tokenVersion === payload.tv) {
          await userRepo.incrementTokenVersion(user.id)
        }
        return
      } catch {
        // Invalid or expired token: nothing to revoke, try the next one.
      }
    }
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await userRepo.findById(userId)
    if (!user) throw new NotFoundError('User')
    return { name: user.name, email: user.email, role: user.role }
  }

  async changePassword(userId: string, data: ChangePasswordDTO): Promise<void> {
    const user = await userRepo.findByIdWithPassword(userId)
    if (!user) {
      throw new NotFoundError('User')
    }

    const isMatch = await bcrypt.compare(data.currentPassword, user.password)
    if (!isMatch) {
      // 400 (not 401): the session itself is valid, only the supplied password is wrong.
      throw new BadRequestError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD')
    }

    const hashedPassword = await bcrypt.hash(data.newPassword, BCRYPT_ROUNDS)
    await userRepo.updatePasswordAndRevokeSessions(userId, hashedPassword)
  }
}
