import { v } from 'convex/values'
import { RAW_INGESTION_PROVIDERS } from '../packages/shared/src/rawIngestion'
import type { RawIngestionPayload } from '../packages/shared/src/rawIngestion'

export const providerValidator = v.union(
  ...RAW_INGESTION_PROVIDERS.map((provider) => v.literal(provider)),
)

export const cardTypeValidator = v.union(
  v.literal('bankIssued'),
  v.literal('companyIssued'),
)

export const transactionTypeValidator = v.union(
  v.literal('normal'),
  v.literal('installments'),
)

export const transactionStatusValidator = v.union(
  v.literal('completed'),
  v.literal('pending'),
)

export const installmentsValidator = v.object({
  number: v.number(),
  total: v.number(),
})

export const futureDebitValidator = v.object({
  amount: v.number(),
  amountCurrency: v.string(),
  chargeDate: v.optional(v.string()),
  bankAccountNumber: v.optional(v.string()),
})

export const sourceMetadataValidator = v.object({
  collector: v.literal('israeli-bank-scrapers'),
  collectorVersion: v.string(),
  provider: providerValidator,
  mode: v.union(v.literal('live'), v.literal('fixture')),
})

export const coverageMetadataValidator = v.object({
  startDate: v.string(),
  scrapedAt: v.string(),
  futureMonthsToScrape: v.optional(v.number()),
  combineInstallments: v.boolean(),
})

export const rawTransactionInputValidator = v.object({
  type: transactionTypeValidator,
  identifier: v.optional(v.union(v.string(), v.number())),
  date: v.string(),
  processedDate: v.string(),
  originalAmount: v.number(),
  originalCurrency: v.string(),
  chargedAmount: v.number(),
  chargedCurrency: v.optional(v.string()),
  description: v.string(),
  memo: v.optional(v.string()),
  status: transactionStatusValidator,
  installments: v.optional(installmentsValidator),
  category: v.optional(v.string()),
})

export const rawAccountFields = {
  accountNumber: v.string(),
  balance: v.optional(v.number()),
  balanceDate: v.optional(v.string()),
  cardFrame: v.optional(v.number()),
  cardType: v.optional(cardTypeValidator),
  currency: v.optional(v.string()),
  savingsAccount: v.optional(v.boolean()),
}

export const rawAccountInputValidator = v.object({
  ...rawAccountFields,
  txns: v.array(rawTransactionInputValidator),
})

export const reconciliationStatusValidator = v.union(
  v.literal('pending'),
  v.literal('done'),
  v.literal('failed'),
)

export const reconciliationStatsValidator = v.object({
  inserted: v.number(),
  updated: v.number(),
  unchanged: v.number(),
  accountsUpdated: v.number(),
})

export const householdAnnotationValidator = v.object({
  category: v.optional(v.string()),
  notes: v.optional(v.string()),
  excluded: v.optional(v.boolean()),
})

export const autoCategorySourceValidator = v.union(
  v.literal('rule'),
  v.literal('heuristic'),
  v.literal('provider'),
)

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue)
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      const entry = record[key]
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry)
      }
    }
    return sorted
  }
  return value
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value))
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export async function computePayloadHash(
  payload: RawIngestionPayload,
): Promise<string> {
  return sha256Hex(
    canonicalJson({
      source: payload.source,
      // A retry can re-collect the same records later. Keep the first timestamp.
      coverage: { ...payload.coverage, scrapedAt: undefined },
      accounts: payload.accounts,
      futureDebits: payload.futureDebits,
    }),
  )
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization')
  if (!header) {
    return null
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match ? match[1] : null
}

export async function timingSafeTokenEqual(
  provided: string,
  expected: string,
): Promise<boolean> {
  const encoder = new TextEncoder()
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  const a = new Uint8Array(providedHash)
  const b = new Uint8Array(expectedHash)
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}
