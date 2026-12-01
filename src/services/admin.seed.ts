import bcrypt from 'bcrypt'
import { getEnv } from '@/config/env.js'
import { UserRepository } from '@/repositories/user.repository.js'
import { BCRYPT_ROUNDS } from '@/services/feature/auth.service.js'
import { isDuplicateKeyError } from '@/utils/db-errors.js'

const userRepo = new UserRepository()

/**
 * Creates the first admin account from ADMIN_SEED_* environment variables.
 *
 * Credentials are never hard-coded. Seeding only happens when no admin exists,
 * so the variables can (and should) be removed after the first successful start.
 */
export const seedAdmin = async (): Promise<void> => {
  const env = getEnv()

  if (await userRepo.adminExists()) {
    return
  }

  if (!env.ADMIN_SEED_EMAIL || !env.ADMIN_SEED_PASSWORD) {
    console.warn(
      '⚠️  No admin user exists. Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD and restart to create one.'
    )
    return
  }

  try {
    await userRepo.createUser({
      name: env.ADMIN_SEED_NAME,
      email: env.ADMIN_SEED_EMAIL.toLowerCase(),
      password: await bcrypt.hash(env.ADMIN_SEED_PASSWORD, BCRYPT_ROUNDS),
      role: 'admin',
    })
  } catch (error) {
    // Another instance starting at the same time created the account first.
    if (isDuplicateKeyError(error, 'email')) return
    throw error
  }

  console.log(`✅ Admin user created for ${env.ADMIN_SEED_EMAIL}. You can now remove ADMIN_SEED_PASSWORD.`)
}
