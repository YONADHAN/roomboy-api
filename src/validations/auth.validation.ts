import { z } from 'zod'

export const SignInSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // bcrypt only uses the first 72 bytes; cap length to avoid hashing huge inputs.
  password: z.string().min(1, 'Password is required').max(128),
})

export type SignInDTO = z.infer<typeof SignInSchema>

export const PASSWORD_MIN_LENGTH = 8

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `New password must be at least ${PASSWORD_MIN_LENGTH} characters`)
      .max(72, 'New password must be at most 72 characters'),
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password cannot be the same as the current password',
    path: ['newPassword'],
  })

export type ChangePasswordDTO = z.infer<typeof ChangePasswordSchema>
