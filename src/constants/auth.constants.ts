export const AUTH_CONSTANTS = {
  ACCESS_TOKEN_COOKIE: 'access_token',
  REFRESH_TOKEN_COOKIE: 'refresh_token',
  /** The refresh token is only sent to the auth routes (refresh, logout). */
  REFRESH_TOKEN_PATH: '/auth',
  /** How long the refresh token replaced by a refresh may still be used (parallel tabs). */
  REFRESH_REUSE_GRACE_MS: 30_000,
} as const
