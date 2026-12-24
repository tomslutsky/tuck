import { z } from 'zod'
import { RAW_INGESTION_PROVIDERS } from './rawIngestion.ts'

export const SYNC_KINDS = ['backfill', 'incremental', 'manual_import'] as const
export type SyncKind = (typeof SYNC_KINDS)[number]

export const syncPlanProviderStatusSchema = z.object({
  provider: z.enum(RAW_INGESTION_PROVIDERS),
  lastSuccessfulSyncAt: z.number().nullable(),
  earliestCoveredDate: z.iso.date().nullable(),
  latestCoveredDate: z.iso.date().nullable(),
  batchCount: z.number().int().min(0),
  recommendedSync: z.object({
    kind: z.enum(['backfill', 'incremental']),
    startDate: z.iso.date(),
    futureMonthsToScrape: z.number().int().min(0).max(24),
    overlapDays: z.number().int().min(0),
  }),
})

export type SyncPlanProviderStatus = z.infer<
  typeof syncPlanProviderStatusSchema
>

export const syncPlanResponseSchema = z.object({
  generatedAt: z.number(),
  providers: z.array(syncPlanProviderStatusSchema),
})

export type SyncPlanResponse = z.infer<typeof syncPlanResponseSchema>

export const reconciliationStatsSchema = z.object({
  inserted: z.number().int().min(0),
  updated: z.number().int().min(0),
  unchanged: z.number().int().min(0),
  accountsUpdated: z.number().int().min(0),
})

export type ReconciliationStats = z.infer<typeof reconciliationStatsSchema>

export const DEFAULT_BACKFILL_MONTHS = 12
export const DEFAULT_BANK_OVERLAP_DAYS = 14
export const DEFAULT_CARD_OVERLAP_DAYS = 30
export const DEFAULT_FUTURE_MONTHS = 6

export const CARD_PROVIDERS = new Set<string>([
  'amex',
  'isracard',
  'visaCal',
  'max',
  'behatsdaa',
  'beyahadBishvilha',
])
