import { z } from 'zod'

export const providerSlugSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9_-]{0,47}$/,
    'Provider slug must start with a lowercase letter or digit and contain only lowercase letters, digits, underscores, or hyphens (max 48 chars)',
  )

export type ProviderSlug = z.infer<typeof providerSlugSchema>
