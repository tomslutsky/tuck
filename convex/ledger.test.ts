import { convexTest } from 'convex-test'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerCore, sessionIdentity } from '@convex-dev/auth/test'
import { registerUsername } from '@convex-dev/auth/components/username/test'
import { api, components, internal } from './_generated/api'
import { computePayloadHash } from './rawIngestionSchema'
import schema from './schema'
import type { RawIngestionPayload } from '../packages/shared/src/rawIngestion'

const modules = import.meta.glob('./**/*.ts')

function createTestConvex() {
  const t = convexTest(schema, modules)
  registerCore(t)
  registerUsername(t)
  return t
}

function makeSamplePayload(batchId: string): RawIngestionPayload {
  return {
    batchId,
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider: 'hapoalim',
      mode: 'fixture',
    },
    coverage: {
      startDate: '2026-11-24',
      scrapedAt: '2026-12-24T12:00:00.000Z',
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: '12-345-678901',
        balance: 18450.5,
        currency: 'ILS',
        txns: [
          {
            type: 'normal',
            identifier: 'tx-1001',
            date: '2026-12-20T00:00:00.000Z',
            processedDate: '2026-12-21T00:00:00.000Z',
            originalAmount: -320,
            originalCurrency: 'ILS',
            chargedAmount: -320,
            description: 'סופר השכונה',
            status: 'completed',
          },
          {
            type: 'normal',
            identifier: 'tx-1002',
            date: '2026-12-22T00:00:00.000Z',
            processedDate: '2026-12-22T00:00:00.000Z',
            originalAmount: -85,
            originalCurrency: 'ILS',
            chargedAmount: -85,
            description: 'בית קפה',
            status: 'pending',
          },
        ],
      },
    ],
  }
}

async function seedReconciledData(t: ReturnType<typeof createTestConvex>) {
  const payload = makeSamplePayload('ledger-test-001')
  const payloadHash = await computePayloadHash(payload)
  const persisted = await t.mutation(
    internal.rawIngestion.persistRawIngestionBatch,
    { ...payload, payloadHash },
  )
  await t.mutation(internal.reconciliation.reconcileBatch, {
    batchDocId: persisted.batchDocId,
  })
  return persisted.batchDocId
}

describe('ledger authorization and Convex Auth flow', () => {
  beforeAll(() => {
    vi.stubEnv('CONVEX_CLOUD_URL', 'https://famfin-test.convex.cloud')
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('rejects unauthenticated access to accounts, transactions, and household updates', async () => {
    const t = createTestConvex()
    await seedReconciledData(t)

    await expect(t.query(api.ledger.listAccounts, {})).rejects.toThrow(
      /Unauthorized/,
    )
    await expect(t.query(api.ledger.listTransactions, {})).rejects.toThrow(
      /Unauthorized/,
    )

    const txnId = await t.run(async (ctx) => {
      const txn = await ctx.db.query('normalizedTransactions').first()
      return txn!._id
    })

    await expect(
      t.mutation(api.ledger.updateTransactionHousehold, {
        transactionId: txnId,
        category: 'מזון',
      }),
    ).rejects.toThrow(/Unauthorized/)
  })

  it('signs up, signs in, reads reconciled ledger, edits household overlays, and preserves them on replay', async () => {
    const t = createTestConvex()
    const batchDocId = await seedReconciledData(t)

    const userId = await t.run(async (ctx) => ctx.db.insert('users', {}))
    const tokens = await t.mutation(
      components.auth.public._internal_dangerous_signIn,
      {
        userId,
        componentPath: 'authPassword',
        claims: { method: 'usernamePassword', profile: {} },
        accessTokenTtlSeconds: 60,
        refreshInactivityTimeoutSeconds: 3600,
        sessionMaxLifetimeSeconds: 86400,
      },
    )

    const asUser = t.withIdentity(sessionIdentity(tokens))

    const me = await asUser.query(api.users.currentUser, {})
    expect(me?.userId).toBe(userId)

    const accounts = await asUser.query(api.ledger.listAccounts, {})
    expect(accounts).toHaveLength(1)
    expect(accounts[0].accountNumber).toBe('12-345-678901')
    expect(accounts[0].balance).toBe(18450.5)

    const allTxns = await asUser.query(api.ledger.listTransactions, {})
    expect(allTxns).toHaveLength(2)

    const pendingOnly = await asUser.query(api.ledger.listTransactions, {
      status: 'pending',
    })
    expect(pendingOnly).toHaveLength(1)
    expect(pendingOnly[0].description).toBe('בית קפה')

    const searchRes = await asUser.query(api.ledger.listTransactions, {
      search: 'סופר',
    })
    expect(searchRes).toHaveLength(1)

    await asUser.mutation(api.ledger.updateTransactionHousehold, {
      transactionId: searchRes[0]._id,
      category: 'קניות לבית',
      notes: 'קנייה שבועית',
      excluded: false,
    })

    // Re-running reconciliation must preserve household annotations
    await t.mutation(internal.reconciliation.reconcileBatch, { batchDocId })

    const afterReplay = await asUser.query(api.ledger.listTransactions, {
      search: 'קניות לבית',
    })
    expect(afterReplay).toHaveLength(1)
    expect(afterReplay[0].household).toEqual({
      category: 'קניות לבית',
      notes: 'קנייה שבועית',
      excluded: false,
    })
  })
})
