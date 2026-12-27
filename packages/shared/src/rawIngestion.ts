import { z } from 'zod'

export const RAW_INGESTION_PROVIDERS = [
  'hapoalim',
  'beinleumi',
  'union',
  'amex',
  'isracard',
  'visaCal',
  'max',
  'otsarHahayal',
  'discount',
  'mercantile',
  'mizrahi',
  'leumi',
  'massad',
  'yahav',
  'behatsdaa',
  'beyahadBishvilha',
  'oneZero',
  'pagi',
] as const

export const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024
export const MAX_ACCOUNTS_PER_BATCH = 100
export const MAX_TRANSACTIONS_PER_BATCH = 5_000
export const MAX_FUTURE_DEBITS_PER_BATCH = 500

const isoDateStringSchema = z.union([
  z.iso.date(),
  z.iso.datetime({ offset: true, local: true }),
])
const currencyCodeSchema = z.string().trim().min(1).max(16)

// Project the scraper response onto the allowed financial fields locally.
// Use the same shape at the HTTP boundary, rejecting any unexpected fields.
export function ingestionSchema(unknownKeys: 'strip' | 'reject') {
  const object = unknownKeys === 'strip' ? z.object : z.strictObject
  const installmentsSchema = object({
    number: z.number().int().min(1).max(1_000),
    total: z.number().int().min(1).max(1_000),
  }).refine((val) => val.number <= val.total, {
    message: 'installments.number must be <= installments.total',
  })

  const rawTransactionSchema = object({
    type: z.enum(['normal', 'installments']),
    identifier: z.union([z.string().max(256), z.number()]).optional(),
    date: isoDateStringSchema,
    processedDate: isoDateStringSchema,
    originalAmount: z.number(),
    originalCurrency: currencyCodeSchema,
    chargedAmount: z.number(),
    chargedCurrency: currencyCodeSchema.optional(),
    description: z.string().max(1_024),
    memo: z.string().max(2_048).optional(),
    status: z.enum(['completed', 'pending']),
    installments: installmentsSchema.optional(),
    category: z.string().max(256).optional(),
  })

  const rawAccountSchema = object({
    accountNumber: z.string().trim().min(1).max(128),
    balance: z.number().optional(),
    balanceDate: isoDateStringSchema.optional(),
    cardFrame: z.number().optional(),
    cardType: z.enum(['bankIssued', 'companyIssued']).optional(),
    currency: currencyCodeSchema.optional(),
    savingsAccount: z.boolean().optional(),
    txns: z.array(rawTransactionSchema).max(MAX_TRANSACTIONS_PER_BATCH),
  })

  const futureDebitSchema = object({
    amount: z.number(),
    amountCurrency: currencyCodeSchema,
    chargeDate: isoDateStringSchema.optional(),
    bankAccountNumber: z.string().trim().min(1).max(128).optional(),
  })

  return object({
    batchId: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'batchId contains invalid characters'),
    source: object({
      collector: z.literal('israeli-bank-scrapers'),
      collectorVersion: z.string().min(1).max(64),
      provider: z.enum(RAW_INGESTION_PROVIDERS),
      mode: z.enum(['live', 'fixture']),
    }),
    coverage: object({
      startDate: z.iso.date(),
      scrapedAt: z.iso.datetime({ offset: true }),
      futureMonthsToScrape: z.number().int().min(0).max(24).optional(),
      combineInstallments: z.boolean(),
    }),
    accounts: z.array(rawAccountSchema).max(MAX_ACCOUNTS_PER_BATCH),
    futureDebits: z
      .array(futureDebitSchema)
      .max(MAX_FUTURE_DEBITS_PER_BATCH)
      .optional(),
  }).superRefine((payload, ctx) => {
    const totalTransactions = payload.accounts.reduce(
      (sum, account) => sum + account.txns.length,
      0,
    )
    if (totalTransactions > MAX_TRANSACTIONS_PER_BATCH) {
      ctx.addIssue({
        code: 'custom',
        path: ['accounts'],
        message: `Total transactions (${totalTransactions}) exceeds maximum (${MAX_TRANSACTIONS_PER_BATCH})`,
      })
    }
  })
}
export const rawIngestionPayloadSchema = ingestionSchema('reject')
export type RawIngestionProvider = (typeof RAW_INGESTION_PROVIDERS)[number]
export type RawIngestionPayload = z.infer<typeof rawIngestionPayloadSchema>
