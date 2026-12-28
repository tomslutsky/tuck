import { z } from 'zod'
import { providerSlugSchema } from './provider.ts'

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

export const RAW_INGESTION_ACCOUNT_KINDS = ['bank', 'card'] as const
export type RawIngestionAccountKind =
  (typeof RAW_INGESTION_ACCOUNT_KINDS)[number]

export const RAW_INGESTION_DEDUP_STRATEGIES = ['reference', 'movement'] as const
export type RawIngestionDedupStrategy =
  (typeof RAW_INGESTION_DEDUP_STRATEGIES)[number]

export const rawIngestionProviderSchema = z.union([
  z.enum(RAW_INGESTION_PROVIDERS),
  providerSlugSchema,
])

export function resolveDedupStrategy(
  provider: string,
  explicit?: RawIngestionDedupStrategy,
) {
  if (explicit) return explicit
  return provider === 'hapoalim' ? 'movement' : 'reference'
}

export const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024
export const MAX_ACCOUNTS_PER_BATCH = 100
export const MAX_TRANSACTIONS_PER_BATCH = 5_000
export const MAX_FUTURE_DEBITS_PER_BATCH = 500

const isoDateStringSchema = z.union([
  z.iso.date(),
  z.iso.datetime({ offset: true, local: true }),
])

// Israeli provider exports use currency symbols alongside ISO codes.
export function normalizeProviderCurrency(raw: string | null | undefined) {
  const code = (raw ?? '').trim().toUpperCase()
  if (!code || code === '₪' || code === 'NIS') return 'ILS'
  if (code === '$') return 'USD'
  if (code === '€') return 'EUR'
  return code
}

const currencyCodeSchema = z.string().trim().min(1).max(16)

function buildRawIngestionSchemas(unknownKeys: 'strip' | 'reject') {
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
    accountKind: z.enum(RAW_INGESTION_ACCOUNT_KINDS).optional(),
    dedupStrategy: z.enum(RAW_INGESTION_DEDUP_STRATEGIES).optional(),
    txns: z.array(rawTransactionSchema).max(MAX_TRANSACTIONS_PER_BATCH),
  })

  const rawSourceSchema = object({
    collector: z.string().min(1),
    collectorVersion: z.string().min(1).max(64),
    provider: rawIngestionProviderSchema,
    mode: z.enum(['live', 'fixture']),
    accountKind: z.enum(RAW_INGESTION_ACCOUNT_KINDS).optional(),
    dedupStrategy: z.enum(RAW_INGESTION_DEDUP_STRATEGIES).optional(),
    overlapDays: z.number().int().min(0).optional(),
    futureMonths: z.number().int().min(0).max(24).optional(),
  })

  const futureDebitSchema = object({
    amount: z.number(),
    amountCurrency: currencyCodeSchema,
    chargeDate: isoDateStringSchema.optional(),
    bankAccountNumber: z.string().trim().min(1).max(128).optional(),
  })

  const payloadSchema = object({
    batchId: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'batchId contains invalid characters'),
    source: rawSourceSchema,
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

  return {
    rawSourceSchema,
    rawAccountSchema,
    payloadSchema,
  }
}

// Project the scraper response onto the allowed financial fields locally.
// Use the same shape at the HTTP boundary, rejecting any unexpected fields.
export function ingestionSchema(unknownKeys: 'strip' | 'reject') {
  return buildRawIngestionSchemas(unknownKeys).payloadSchema
}

const strictSchemas = buildRawIngestionSchemas('reject')
export const rawIngestionSourceSchema = strictSchemas.rawSourceSchema
export const rawIngestionAccountSchema = strictSchemas.rawAccountSchema
export const rawIngestionPayloadSchema = strictSchemas.payloadSchema

export type BuiltinRawIngestionProvider =
  (typeof RAW_INGESTION_PROVIDERS)[number]
export type RawIngestionProvider = z.infer<typeof rawIngestionProviderSchema>
export type RawIngestionSource = z.infer<typeof rawIngestionSourceSchema>
export type RawIngestionAccount = z.infer<typeof rawIngestionAccountSchema>
export type RawIngestionPayload = z.infer<typeof rawIngestionPayloadSchema>
