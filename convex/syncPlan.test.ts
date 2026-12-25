/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { register as registerAggregate } from '@convex-dev/aggregate/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RAW_INGESTION_PROVIDERS } from '../packages/shared/src/rawIngestion'
import {
  DEFAULT_BANK_OVERLAP_DAYS,
  DEFAULT_CARD_OVERLAP_DAYS,
  DEFAULT_FUTURE_MONTHS,
  syncPlanResponseSchema,
} from '../packages/shared/src/syncPlan'
import { internal } from './_generated/api'
import schema from './schema'
import type { api } from './_generated/api'

const modules = import.meta.glob([
  './**/*.ts',
  './_generated/*.js',
  '!./**/*.test.ts',
])

const TEST_TOKEN = 'test-only-sync-plan-token-0123456789'

function makeBatchPayload(
  provider: (typeof RAW_INGESTION_PROVIDERS)[number],
  batchId: string,
  overrides?: {
    startDate?: string
    scrapedAt?: string
    accountNumber?: string
    balance?: number
    description?: string
  },
) {
  return {
    batchId,
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider,
      mode: 'fixture',
    },
    coverage: {
      startDate: overrides?.startDate ?? '2026-11-01',
      scrapedAt: overrides?.scrapedAt ?? '2026-12-20T10:00:00.000Z',
      futureMonthsToScrape: 6,
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: overrides?.accountNumber ?? '99-888-SECRET-ACCT-777',
        balance: overrides?.balance ?? 54321.98,
        balanceDate: '2026-12-20',
        currency: 'ILS',
        txns: [
          {
            type: 'normal',
            identifier: 'SECRET-ID-12345',
            date: '2026-11-15T00:00:00.000Z',
            processedDate: '2026-11-16T00:00:00.000Z',
            originalAmount: -450.5,
            originalCurrency: 'ILS',
            chargedAmount: -450.5,
            chargedCurrency: 'ILS',
            description: 'SENSITIVE MERCHANT NAME XYZ',
            memo: 'PRIVATE MEMO ABC',
            status: 'completed',
          },
        ],
      },
    ],
  }
}

