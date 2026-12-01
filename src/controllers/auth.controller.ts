import { Request, Response } from 'express'
import { AuthService } from '@/services/feature/auth.service.js'
import { SignInSchema, ChangePasswordSchema } from '@/validations/auth.validation.js'
import { AUTH_CONSTANTS } from '@/constants/auth.constants.js'
import { RefreshFailedError, SessionExpiredError } from '@/constants/auth-errors.js'

const authService = new AuthService()

// Express 5 forwards rejected promises from async handlers to the error middleware.
export class AuthController {
  async signin(req: Request, res: Response) {
    const data = SignInSchema.parse(req.body)
    const user = await authService.signin(data, res)
    res.status(200).json({ success: true, user })
  }

  async refresh(req: Request, res: Response) {
    const token: unknown = req.cookies?.[AUTH_CONSTANTS.REFRESH_TOKEN_COOKIE]
    if (typeof token !== 'string' || !token) {
      throw new RefreshFailedError('No refresh token')
    }

    await authService.refresh(token, res)
    res.status(200).json({ success: true, message: 'Token refreshed' })
  }

  async logout(req: Request, res: Response) {
    await authService.logout({
      access: req.cookies?.[AUTH_CONSTANTS.ACCESS_TOKEN_COOKIE],
      refresh: req.cookies?.[AUTH_CONSTANTS.REFRESH_TOKEN_COOKIE],
    })
    authService.clearSession(res)
    res.status(200).json({ success: true, message: 'Logged out successfully' })
  }

  async me(req: Request, res: Response) {
    if (!req.user) throw new SessionExpiredError('Unauthorized')
    const user = await authService.me(req.user.userId)
    res.status(200).json({ success: true, user })
  }

  async changePassword(req: Request, res: Response) {
    if (!req.user) throw new SessionExpiredError('Unauthorized')
    const data = ChangePasswordSchema.parse(req.body)

    await authService.changePassword(req.user.userId, data)
    // All sessions (including this one) were revoked; the client must sign in again.
    authService.clearSession(res)
    res.status(200).json({ success: true, message: 'Password changed successfully' })
  }
}
