import { z } from 'zod'

/**
 * Centralised, validated environment configuration.
 *
 * `getEnv()` parses `process.env` once and caches the result. Call `loadEnv()`
 * at startup so that missing/invalid configuration fails fast with a clear
 * message instead of surfacing later as an obscure runtime error.
 */

const DURATION_REGEX = /^(\d+)([smhd])$/

const duration = (fallback: string) =>
  z
    .string()
    .regex(DURATION_REGEX, 'must look like 15m, 12h, 30d (units: s, m, h, d)')
    .default(fallback)

const originList = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  )
  .pipe(z.array(z.url({ protocol: /^https?$/ })))

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),

    // `MONGO_URI` is accepted for backwards compatibility with older deployments.
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'must start with mongodb:// or mongodb+srv://'),

    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters long'),
    JWT_REFRESH_SECRET: z.string().min(32, 'must be at least 32 characters long'),
    ACCESS_TOKEN_EXPIRY: duration('15m'),
    REFRESH_TOKEN_EXPIRY: duration('30d'),

    // Browser origins allowed to call the API with credentials.
    ADMIN_URL: originList,
    FRONTEND_URL: originList,

    // Trust the first reverse proxy hop (Render, Railway, Nginx) for client IPs.
    // Set to "false" when the API is exposed directly to the internet.
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),

    // Optional one-time admin bootstrap. Only used when no admin user exists yet.
    ADMIN_SEED_NAME: z.string().min(1).default('Administrator'),
    ADMIN_SEED_EMAIL: z.email().optional(),
    ADMIN_SEED_PASSWORD: z.string().min(12, 'must be at least 12 characters long').optional(),
  })
  .superRefine((env, ctx) => {
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'must be different from JWT_ACCESS_SECRET',
      })
    }
    if (env.NODE_ENV === 'production') {
      if (env.ADMIN_URL.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['ADMIN_URL'], message: 'is required in production' })
      }
      if (env.FRONTEND_URL.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['FRONTEND_URL'], message: 'is required in production' })
      }
    }
    if (Boolean(env.ADMIN_SEED_EMAIL) !== Boolean(env.ADMIN_SEED_PASSWORD)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_SEED_PASSWORD'],
        message: 'ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD must be set together',
      })
    }
  })

export type Env = z.infer<typeof EnvSchema>

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n  - ${problems.join('\n  - ')}`)
    this.name = 'EnvValidationError'
  }
}

const DEV_DEFAULT_ORIGINS = ['http://localhost:5173', 'http://localhost:3000']

let cached: Env | null = null

export const parseEnv = (source: NodeJS.ProcessEnv): Env => {
  const input = {
    ...source,
    MONGODB_URI: source.MONGODB_URI || source.MONGO_URI,
  }
  // Treat empty strings as "not set" so placeholders like `ADMIN_SEED_EMAIL=` are ignored.
  for (const [key, value] of Object.entries(input)) {
    if (value === '') delete (input as Record<string, unknown>)[key]
  }

  const result = EnvSchema.safeParse(input)
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const key = issue.path.join('.') || '(root)'
      return issue.code === 'invalid_type' && issue.input === undefined
        ? `${key} is required but not set`
        : `${key} ${issue.message}`
    })
    throw new EnvValidationError(problems)
  }

  const env = result.data
  if (env.NODE_ENV !== 'production') {
    if (env.ADMIN_URL.length === 0) env.ADMIN_URL = [DEV_DEFAULT_ORIGINS[0]]
    if (env.FRONTEND_URL.length === 0) env.FRONTEND_URL = [DEV_DEFAULT_ORIGINS[1]]
  }
  return env
}

export const loadEnv = (): Env => {
  cached = parseEnv(process.env)
  return cached
}

export const getEnv = (): Env => cached ?? loadEnv()

/** Test helper: forget the cached configuration. */
export const resetEnvCache = () => {
  cached = null
}

export const isProduction = () => getEnv().NODE_ENV === 'production'

export const getAllowedOrigins = (): string[] => {
  const env = getEnv()
  return Array.from(new Set([...env.ADMIN_URL, ...env.FRONTEND_URL]))
}

/** Converts a duration such as "15m" or "30d" into milliseconds. */
export const durationToMs = (value: string): number => {
  const match = DURATION_REGEX.exec(value)
  if (!match) throw new Error(`Invalid duration: ${value}`)
  const amount = Number(match[1])
  const unit = match[2] as 's' | 'm' | 'h' | 'd'
  const factor = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[unit]
  return amount * factor
}
