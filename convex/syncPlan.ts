import { v } from 'convex/values'
import { z } from 'zod'
import { RAW_INGESTION_PROVIDERS } from '../packages/shared/src/rawIngestion'
import {
  CARD_PROVIDERS,
  DEFAULT_BACKFILL_MONTHS,
  DEFAULT_BANK_OVERLAP_DAYS,
  DEFAULT_CARD_OVERLAP_DAYS,
  DEFAULT_FUTURE_MONTHS,
  syncPlanResponseSchema,
} from '../packages/shared/src/syncPlan'
import { internal } from './_generated/api'
import { env, httpAction, internalQuery } from './_generated/server'
import {
  extractBearerToken,
  providerValidator,
  timingSafeTokenEqual,
} from './rawIngestionSchema'

const providerQuerySchema = z.enum(RAW_INGESTION_PROVIDERS)
type RawIngestionProvider = z.infer<typeof providerQuerySchema>

const syncPlanProviderStatusValidator = v.object({
  provider: providerValidator,
  lastSuccessfulSyncAt: v.union(v.number(), v.null()),
  earliestCoveredDate: v.union(v.string(), v.null()),
  latestCoveredDate: v.union(v.string(), v.null()),
  batchCount: v.number(),
  recommendedSync: v.object({
    kind: v.union(v.literal('backfill'), v.literal('incremental')),
    startDate: v.string(),
    futureMonthsToScrape: v.number(),
    overlapDays: v.number(),
  }),
})

const syncPlanResponseValidator = v.object({
  generatedAt: v.number(),
  providers: v.array(syncPlanProviderStatusValidator),
})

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

function minDate(a: string | null, b: string | undefined): string | null {
  if (b === undefined) return a
  if (a === null) return b
  return a <= b ? a : b
}

function maxDate(a: string | null, b: string | undefined): string | null {
  if (b === undefined) return a
  if (a === null) return b
  return a >= b ? a : b
}

export const computeSyncPlan = internalQuery({
  args: {
    householdId: v.optional(v.id('households')),
    providers: v.array(providerValidator),
    now: v.number(),
  },
  returns: syncPlanResponseValidator,
  handler: async (ctx, args) => {
    const providerPlans = []

    for (const provider of args.providers) {
      const batches = await ctx.db
        .query('rawIngestionBatches')
        .withIndex('by_householdId_provider_receivedAt', (q) =>
          q
            .eq('householdId', args.householdId)
            .eq('source.provider', provider),
        )
        .order('desc')
        .collect()

      const batchCount = batches.length
      const lastSuccessfulSyncAt =
        batchCount > 0 ? batches[0].receivedAt : null

      const accounts = await ctx.db
        .query('normalizedAccounts')
        .withIndex('by_householdId_provider_accountNumber', (q) =>
          q.eq('householdId', args.householdId).eq('provider', provider),
        )
        .collect()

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
            batch.coverage.startDate.slice(0, 10),
          )
          latestCoveredDate = maxDate(
            latestCoveredDate,
            batch.coverage.scrapedAt.slice(0, 10),
          )
        }
      }

      const recommendedSync =
        batchCount === 0 || lastSuccessfulSyncAt === null
          ? {
              kind: 'backfill' as const,
              startDate: subtractMonthsUtc(args.now, DEFAULT_BACKFILL_MONTHS),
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
      generatedAt: args.now,
      providers: providerPlans,
    }
  },
})

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

export const getSyncPlan = httpAction(async (ctx, request) => {
  const providedToken = extractBearerToken(request)
  const configuredToken = env.FAMFIN_INGEST_TOKEN?.trim()

  let householdId = undefined
  if (providedToken?.startsWith('ffk_')) {
    const keyMatch = await ctx.runMutation(
      internal.companionKeys.verifyCompanionApiKey,
      { token: providedToken },
    )
    if (!keyMatch) {
      return jsonResponse({ error: 'Unauthorized' }, 401, {
        'www-authenticate': 'Bearer',
      })
    }
    householdId = keyMatch.householdId
  } else {
    if (!configuredToken) {
      return jsonResponse(
        { error: 'Sync plan is not configured on this deployment' },
        503,
      )
    }
    if (
      !providedToken ||
      !(await timingSafeTokenEqual(providedToken, configuredToken))
    ) {
      return jsonResponse({ error: 'Unauthorized' }, 401, {
        'www-authenticate': 'Bearer',
      })
    }
  }

  const url = new URL(request.url)
  const providerParam = url.searchParams.get('provider')

  let targetProviders: Array<RawIngestionProvider>
  if (providerParam !== null) {
    const parsedProvider = providerQuerySchema.safeParse(providerParam)
    if (!parsedProvider.success) {
      return jsonResponse({ error: 'Invalid provider' }, 400)
    }
    targetProviders = [parsedProvider.data]
  } else {
    targetProviders = [...RAW_INGESTION_PROVIDERS]
  }

  const plan = await ctx.runQuery(internal.syncPlan.computeSyncPlan, {
    householdId,
    providers: targetProviders,
    now: Date.now(),
  })

  return jsonResponse(syncPlanResponseSchema.parse(plan), 200)
})
