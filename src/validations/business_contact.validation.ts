import { z } from 'zod'
import { httpUrlSchema } from '@/validations/common.validation.js'

export const SOCIAL_PLATFORMS = ['facebook', 'instagram', 'twitter', 'linkedin', 'whatsapp'] as const

const PhoneNumberSchema = z.object({
  label: z.string().trim().min(1).max(50),
  number: z
    .string()
    .trim()
    .min(10)
    .max(20)
    .regex(/^\+?[0-9\s()-]+$/, 'Phone number may only contain digits, spaces, +, - and parentheses'),
  isPrimary: z.boolean().default(false),
})

const SocialLinkSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS),
  url: httpUrlSchema,
})

const phoneNumbersSchema = z
  .array(PhoneNumberSchema)
  .min(1)
  .max(10)
  .refine((phones) => phones.filter((p) => p.isPrimary).length <= 1, 'Only one phone number can be primary')

export const CreateBusinessContactSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).optional(),
  phoneNumbers: phoneNumbersSchema,
  email: z.email().max(254).optional().or(z.literal('')),
  socialLinks: z.array(SocialLinkSchema).max(10).optional(),
  website: httpUrlSchema.optional().or(z.literal('')),
  isActive: z.boolean().optional(),
})

export const UpdateBusinessContactSchema = CreateBusinessContactSchema.partial()

export const BusinessContactQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(100).optional(),
})

export type CreateBusinessContactDTO = z.infer<typeof CreateBusinessContactSchema>
export type UpdateBusinessContactDTO = z.infer<typeof UpdateBusinessContactSchema>
export type BusinessContactQueryDTO = z.infer<typeof BusinessContactQuerySchema>
