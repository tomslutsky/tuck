import { z } from 'zod'

export const mobileUrl = z
  .string()
  .trim()
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value)
      return (
        url.protocol === 'https:' &&
        url.pathname === '/' &&
        /^[a-z0-9.-]+$/.test(url.hostname) &&
        !url.username &&
        !url.password &&
        !/[?#]/.test(value)
      )
    } catch {
      return false
    }
  }, 'יש להזין כתובת HTTPS של השרת בלבד, ללא נתיב או פרטי התחברות.')
export const mobileToken = z
  .string()
  .trim()
  .regex(/^[!-~]{1,2048}$/, 'יש להזין אסימון ניהול תקין.')
export const deviceLabel = z
  .string()
  .trim()
  .min(1, 'יש להזין שם למכשיר.')
  .max(60, 'עד 60 תווים.')
const id = z.string().min(1).max(128)
export const mobileCommand = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status') }),
  z.object({
    type: z.literal('configure'),
    baseUrl: mobileUrl,
    token: mobileToken,
  }),
  z.object({ type: z.literal('toggle'), enabled: z.boolean() }),
  z.object({ type: z.literal('invite'), label: deviceLabel }),
  z.object({ type: z.literal('approve'), id }),
  z.object({ type: z.literal('revoke'), id }),
  z.object({ type: z.literal('publish') }),
])
export type MobileCommand = z.infer<typeof mobileCommand>
export interface MobileStatus {
  baseUrl: string
  enabled: boolean
  devices: Array<{
    id: string
    label: string
    pairedAt: number
    lastUpload?: number
    pending: 'revoke' | 'toggle' | 'upload' | null
  }>
  invitation?: {
    id: string
    label: string
    qr: string
    expiresAt: number
    verified: boolean
    invalid: boolean
  }
  error?: string
}
