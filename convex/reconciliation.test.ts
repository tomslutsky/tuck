/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { register as registerAggregate } from '@convex-dev/aggregate/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { internal } from './_generated/api'
import { RECONCILER_VERSION, computeDedupKey } from './reconciliation'
import schema from './schema'
import type { api } from './_generated/api'
import type { Id } from './_generated/dataModel'

const modules = import.meta.glob([
  './**/*.ts',
  './_generated/*.js',
  '!./**/*.test.ts',
])

const TEST_TOKEN = 'test-only-reconciliation-token-0123456789'

async function postBatch(
  t: ReturnType<typeof convexTest>,
  payload: Record<string, unknown>,
) {
  const response = await t.fetch('/api/v1/raw-ingestions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${TEST_TOKEN}`,
    },
    body: JSON.stringify(payload),
  })
  expect(response.status).toBe(201)
  return (await response.json()) as {
    status: string
    batchId: string
    batchDocId: Id<'rawIngestionBatches'>
    receivedAt: number
    accountCount: number
    transactionCount: number
  }
}

describe('computeDedupKey', () => {
  it('uses id:<identifier> when identifier is present and appends installment suffix when applicable', () => {
    expect(
      computeDedupKey({
        identifier: '  TX-100  ',
        date: '2026-12-01T00:00:00.000Z',
        originalAmount: -100,
        originalCurrency: 'ILS',
        chargedAmount: -100,
        description: 'Demo',
      }),
    ).toBe('id:TX-100')

    expect(
      computeDedupKey({
        identifier: 98765,
        date: '2026-12-01T00:00:00.000Z',
        originalAmount: -1200,
        originalCurrency: 'ILS',
        chargedAmount: -200,
        description: 'Furniture Store',
        installments: { number: 2, total: 6 },
      }),
    ).toBe('id:98765:2/6')

    // Different installment parts sharing the same identifier get distinct keys
    expect(
      computeDedupKey({
        identifier: 98765,
        date: '2027-01-01T00:00:00.000Z',
        originalAmount: -1200,
        originalCurrency: 'ILS',
        chargedAmount: -200,
        description: 'Furniture Store',
        installments: { number: 3, total: 6 },
      }),
    ).toBe('id:98765:3/6')
  })

  it('falls back to deterministic fingerprint when identifier is absent or blank', () => {
    expect(
      computeDedupKey({
        date: '2026-12-08T14:22:00.000Z',
        originalAmount: -24.5,
        originalCurrency: 'USD',
        chargedAmount: -89.4,
        description: '  Example Cloud Demo  ',
      }),
    ).toBe('fp:2026-12-08|-24.5|USD|-89.4|Example Cloud Demo|0')

    expect(
      computeDedupKey({
        identifier: '   ',
        date: '2026-12-08',
        originalAmount: -600,
        originalCurrency: 'ILS',
        chargedAmount: -100,
        description: 'Demo Shop',
        installments: { number: 1, total: 6 },
      }),
    ).toBe('fp:2026-12-08|-600|ILS|-100|Demo Shop|1/6')
  })
})

