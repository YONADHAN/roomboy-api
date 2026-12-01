import { AppError } from '@/constants/app-error.js'

export class InvalidCredentialsError extends AppError {
  constructor() {
    super('Invalid email or password', 401, 'INVALID_CREDENTIALS')
  }
}

/** Access token missing/expired/invalid. The admin client reacts by calling /auth/refresh. */
export class SessionExpiredError extends AppError {
  constructor(message = 'Session expired') {
    super(message, 401, 'SESSION_EXPIRED')
  }
}

/** Refresh token missing/expired/revoked. The admin client must sign in again. */
export class RefreshFailedError extends AppError {
  constructor(message = 'Session ended, please sign in again') {
    super(message, 401, 'REFRESH_FAILED')
  }
}
