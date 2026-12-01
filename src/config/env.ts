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

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0'])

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

    // Number of reverse-proxy hops in front of the API whose X-Forwarded-For entries
    // are trusted for the client IP (rate limiting). "false" (default) ignores the header,
    // which is the only safe value when the API is reachable directly. On Render the
    // default is 1. "true" is accepted for backwards compatibility and means 1 hop;
    // trusting every hop would let clients spoof their IP.
    TRUST_PROXY: z
      .string()
      .regex(/^(true|false|\d{1,2})$/, 'must be false, true or a number of proxy hops')
      .default('false')
      .transform((v): number | false => (v === 'false' || v === '0' ? false : v === 'true' ? 1 : Number(v))),

    // Shared store for rate-limit counters. "redis" (requires REDIS_URL) works across
    // several API instances; "memory" counts per process and is only correct for a single
    // instance. Defaults: redis when REDIS_URL is set, otherwise memory outside production.
    // Production has no silent default: set REDIS_URL, or RATE_LIMIT_STORE=memory explicitly.
    REDIS_URL: z
      .string()
      .regex(/^rediss?:\/\//, 'must start with redis:// or rediss://')
      .optional(),
    RATE_LIMIT_STORE: z.enum(['redis', 'memory']).optional(),

    // Signed Cloudinary uploads. The API secret never leaves the server.
    CLOUDINARY_CLOUD_NAME: z
      .string()
      .regex(/^[a-z0-9_-]+$/i, 'must be the Cloudinary cloud name')
      .optional(),
    CLOUDINARY_API_KEY: z.string().regex(/^\d+$/, 'must be the numeric Cloudinary API key').optional(),
    CLOUDINARY_API_SECRET: z.string().min(10, 'looks too short').optional(),
    // Folder (public_id prefix) that every signed upload is confined to.
    CLOUDINARY_UPLOAD_FOLDER: z
      .string()
      .regex(/^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/, 'must be a path like roomboy/properties')
      .default('roomboy/properties'),
    // Only overridable outside production (local test doubles).
    CLOUDINARY_API_URL: z.url({ protocol: /^https?$/ }).default('https://api.cloudinary.com'),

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
      for (const key of ['ADMIN_URL', 'FRONTEND_URL'] as const) {
        if (env[key].length === 0) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'is required in production' })
        }
        for (const origin of env[key]) {
          const { protocol, hostname } = new URL(origin)
          if (protocol !== 'https:' || LOCAL_HOSTS.has(hostname)) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: `must only contain public https:// origins in production (got ${origin})`,
            })
          }
        }
      }
    }
    if (env.RATE_LIMIT_STORE === 'redis' && !env.REDIS_URL) {
      ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'is required when RATE_LIMIT_STORE=redis' })
    }
    if (env.NODE_ENV === 'production' && !env.REDIS_URL && env.RATE_LIMIT_STORE !== 'memory') {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message:
          'is required in production for shared rate limiting (or set RATE_LIMIT_STORE=memory to accept per-instance limits on a single instance)',
      })
    }

    const cloudinaryKeys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const
    const setCount = cloudinaryKeys.filter((key) => env[key]).length
    if (setCount > 0 && setCount < cloudinaryKeys.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['CLOUDINARY_API_SECRET'],
        message: 'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET must be set together',
      })
    }
    if (env.NODE_ENV === 'production') {
      if (setCount === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDINARY_CLOUD_NAME'],
          message: 'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required in production',
        })
      }
      if (env.CLOUDINARY_API_URL !== 'https://api.cloudinary.com') {
        ctx.addIssue({ code: 'custom', path: ['CLOUDINARY_API_URL'], message: 'cannot be overridden in production' })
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
  // Render sets RENDER=true on every service. Treat it as production unless NODE_ENV says
  // otherwise, so a missing NODE_ENV cannot silently ship insecure cookies; production
  // then requires explicit ADMIN_URL/FRONTEND_URL instead of falling back to localhost.
  const onRender = source.RENDER === 'true'
  const input = {
    ...source,
    MONGODB_URI: source.MONGODB_URI || source.MONGO_URI,
    NODE_ENV: source.NODE_ENV || (onRender ? 'production' : undefined),
    // Render terminates TLS in exactly one proxy in front of the service.
    TRUST_PROXY: source.TRUST_PROXY || (onRender ? '1' : undefined),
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

/** Which store rate-limit counters use (validation guarantees REDIS_URL when "redis"). */
export const rateLimitStoreKind = (env: Env = getEnv()): 'redis' | 'memory' =>
  env.RATE_LIMIT_STORE ?? (env.REDIS_URL ? 'redis' : 'memory')

export interface CloudinaryConfig {
  cloudName: string
  apiKey: string
  apiSecret: string
  folder: string
  apiUrl: string
}

/** Null when Cloudinary is not configured (only possible outside production). */
export const getCloudinaryConfig = (env: Env = getEnv()): CloudinaryConfig | null => {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return null
  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
    folder: env.CLOUDINARY_UPLOAD_FOLDER,
    apiUrl: env.CLOUDINARY_API_URL.replace(/\/+$/, ''),
  }
}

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
