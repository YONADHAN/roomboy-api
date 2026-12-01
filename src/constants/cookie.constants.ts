import type { CookieOptions } from 'express'
import { isProduction } from '@/config/env.js'

/**
 * Auth cookies are HttpOnly so JavaScript can never read the tokens.
 *
 * In production the admin dashboard and API are served from different sites
 * (e.g. *.vercel.app and *.onrender.com), so cookies must be `SameSite=None; Secure`
 * to be sent on cross-site XHR. CSRF is mitigated by the strict CORS allow-list
 * (disallowed origins are rejected before reaching any route) and by the API
 * only accepting JSON bodies for state-changing requests.
 */
export const getCookieOptions = (): CookieOptions => {
  const production = isProduction()
  return {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: '/',
  }
}
