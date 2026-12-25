import { convexTest } from 'convex-test'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerCore, sessionIdentity } from '@convex-dev/auth/test'
import { registerUsername } from '@convex-dev/auth/components/username/test'
import { register as registerAggregate } from '@convex-dev/aggregate/test'
import { api, components, internal } from './_generated/api'
import { computePayloadHash } from './rawIngestionSchema'
import schema from './schema'
import type { Id } from './_generated/dataModel'
import type { RawIngestionPayload } from '../packages/shared/src/rawIngestion'

const modules = import.meta.glob('./**/*.ts')

function createTestConvex() {
  const t = convexTest(schema, modules)
  registerCore(t)
  registerUsername(t)
  registerAggregate(t, 'transactionsByHousehold')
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

async function createSignedInUser(t: ReturnType<typeof createTestConvex>) {
  const userId = await t.mutation(internal.users.createUser, {
    method: { name: 'usernamePassword', profile: {} },
  })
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
  return { userId, asUser: t.withIdentity(sessionIdentity(tokens)) }
}

async function seedReconciledData(
  t: ReturnType<typeof createTestConvex>,
  batchId: string,
  householdId?: Id<'households'>,
) {
  const payload = makeSamplePayload(batchId)
  const payloadHash = await computePayloadHash(payload)
  const persisted = await t.mutation(
    internal.rawIngestion.persistRawIngestionBatch,
    { ...payload, payloadHash, householdId },
  )
  await t.mutation(internal.reconciliation.reconcileBatch, {
    batchDocId: persisted.batchDocId,
  })
  return persisted.batchDocId
}

describe('ledger authorization, household isolation, and companion API keys', () => {
  beforeAll(() => {
    vi.stubEnv('CONVEX_CLOUD_URL', 'https://famfin-test.convex.cloud')
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('rejects unauthenticated access to accounts, transactions, and household updates', async () => {
    const t = createTestConvex()
    await seedReconciledData(t, 'ledger-unauth-001')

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

  it('isolates accounts, transactions, and edits strictly by householdId', async () => {
    const t = createTestConvex()
    const userA = await createSignedInUser(t)
    const userB = await createSignedInUser(t)

    const meA = await userA.asUser.query(api.users.currentUser, {})
    const meB = await userB.asUser.query(api.users.currentUser, {})
    expect(meA?.householdId).toBeTruthy()
    expect(meB?.householdId).toBeTruthy()
    expect(meA?.householdId).not.toBe(meB?.householdId)

    const batchDocId = await seedReconciledData(
      t,
      'ledger-hh-a-001',
      meA!.householdId!,
    )

    // User A sees their household's data
    const accountsA = await userA.asUser.query(api.ledger.listAccounts, {})
    expect(accountsA).toHaveLength(1)
    expect(accountsA[0].accountNumber).toBe('12-345-678901')

    const txnsA = await userA.asUser.query(api.ledger.listTransactions, {})
    expect(txnsA).toHaveLength(2)

    // User B cannot see User A's accounts or transactions
    const accountsB = await userB.asUser.query(api.ledger.listAccounts, {})
    expect(accountsB).toHaveLength(0)

    const txnsB = await userB.asUser.query(api.ledger.listTransactions, {})
    expect(txnsB).toHaveLength(0)

    // User B cannot mutate User A's transaction
    await expect(
      userB.asUser.mutation(api.ledger.updateTransactionHousehold, {
        transactionId: txnsA[0]._id,
        category: 'hacked',
      }),
    ).rejects.toThrow(/Transaction not found/)

    // User A can edit their own household overlay and replay preserves it
    const targetTxn = txnsA.find((tx) => tx.description === 'סופר השכונה')!
    await userA.asUser.mutation(api.ledger.updateTransactionHousehold, {
      transactionId: targetTxn._id,
      category: 'קניות לבית',
      notes: 'קנייה שבועית',
      excluded: false,
    })

    await t.mutation(internal.reconciliation.reconcileBatch, { batchDocId })

    const afterReplay = await userA.asUser.query(api.ledger.listTransactions, {
      search: 'קניות לבית',
    })
    expect(afterReplay).toHaveLength(1)
    expect(afterReplay[0].household).toEqual({
      category: 'קניות לבית',
      notes: 'קנייה שבועית',
      excluded: false,
    })
  })

  it('mints scoped companion API keys that isolate ingestion & sync-plan and supports revocation', async () => {
    const t = createTestConvex()
    const userA = await createSignedInUser(t)
    const userB = await createSignedInUser(t)

    const mintedA = await t.mutation(
      internal.companionKeys.mintCompanionApiKeyForUser,
      { userId: userA.userId, label: 'MacBook Pro' },
    )
    const mintedB = await t.mutation(
      internal.companionKeys.mintCompanionApiKeyForUser,
      { userId: userB.userId, label: 'Other Mac' },
    )

    // Ingest via User A's scoped companion API key
    const payload = makeSamplePayload('companion-key-a-001')
    const ingestRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${mintedA.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    expect(ingestRes.status).toBe(201)

    // Sync plan for User A shows 1 batch (incremental), User B shows 0 batches (backfill)
    const planResA = await t.fetch('/api/v1/sync-plan?provider=hapoalim', {
      headers: { authorization: `Bearer ${mintedA.apiKey}` },
    })
    expect(planResA.status).toBe(200)
    const planA = await planResA.json()
    expect(planA.providers[0].batchCount).toBe(1)
    expect(planA.providers[0].recommendedSync.kind).toBe('incremental')

    const planResB = await t.fetch('/api/v1/sync-plan?provider=hapoalim', {
      headers: { authorization: `Bearer ${mintedB.apiKey}` },
    })
    expect(planResB.status).toBe(200)
    const planB = await planResB.json()
    expect(planB.providers[0].batchCount).toBe(0)
    expect(planB.providers[0].recommendedSync.kind).toBe('backfill')

    // Revoking User A's key immediately blocks further requests
    const keysA = await userA.asUser.query(
      api.companionKeys.listCompanionApiKeys,
      {},
    )
    expect(keysA).toHaveLength(1)
    await userA.asUser.mutation(api.companionKeys.revokeCompanionApiKey, {
      keyId: keysA[0]._id,
    })

    const revokedRes = await t.fetch('/api/v1/sync-plan?provider=hapoalim', {
      headers: { authorization: `Bearer ${mintedA.apiKey}` },
    })
    expect(revokedRes.status).toBe(401)
  })
})
