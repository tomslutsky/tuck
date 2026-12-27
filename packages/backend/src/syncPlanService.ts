import {
  CARD_PROVIDERS,
  DEFAULT_BACKFILL_MONTHS,
  DEFAULT_BANK_OVERLAP_DAYS,
  DEFAULT_CARD_OVERLAP_DAYS,
  DEFAULT_FUTURE_MONTHS,
  RAW_INGESTION_PROVIDERS,
} from '@famfin/shared'
import { and, desc, eq } from 'drizzle-orm'
import { normalizedAccounts, rawIngestionBatches } from './schema.ts'
import type { RawIngestionProvider, SyncPlanResponse } from '@famfin/shared'
import type { BackendDatabase } from './db.ts'
import type { HouseholdService } from './householdService.ts'

function subtractMonthsUtc(nowMs: number, months: number): string {
  const date = new Date(nowMs)
  const targetYear = date.getUTCFullYear()
  const targetMonth = date.getUTCMonth() - months
  const targetDay = date.getUTCDate()
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate()
  const clamped = new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      Math.min(targetDay, lastDayOfTargetMonth),
    ),
  )
  return clamped.toISOString().slice(0, 10)
}

function subtractDaysUtc(ms: number, days: number): string {
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10)
}

function minDate(a: string | null, b: string | null | undefined): string | null {
  if (!b) return a
  if (a === null) return b
  return a <= b ? a : b
}

function maxDate(a: string | null, b: string | null | undefined): string | null {
  if (!b) return a
  if (a === null) return b
  return a >= b ? a : b
}

export function createSyncPlanService(
  backendDb: BackendDatabase,
  householdService: HouseholdService,
) {
  function computeSyncPlan(
    providers: ReadonlyArray<RawIngestionProvider> = RAW_INGESTION_PROVIDERS,
    now = Date.now(),
  ): SyncPlanResponse {
    const householdId = householdService.getHouseholdId()
    const providerPlans = []

    for (const provider of providers) {
      const batches = backendDb.db
        .select()
        .from(rawIngestionBatches)
        .where(
          and(
            eq(rawIngestionBatches.householdId, householdId),
            eq(rawIngestionBatches.provider, provider),
          ),
        )
        .orderBy(desc(rawIngestionBatches.receivedAt))
        .all()

      const batchCount = batches.length
      const lastSuccessfulSyncAt =
        batchCount > 0 ? batches[0].receivedAt : null

      const accounts = backendDb.db
        .select()
        .from(normalizedAccounts)
        .where(
          and(
            eq(normalizedAccounts.householdId, householdId),
            eq(normalizedAccounts.provider, provider),
          ),
        )
        .all()

      let earliestCoveredDate: string | null = null
      let latestCoveredDate: string | null = null

      for (const account of accounts) {
        earliestCoveredDate = minDate(
          earliestCoveredDate,
          account.earliestCoveredDate?.slice(0, 10),
        )
        latestCoveredDate = maxDate(
          latestCoveredDate,
          account.latestCoveredDate?.slice(0, 10),
        )
      }

      if (earliestCoveredDate === null || latestCoveredDate === null) {
        for (const batch of batches) {
          earliestCoveredDate = minDate(
            earliestCoveredDate,
            batch.coverageStartDate.slice(0, 10),
          )
          latestCoveredDate = maxDate(
            latestCoveredDate,
            batch.coverageScrapedAt.slice(0, 10),
          )
        }
      }

      const recommendedSync =
        batchCount === 0 || lastSuccessfulSyncAt === null
          ? {
              kind: 'backfill' as const,
              startDate: subtractMonthsUtc(now, DEFAULT_BACKFILL_MONTHS),
              futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
              overlapDays: 0,
            }
          : (() => {
              const overlapDays = CARD_PROVIDERS.has(provider)
                ? DEFAULT_CARD_OVERLAP_DAYS
                : DEFAULT_BANK_OVERLAP_DAYS
              return {
                kind: 'incremental' as const,
                startDate: subtractDaysUtc(lastSuccessfulSyncAt, overlapDays),
                futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
                overlapDays,
              }
            })()

      providerPlans.push({
        provider,
        lastSuccessfulSyncAt,
        earliestCoveredDate,
        latestCoveredDate,
        batchCount,
        recommendedSync,
      })
    }

    return {
      generatedAt: now,
      providers: providerPlans,
    }
  }

  return {
    computeSyncPlan,
  }
}

export type SyncPlanService = ReturnType<typeof createSyncPlanService>
