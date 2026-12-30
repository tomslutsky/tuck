import {
  CARD_PROVIDERS,
  DEFAULT_BACKFILL_MONTHS,
  DEFAULT_BANK_OVERLAP_DAYS,
  DEFAULT_CARD_OVERLAP_DAYS,
  DEFAULT_FUTURE_MONTHS,
  RAW_INGESTION_PROVIDERS,
} from '@famfin/shared'
import { and, asc, desc, eq, ne } from 'drizzle-orm'
import {
  normalizedAccounts,
  providerConnections,
  rawIngestionBatches,
} from './schema.ts'
import { defineQuery } from './server.ts'
import type { RawIngestionProvider } from '@famfin/shared'

function subtractMonthsUtc(nowMs: number, months: number) {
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

function subtractDaysUtc(ms: number, days: number) {
  return new Date(ms - days * 86_400_000).toISOString().slice(0, 10)
}

function minDate(a: string | null, b: string | null | undefined) {
  if (!b) return a
  if (a === null) return b
  return a <= b ? a : b
}

function maxDate(a: string | null, b: string | null | undefined) {
  if (!b) return a
  if (a === null) return b
  return a >= b ? a : b
}

export interface ComputeSyncPlanInput {
  providers?: ReadonlyArray<RawIngestionProvider>
  connectionId?: string
  now?: number
}

function buildRecommendedSync(
  provider: string,
  batchCount: number,
  lastSuccessfulSyncAt: number | null,
  now: number,
) {
  if (batchCount === 0 || lastSuccessfulSyncAt === null) {
    return {
      kind: 'backfill' as const,
      startDate: subtractMonthsUtc(now, DEFAULT_BACKFILL_MONTHS),
      futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
      overlapDays: 0,
    }
  }
  const overlapDays = CARD_PROVIDERS.has(provider)
    ? DEFAULT_CARD_OVERLAP_DAYS
    : DEFAULT_BANK_OVERLAP_DAYS
  return {
    kind: 'incremental' as const,
    startDate: subtractDaysUtc(lastSuccessfulSyncAt, overlapDays),
    futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
    overlapDays,
  }
}

export const computeSyncPlan = defineQuery(
  (ctx, input?: ComputeSyncPlanInput) => {
    const providers = input?.providers ?? RAW_INGESTION_PROVIDERS
    const now = input?.now ?? Date.now()
    const providerPlans = []

    for (const provider of providers) {
      const batches = ctx.db
        .select()
        .from(rawIngestionBatches)
        .where(
          and(
            eq(rawIngestionBatches.householdId, ctx.householdId),
            eq(rawIngestionBatches.provider, provider),
          ),
        )
        .orderBy(desc(rawIngestionBatches.receivedAt))
        .all()

      const batchCount = batches.length
      const lastSuccessfulSyncAt =
        batchCount > 0 ? batches[0].receivedAt : null

      const accounts = ctx.db
        .select()
        .from(normalizedAccounts)
        .where(
          and(
            eq(normalizedAccounts.householdId, ctx.householdId),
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

      const recommendedSync = buildRecommendedSync(
        provider,
        batchCount,
        lastSuccessfulSyncAt,
        now,
      )

      providerPlans.push({
        provider,
        lastSuccessfulSyncAt,
        earliestCoveredDate,
        latestCoveredDate,
        batchCount,
        recommendedSync,
      })
    }

    // Per-connection sync plans strictly scoped to connection_id = ?
    // Never fall back to connection_id IS NULL so newly added spouse logins
    // always receive a full 12-month backfill.
    const providerSet = new Set<string>(providers)
    const connConditions = [
      eq(providerConnections.householdId, ctx.householdId),
      ne(providerConnections.provider, 'ibkr'),
    ]
    if (input?.connectionId) {
      connConditions.push(eq(providerConnections.id, input.connectionId))
    }

    const connRows = ctx.db
      .select()
      .from(providerConnections)
      .where(and(...connConditions))
      .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
      .all()
      .filter((row) =>
        input?.connectionId ? true : providerSet.has(row.provider),
      )

    const connectionPlans = connRows.map((conn) => {
      const batches = ctx.db
        .select()
        .from(rawIngestionBatches)
        .where(
          and(
            eq(rawIngestionBatches.householdId, ctx.householdId),
            eq(rawIngestionBatches.connectionId, conn.id),
          ),
        )
        .orderBy(desc(rawIngestionBatches.receivedAt))
        .all()

      const batchCount = batches.length
      const lastSuccessfulSyncAt =
        batchCount > 0 ? batches[0].receivedAt : null

      let earliestCoveredDate: string | null = null
      let latestCoveredDate: string | null = null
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

      const recommendedSync = buildRecommendedSync(
        conn.provider,
        batchCount,
        lastSuccessfulSyncAt,
        now,
      )

      return {
        connectionId: conn.id,
        provider: conn.provider as RawIngestionProvider,
        label: conn.label,
        enabled: conn.enabled,
        lastSuccessfulSyncAt,
        earliestCoveredDate,
        latestCoveredDate,
        batchCount,
        recommendedSync,
      }
    })

    return {
      generatedAt: now,
      providers: providerPlans,
      connections: connectionPlans,
    }
  },
)