describe('Stage 2 Reconciliation', () => {
  beforeEach(() => {
    vi.stubEnv('FAMFIN_INGEST_TOKEN', TEST_TOKEN)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('exposes no public Convex API functions for reconciliation', () => {
    const exposed: 'reconciliation' extends keyof typeof api ? true : false =
      false
    expect(exposed).toBe(false)
  })

  it('schedules reconciliation on ingest and deduplicates overlapping batches while preserving household fields', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T10:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    const batch1Res = await postBatch(t, {
      batchId: 'batch-recon-001',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-10',
        scrapedAt: '2026-12-10T10:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '00-000-HAP-1001',
          balance: 15000,
          balanceDate: '2026-12-10',
          currency: 'ILS',
          savingsAccount: false,
          txns: [
            {
              type: 'normal',
              identifier: 'HAP-101',
              date: '2026-11-25T00:00:00.000Z',
              processedDate: '2026-11-25T00:00:00.000Z',
              originalAmount: -320,
              originalCurrency: 'ILS',
              chargedAmount: -320,
              chargedCurrency: 'ILS',
              description: 'סופרמרקט לדוגמה',
              memo: 'קנייה שבועית',
              status: 'completed',
              category: 'מזון',
            },
            {
              type: 'normal',
              identifier: 'HAP-102',
              date: '2026-12-01T00:00:00.000Z',
              processedDate: '2026-12-01T00:00:00.000Z',
              originalAmount: -120,
              originalCurrency: 'ILS',
              chargedAmount: -120,
              chargedCurrency: 'ILS',
              description: 'בית קפה לדוגמה',
              status: 'completed',
            },
          ],
        },
      ],
    })

    // Before scheduled job runs, batch is pending
    const pendingBatch = await t.run((ctx) =>
      ctx.db.get('rawIngestionBatches', batch1Res.batchDocId),
    )
    expect(pendingBatch?.reconciliationStatus).toBe('pending')

    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const doneBatch1 = await t.run((ctx) =>
      ctx.db.get('rawIngestionBatches', batch1Res.batchDocId),
    )
    expect(doneBatch1).toMatchObject({
      reconciliationStatus: 'done',
      reconcilerVersion: RECONCILER_VERSION,
      reconciliationStats: {
        inserted: 2,
        updated: 0,
        unchanged: 0,
        accountsUpdated: 1,
      },
    })
    expect(doneBatch1?.reconciledAt).toBeTypeOf('number')

    // Add household annotation to HAP-101
    const supermarketTxnId = await t.run(async (ctx) => {
      const txn = await ctx.db
        .query('normalizedTransactions')
        .withIndex('by_provider_accountNumber_dedupKey', (q) =>
          q
            .eq('provider', 'hapoalim')
            .eq('accountNumber', '00-000-HAP-1001')
            .eq('dedupKey', 'id:HAP-101'),
        )
        .unique()
      expect(txn).not.toBeNull()
      await ctx.db.patch('normalizedTransactions', txn!._id, {
        household: {
          category: 'groceries',
          notes: 'Weekly family groceries',
          excluded: false,
        },
      })
      return txn!._id
    })

    // Batch 2 arrives later with overlapping window:
    // - HAP-101 has updated memo (should update provider fields but preserve household!)
    // - HAP-102 is identical (should be unchanged)
    // - HAP-103 is new (should be inserted)
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'))
    const batch2Res = await postBatch(t, {
      batchId: 'batch-recon-002',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-26',
        scrapedAt: '2026-12-20T10:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '00-000-HAP-1001',
          balance: 14100,
          balanceDate: '2026-12-20',
          currency: 'ILS',
          savingsAccount: false,
          txns: [
            {
              type: 'normal',
              identifier: 'HAP-101',
              date: '2026-11-25T00:00:00.000Z',
              processedDate: '2026-11-25T00:00:00.000Z',
              originalAmount: -320,
              originalCurrency: 'ILS',
              chargedAmount: -320,
              chargedCurrency: 'ILS',
              description: 'סופרמרקט לדוגמה',
              memo: 'קנייה שבועית - מעודכן',
              status: 'completed',
              category: 'מזון',
            },
            {
              type: 'normal',
              identifier: 'HAP-102',
              date: '2026-12-01T00:00:00.000Z',
              processedDate: '2026-12-01T00:00:00.000Z',
              originalAmount: -120,
              originalCurrency: 'ILS',
              chargedAmount: -120,
              chargedCurrency: 'ILS',
              description: 'בית קפה לדוגמה',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'HAP-103',
              date: '2026-12-18T00:00:00.000Z',
              processedDate: '2026-12-18T00:00:00.000Z',
              originalAmount: -580,
              originalCurrency: 'ILS',
              chargedAmount: -580,
              chargedCurrency: 'ILS',
              description: 'חברת חשמל לדוגמה',
              status: 'completed',
            },
          ],
        },
      ],
    })

    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const doneBatch2 = await t.run((ctx) =>
      ctx.db.get('rawIngestionBatches', batch2Res.batchDocId),
    )
    expect(doneBatch2?.reconciliationStats).toEqual({
      inserted: 1,
      updated: 1,
      unchanged: 1,
      accountsUpdated: 1,
    })

    const state = await t.run(async (ctx) => ({
      accounts: await ctx.db.query('normalizedAccounts').collect(),
      txns: await ctx.db.query('normalizedTransactions').collect(),
      supermarket: await ctx.db.get('normalizedTransactions', supermarketTxnId),
    }))

    expect(state.accounts).toHaveLength(1)
    expect(state.accounts[0]).toMatchObject({
      provider: 'hapoalim',
      accountNumber: '00-000-HAP-1001',
      balance: 14100,
      balanceDate: '2026-12-20',
      earliestCoveredDate: '2026-11-10',
      latestCoveredDate: '2026-12-20',
      lastBatchDocId: batch2Res.batchDocId,
    })

    expect(state.txns).toHaveLength(3)
    expect(state.supermarket).toMatchObject({
      dedupKey: 'id:HAP-101',
      memo: 'קנייה שבועית - מעודכן',
      firstSeenBatchDocId: batch1Res.batchDocId,
      lastSeenBatchDocId: batch2Res.batchDocId,
      household: {
        category: 'groceries',
        notes: 'Weekly family groceries',
        excluded: false,
      },
    })
  })

  it('upgrades a pending transaction without externalId to completed in place while preserving household annotations', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T09:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    await postBatch(t, {
      batchId: 'batch-pending-001',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-09',
        scrapedAt: '2026-12-09T09:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '0000-0000-0000-4242',
          balance: -89.4,
          currency: 'ILS',
          txns: [
            {
              type: 'normal',
              date: '2026-12-08T00:00:00.000Z',
              processedDate: '2026-12-09T00:00:00.000Z',
              originalAmount: -24.5,
              originalCurrency: 'USD',
              chargedAmount: -89.4,
              chargedCurrency: 'ILS',
              description: 'Example Cloud Demo',
              status: 'pending',
            },
          ],
        },
      ],
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    // Annotate the pending transaction
    const originalTxnId = await t.run(async (ctx) => {
      const all = await ctx.db.query('normalizedTransactions').collect()
      expect(all).toHaveLength(1)
      expect(all[0].status).toBe('pending')
      expect(all[0].externalId).toBeUndefined()
      expect(all[0].dedupKey.startsWith('fp:')).toBe(true)

      await ctx.db.patch('normalizedTransactions', all[0]._id, {
        household: {
          category: 'software',
          notes: 'Keep me across pending->completed upgrade',
          excluded: true,
        },
      })
      return all[0]._id
    })

    // Next sync: transaction settles as completed with an externalId and final ILS chargedAmount
    vi.setSystemTime(new Date('2026-12-12T09:00:00.000Z'))
    const batch2 = await postBatch(t, {
      batchId: 'batch-completed-002',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-12',
        scrapedAt: '2026-12-12T09:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '0000-0000-0000-4242',
          balance: -91.1,
          currency: 'ILS',
          txns: [
            {
              type: 'normal',
              identifier: 'MAX-SETTLED-7788',
              date: '2026-12-08T00:00:00.000Z',
              processedDate: '2026-12-11T00:00:00.000Z',
              originalAmount: -24.5,
              originalCurrency: 'USD',
              chargedAmount: -91.1,
              chargedCurrency: 'ILS',
              description: 'Example Cloud Demo',
              status: 'completed',
            },
          ],
        },
      ],
    })
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const doneBatch2 = await t.run((ctx) =>
      ctx.db.get('rawIngestionBatches', batch2.batchDocId),
    )
    expect(doneBatch2?.reconciliationStats).toEqual({
      inserted: 0,
      updated: 1,
      unchanged: 0,
      accountsUpdated: 1,
    })

    const txnsAfter = await t.run((ctx) =>
      ctx.db.query('normalizedTransactions').collect(),
    )
    expect(txnsAfter).toHaveLength(1)
    expect(txnsAfter[0]._id).toBe(originalTxnId)
    expect(txnsAfter[0]).toMatchObject({
      status: 'completed',
      externalId: 'MAX-SETTLED-7788',
      dedupKey: 'id:MAX-SETTLED-7788',
      chargedAmount: -91.1,
      processedDate: '2026-12-11T00:00:00.000Z',
      household: {
        category: 'software',
        notes: 'Keep me across pending->completed upgrade',
        excluded: true,
      },
    })
  })

  it('is idempotent on replay and does not overwrite newer account balance from older batches', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-01T10:00:00.000Z'))
    const t = convexTest(schema, modules)
    registerAggregate(t, 'transactionsByHousehold')

    // Ingest an older batch first, without running its scheduled reconciliation yet
    const olderBatch = await postBatch(t, {
      batchId: 'batch-idemp-older-001',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'leumi',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-06-01',
        scrapedAt: '2026-11-01T10:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '10-200-LEU-3003',
          balance: 18000,
          balanceDate: '2026-11-01',
          currency: 'ILS',
          txns: [
            {
              type: 'normal',
              identifier: 'LEU-000',
              date: '2026-07-10T00:00:00.000Z',
              processedDate: '2026-07-10T00:00:00.000Z',
              originalAmount: -100,
              originalCurrency: 'ILS',
              chargedAmount: -100,
              chargedCurrency: 'ILS',
              description: 'Older Expense Demo',
              status: 'completed',
            },
          ],
        },
      ],
    })

    // Advance time and ingest a newer batch
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'))
    const newerBatch = await postBatch(t, {
      batchId: 'batch-idemp-newer-002',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'leumi',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-20',
        scrapedAt: '2026-12-20T10:00:00.000Z',
        futureMonthsToScrape: 6,
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '10-200-LEU-3003',
          balance: 25000,
          balanceDate: '2026-12-20',
          currency: 'ILS',
          txns: [
            {
              type: 'normal',
              identifier: 'LEU-001',
              date: '2026-12-15T00:00:00.000Z',
              processedDate: '2026-12-15T00:00:00.000Z',
              originalAmount: -250,
              originalCurrency: 'ILS',
              chargedAmount: -250,
              chargedCurrency: 'ILS',
              description: 'Fuel Station Demo',
              status: 'completed',
            },
          ],
        },
      ],
    })

    // Reconcile the newer batch first
    const firstStats = await t.mutation(internal.reconciliation.reconcileBatch, {
      batchDocId: newerBatch.batchDocId,
    })
    expect(firstStats).toEqual({
      inserted: 1,
      updated: 0,
      unchanged: 0,
      accountsUpdated: 1,
    })

    // Re-running reconcileBatch on the same batch must be completely idempotent
    const replayStats = await t.mutation(internal.reconciliation.reconcileBatch, {
      batchDocId: newerBatch.batchDocId,
    })
    expect(replayStats).toEqual({
      inserted: 0,
      updated: 0,
      unchanged: 1,
      accountsUpdated: 0,
    })

    // Now reconcile the older batch out of order
    const olderStats = await t.mutation(internal.reconciliation.reconcileBatch, {
      batchDocId: olderBatch.batchDocId,
    })
    expect(olderStats).toEqual({
      inserted: 1,
      updated: 0,
      unchanged: 0,
      accountsUpdated: 1,
    })

    const accounts = await t.run((ctx) =>
      ctx.db.query('normalizedAccounts').collect(),
    )
    expect(accounts).toHaveLength(1)
    // Balance stays at 25000 (from newer batch), while earliestCoveredDate expands to 2026-06-01
    expect(accounts[0]).toMatchObject({
      balance: 25000,
      balanceDate: '2026-12-20',
      earliestCoveredDate: '2026-06-01',
      latestCoveredDate: '2026-12-20',
      lastBatchDocId: newerBatch.batchDocId,
    })
  })
})