describe('GET /api/v1/sync-plan', () => {
  beforeEach(() => {
    vi.stubEnv('FAMFIN_INGEST_TOKEN', TEST_TOKEN)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('exposes no public Convex API functions for syncPlan', () => {
    const exposed: 'syncPlan' extends keyof typeof api ? true : false = false
    expect(exposed).toBe(false)
  })

  it('fails closed with 503 when FAMFIN_INGEST_TOKEN is not configured', async () => {
    vi.stubEnv('FAMFIN_INGEST_TOKEN', '')
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    const response = await t.fetch('/api/v1/sync-plan', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })

    expect(response.status).toBe(503)
  })

  it('rejects missing or invalid bearer tokens with 401', async () => {
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    const missing = await t.fetch('/api/v1/sync-plan', { method: 'GET' })
    expect(missing.status).toBe(401)
    expect(missing.headers.get('www-authenticate')).toBe('Bearer')

    const wrong = await t.fetch('/api/v1/sync-plan', {
      method: 'GET',
      headers: { authorization: 'Bearer wrong-token' },
    })
    expect(wrong.status).toBe(401)
  })

  it('rejects invalid provider query parameter with 400', async () => {
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    const invalid = await t.fetch('/api/v1/sync-plan?provider=notAProvider', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })
    expect(invalid.status).toBe(400)

    const empty = await t.fetch('/api/v1/sync-plan?provider=', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })
    expect(empty.status).toBe(400)
  })

  it('returns backfill recommendations for all providers when no batches exist', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    const response = await t.fetch('/api/v1/sync-plan', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    const parsed = syncPlanResponseSchema.parse(body)

    expect(parsed.generatedAt).toBe(Date.parse('2026-12-24T12:00:00.000Z'))
    expect(parsed.providers).toHaveLength(RAW_INGESTION_PROVIDERS.length)

    for (const entry of parsed.providers) {
      expect(entry.batchCount).toBe(0)
      expect(entry.lastSuccessfulSyncAt).toBeNull()
      expect(entry.earliestCoveredDate).toBeNull()
      expect(entry.latestCoveredDate).toBeNull()
      expect(entry.recommendedSync).toEqual({
        kind: 'backfill',
        startDate: '2025-12-24',
        futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
        overlapDays: 0,
      })
    }
  })

  it('returns 14-day incremental overlap for banks and 30-day overlap for card providers, with zero financial leakage', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    // Ingest a bank provider (hapoalim) and a card provider (max)
    const bankRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(
        makeBatchPayload('hapoalim', 'batch-syncplan-bank-001', {
          startDate: '2026-10-01',
          scrapedAt: '2026-12-24T12:00:00.000Z',
        }),
      ),
    })
    expect(bankRes.status).toBe(201)

    const cardRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(
        makeBatchPayload('max', 'batch-syncplan-card-001', {
          startDate: '2026-09-15',
          scrapedAt: '2026-12-24T12:00:00.000Z',
          accountNumber: 'CARD-SECRET-4242',
          balance: -9876.54,
        }),
      ),
    })
    expect(cardRes.status).toBe(201)
    const cardBody = (await cardRes.json()) as { receivedAt: number }

    // Run scheduled reconciliation so normalizedAccounts are populated
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const normalizedAccounts = await t.run((ctx) =>
      ctx.db.query('normalizedAccounts').collect(),
    )
    expect(normalizedAccounts).toHaveLength(2)

    // Query bank provider specifically
    const bankPlanRes = await t.fetch('/api/v1/sync-plan?provider=hapoalim', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })
    expect(bankPlanRes.status).toBe(200)
    const bankRawText = await bankPlanRes.text()
    const bankPlan = syncPlanResponseSchema.parse(JSON.parse(bankRawText))

    expect(bankPlan.providers).toHaveLength(1)
    expect(bankPlan.providers[0]).toEqual({
      provider: 'hapoalim',
      lastSuccessfulSyncAt: Date.parse('2026-12-24T12:00:00.000Z'),
      earliestCoveredDate: '2026-10-01',
      latestCoveredDate: '2026-12-24',
      batchCount: 1,
      recommendedSync: {
        kind: 'incremental',
        startDate: '2026-12-10', // 14 days before 2026-12-24
        futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
        overlapDays: DEFAULT_BANK_OVERLAP_DAYS,
      },
    })

    // Query card provider specifically
    const cardPlanRes = await t.fetch('/api/v1/sync-plan?provider=max', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })
    expect(cardPlanRes.status).toBe(200)
    const cardRawText = await cardPlanRes.text()
    const cardPlan = syncPlanResponseSchema.parse(JSON.parse(cardRawText))

    expect(cardPlan.providers).toHaveLength(1)
    expect(cardPlan.providers[0]).toEqual({
      provider: 'max',
      lastSuccessfulSyncAt: cardBody.receivedAt,
      earliestCoveredDate: '2026-09-15',
      latestCoveredDate: '2026-12-24',
      batchCount: 1,
      recommendedSync: {
        kind: 'incremental',
        startDate: '2026-11-24', // 30 days before 2026-12-24
        futureMonthsToScrape: DEFAULT_FUTURE_MONTHS,
        overlapDays: DEFAULT_CARD_OVERLAP_DAYS,
      },
    })

    // Verify zero financial data leakage in responses
    const combinedResponses = bankRawText + cardRawText
    expect(combinedResponses).not.toContain('99-888-SECRET-ACCT-777')
    expect(combinedResponses).not.toContain('CARD-SECRET-4242')
    expect(combinedResponses).not.toContain('54321.98')
    expect(combinedResponses).not.toContain('9876.54')
    expect(combinedResponses).not.toContain('SENSITIVE MERCHANT NAME XYZ')
    expect(combinedResponses).not.toContain('PRIVATE MEMO ABC')
    expect(combinedResponses).not.toContain('SECRET-ID-12345')
  })

  it('falls back to rawIngestionBatches coverage dates when normalizedAccounts is empty', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    // Ingest without running scheduled reconciliation yet
    const res = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(
        makeBatchPayload('leumi', 'batch-syncplan-fallback-001', {
          startDate: '2026-08-01',
          scrapedAt: '2026-12-20T08:30:00.000Z',
        }),
      ),
    })
    expect(res.status).toBe(201)

    const plan = await t.query(internal.syncPlan.computeSyncPlan, {
      providers: ['leumi'],
      now: Date.parse('2026-12-24T12:00:00.000Z'),
    })

    expect(plan.providers[0]).toMatchObject({
      provider: 'leumi',
      batchCount: 1,
      earliestCoveredDate: '2026-08-01',
      latestCoveredDate: '2026-12-20',
      recommendedSync: {
        kind: 'incremental',
        overlapDays: DEFAULT_BANK_OVERLAP_DAYS,
      },
    })
  })
})
