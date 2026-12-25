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

type Provider = RawIngestionPayload['source']['provider']
type RawTxn = RawIngestionPayload['accounts'][number]['txns'][number]

const modules = import.meta.glob('./**/*.ts')

function createTestConvex() {
  const t = convexTest(schema, modules)
  registerCore(t)
  registerUsername(t)
  registerAggregate(t, 'transactionsByHousehold')
  return t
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

async function ingestAndReconcile(
  t: ReturnType<typeof createTestConvex>,
  opts: {
    batchId: string
    provider: Provider
    accountNumber: string
    householdId: Id<'households'>
    txns: Array<RawTxn>
  },
) {
  const payload: RawIngestionPayload = {
    batchId: opts.batchId,
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider: opts.provider,
      mode: 'fixture',
    },
    coverage: {
      startDate: '2026-11-24',
      scrapedAt: '2026-12-24T12:00:00.000Z',
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: opts.accountNumber,
        currency: 'ILS',
        txns: opts.txns,
      },
    ],
  }
  const payloadHash = await computePayloadHash(payload)
  const persisted = await t.mutation(
    internal.rawIngestion.persistRawIngestionBatch,
    { ...payload, payloadHash, householdId: opts.householdId },
  )
  await t.mutation(internal.reconciliation.reconcileBatch, {
    batchDocId: persisted.batchDocId,
  })
  return persisted.batchDocId
}

describe('automatic categorization and household merchant rules', () => {
  beforeAll(() => {
    vi.stubEnv('CONVEX_CLOUD_URL', 'https://famfin-test.convex.cloud')
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('auto-classifies bank credit-card settlements, Israeli merchants, and card providerCategory fallbacks', async () => {
    const t = createTestConvex()
    const user = await createSignedInUser(t)
    const me = await user.asUser.query(api.users.currentUser, {})
    const householdId = me!.householdId!

    await ingestAndReconcile(t, {
      batchId: 'cat-bank-001',
      provider: 'hapoalim',
      accountNumber: '12-345-678901',
      householdId,
      txns: [
        {
          type: 'normal',
          identifier: 'bank-1',
          date: '2026-12-10T00:00:00.000Z',
          processedDate: '2026-12-10T00:00:00.000Z',
          originalAmount: -4820,
          originalCurrency: 'ILS',
          chargedAmount: -4820,
          description: 'חיוב ישראכרט 1234',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'bank-2',
          date: '2026-12-01T00:00:00.000Z',
          processedDate: '2026-12-01T00:00:00.000Z',
          originalAmount: 22000,
          originalCurrency: 'ILS',
          chargedAmount: 22000,
          description: 'משכורת חודשית',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'bank-3',
          date: '2026-12-12T00:00:00.000Z',
          processedDate: '2026-12-12T00:00:00.000Z',
          originalAmount: -150,
          originalCurrency: 'ILS',
          chargedAmount: -150,
          description: 'תשלום אלמוני בעמ',
          status: 'completed',
        },
      ],
    })

    await ingestAndReconcile(t, {
      batchId: 'cat-card-001',
      provider: 'isracard',
      accountNumber: '4580-1234',
      householdId,
      txns: [
        {
          type: 'normal',
          identifier: 'card-1',
          date: '2026-12-15T00:00:00.000Z',
          processedDate: '2026-12-16T00:00:00.000Z',
          originalAmount: -412.5,
          originalCurrency: 'ILS',
          chargedAmount: -412.5,
          description: 'שופרסל דיל תל אביב',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'card-2',
          date: '2026-12-16T00:00:00.000Z',
          processedDate: '2026-12-17T00:00:00.000Z',
          originalAmount: -94,
          originalCurrency: 'ILS',
          chargedAmount: -94,
          description: 'וולט משלוחים',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'card-3',
          date: '2026-12-18T00:00:00.000Z',
          processedDate: '2026-12-19T00:00:00.000Z',
          originalAmount: -210,
          originalCurrency: 'ILS',
          chargedAmount: -210,
          description: 'חנות בוטיק אקראית',
          category: 'אופנה והלבשה',
          status: 'completed',
        },
      ],
    })

    const txns = await user.asUser.query(api.ledger.listTransactions, {})
    const byDesc = new Map(txns.map((tx) => [tx.description, tx]))

    const settlement = byDesc.get('חיוב ישראכרט 1234')!
    expect(settlement.autoCategory).toBe('העברות וסליקת אשראי')
    expect(settlement.autoCategorySource).toBe('heuristic')
    expect(settlement.autoExcluded).toBe(true)

    const salary = byDesc.get('משכורת חודשית')!
    expect(salary.autoCategory).toBe('הכנסות ומשכורת')
    expect(salary.autoCategorySource).toBe('heuristic')
    expect(salary.autoExcluded).toBe(false)

    const groceries = byDesc.get('שופרסל דיל תל אביב')!
    expect(groceries.autoCategory).toBe('מזון וסופר')
    expect(groceries.autoCategorySource).toBe('heuristic')
    expect(groceries.autoExcluded).toBe(false)

    const dining = byDesc.get('וולט משלוחים')!
    expect(dining.autoCategory).toBe('מסעדות וקפה')
    expect(dining.autoCategorySource).toBe('heuristic')
    expect(dining.autoExcluded).toBe(false)

    const providerFallback = byDesc.get('חנות בוטיק אקראית')!
    expect(providerFallback.autoCategory).toBe('קניות ובית')
    expect(providerFallback.autoCategorySource).toBe('provider')
    expect(providerFallback.autoExcluded).toBe(false)

    const uncategorized = byDesc.get('תשלום אלמוני בעמ')!
    expect(uncategorized.autoCategory).toBeUndefined()
    expect(uncategorized.autoCategorySource).toBeUndefined()

    // Category filtering including special __uncategorized__ sentinel
    const onlyUncat = await user.asUser.query(api.ledger.listTransactions, {
      category: '__uncategorized__',
    })
    expect(onlyUncat.map((tx) => tx.description)).toEqual(['תשלום אלמוני בעמ'])

    const onlyGroceries = await user.asUser.query(api.ledger.listTransactions, {
      category: 'מזון וסופר',
    })
    expect(onlyGroceries.map((tx) => tx.description)).toEqual([
      'שופרסל דיל תל אביב',
    ])
  })

  it('creates household merchant rules with applyToSimilar, backfills safely, isolates households, and applies to future batches', async () => {
    const t = createTestConvex()
    const userA = await createSignedInUser(t)
    const userB = await createSignedInUser(t)
    const meA = await userA.asUser.query(api.users.currentUser, {})
    const meB = await userB.asUser.query(api.users.currentUser, {})
    const householdA = meA!.householdId!
    const householdB = meB!.householdId!

    await ingestAndReconcile(t, {
      batchId: 'rule-a-001',
      provider: 'max',
      accountNumber: '1111',
      householdId: householdA,
      txns: [
        {
          type: 'normal',
          identifier: 'a-1',
          date: '2026-12-05T00:00:00.000Z',
          processedDate: '2026-12-06T00:00:00.000Z',
          originalAmount: -120,
          originalCurrency: 'ILS',
          chargedAmount: -120,
          description: 'מאפיית הלחם 1001',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'a-2',
          date: '2026-12-10T00:00:00.000Z',
          processedDate: '2026-12-11T00:00:00.000Z',
          originalAmount: -85,
          originalCurrency: 'ILS',
          chargedAmount: -85,
          description: 'מאפיית הלחם 2002',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'a-3',
          date: '2026-12-12T00:00:00.000Z',
          processedDate: '2026-12-13T00:00:00.000Z',
          originalAmount: -250,
          originalCurrency: 'ILS',
          chargedAmount: -250,
          description: 'מאפיית הלחם 3003',
          status: 'completed',
        },
      ],
    })

    // Same merchant description in household B
    await ingestAndReconcile(t, {
      batchId: 'rule-b-001',
      provider: 'max',
      accountNumber: '9999',
      householdId: householdB,
      txns: [
        {
          type: 'normal',
          identifier: 'b-1',
          date: '2026-12-05T00:00:00.000Z',
          processedDate: '2026-12-06T00:00:00.000Z',
          originalAmount: -99,
          originalCurrency: 'ILS',
          chargedAmount: -99,
          description: 'מאפיית הלחם 4004',
          status: 'completed',
        },
      ],
    })

    const initialA = await userA.asUser.query(api.ledger.listTransactions, {})
    const txn1 = initialA.find((tx) => tx.description === 'מאפיית הלחם 1001')!
    const txn2 = initialA.find((tx) => tx.description === 'מאפיית הלחם 2002')!
    const txn3 = initialA.find((tx) => tx.description === 'מאפיית הלחם 3003')!

    // Put a manual override (Layer 1) on txn3 before creating the rule
    await userA.asUser.mutation(api.ledger.updateTransactionHousehold, {
      transactionId: txn3._id,
      category: 'אירוח ומסיבות',
      notes: 'עוגה ליום הולדת',
      excluded: false,
    })

    // Apply rule on txn1 with applyToSimilar: true
    await userA.asUser.mutation(api.ledger.updateTransactionHousehold, {
      transactionId: txn1._id,
      category: 'מזון וסופר',
      excluded: false,
      applyToSimilar: true,
    })

    // Rule is listed for household A, not for household B
    const rulesA = await userA.asUser.query(api.ledger.listCategoryRules, {})
    expect(rulesA).toHaveLength(1)
    expect(rulesA[0].matchKey).toBe('מאפיית הלחם')
    expect(rulesA[0].category).toBe('מזון וסופר')

    const rulesB = await userB.asUser.query(api.ledger.listCategoryRules, {})
    expect(rulesB).toHaveLength(0)

    // Household B cannot delete Household A's rule
    await expect(
      userB.asUser.mutation(api.ledger.deleteCategoryRule, {
        ruleId: rulesA[0]._id,
      }),
    ).rejects.toThrow(/Category rule not found/)

    // Backfilled txn2 gets autoCategory from rule, without touching household
    const afterRuleA = await userA.asUser.query(api.ledger.listTransactions, {})
    const updatedTxn2 = afterRuleA.find((tx) => tx._id === txn2._id)!
    expect(updatedTxn2.autoCategory).toBe('מזון וסופר')
    expect(updatedTxn2.autoCategorySource).toBe('rule')
    expect(updatedTxn2.autoExcluded).toBe(false)
    expect(updatedTxn2.household).toBeUndefined()

    // txn3's manual household override is preserved untouched
    const updatedTxn3 = afterRuleA.find((tx) => tx._id === txn3._id)!
    expect(updatedTxn3.autoCategory).toBe('מזון וסופר')
    expect(updatedTxn3.autoCategorySource).toBe('rule')
    expect(updatedTxn3.household).toEqual({
      category: 'אירוח ומסיבות',
      notes: 'עוגה ליום הולדת',
      excluded: false,
    })

    // Household B's transaction is completely untouched
    const txnsB = await userB.asUser.query(api.ledger.listTransactions, {})
    expect(txnsB[0].autoCategory).toBeUndefined()
    expect(txnsB[0].autoCategorySource).toBeUndefined()

    // Newly ingested batch for household A automatically uses the rule
    await ingestAndReconcile(t, {
      batchId: 'rule-a-002',
      provider: 'max',
      accountNumber: '1111',
      householdId: householdA,
      txns: [
        {
          type: 'normal',
          identifier: 'a-4',
          date: '2026-12-20T00:00:00.000Z',
          processedDate: '2026-12-21T00:00:00.000Z',
          originalAmount: -65,
          originalCurrency: 'ILS',
          chargedAmount: -65,
          description: 'מאפיית הלחם 5555',
          status: 'completed',
        },
      ],
    })

    const afterNewBatchA = await userA.asUser.query(
      api.ledger.listTransactions,
      {},
    )
    const txn4 = afterNewBatchA.find(
      (tx) => tx.description === 'מאפיית הלחם 5555',
    )!
    expect(txn4.autoCategory).toBe('מזון וסופר')
    expect(txn4.autoCategorySource).toBe('rule')
    expect(txn4.autoExcluded).toBe(false)

    // Household A can delete its own rule
    await userA.asUser.mutation(api.ledger.deleteCategoryRule, {
      ruleId: rulesA[0]._id,
    })
    expect(await userA.asUser.query(api.ledger.listCategoryRules, {})).toEqual(
      [],
    )
  })

  it('backfills legacy uncategorized transactions via reclassifyHouseholdTransactions without touching manual overrides', async () => {
    const t = createTestConvex()
    const user = await createSignedInUser(t)
    const me = await user.asUser.query(api.users.currentUser, {})
    const householdId = me!.householdId!

    await ingestAndReconcile(t, {
      batchId: 'reclassify-001',
      provider: 'hapoalim',
      accountNumber: '12-345-678901',
      householdId,
      txns: [
        {
          type: 'normal',
          identifier: 'legacy-1',
          date: '2026-12-10T00:00:00.000Z',
          processedDate: '2026-12-10T00:00:00.000Z',
          originalAmount: -310,
          originalCurrency: 'ILS',
          chargedAmount: -310,
          description: 'שופרסל אונליין',
          status: 'completed',
        },
        {
          type: 'normal',
          identifier: 'legacy-2',
          date: '2026-12-11T00:00:00.000Z',
          processedDate: '2026-12-11T00:00:00.000Z',
          originalAmount: -3500,
          originalCurrency: 'ILS',
          chargedAmount: -3500,
          description: 'חיוב ישראכרט',
          status: 'completed',
        },
      ],
    })

    // Simulate legacy rows missing auto-categorization fields, one with a manual override
    await t.run(async (ctx) => {
      const rows = await ctx.db
        .query('normalizedTransactions')
        .withIndex('by_householdId_date', (q) =>
          q.eq('householdId', householdId),
        )
        .collect()
      for (const row of rows) {
        await ctx.db.patch('normalizedTransactions', row._id, {
          merchantKey: undefined,
          autoCategory: undefined,
          autoCategorySource: undefined,
          autoExcluded: undefined,
          household:
            row.description === 'שופרסל אונליין'
              ? { category: 'קטגוריה ידנית', notes: 'שמור' }
              : undefined,
        })
      }
    })

    const result = await user.asUser.mutation(
      api.ledger.reclassifyHouseholdTransactions,
      {},
    )
    expect(result.updated).toBe(2)

    // Running again is idempotent
    const secondRun = await user.asUser.mutation(
      api.ledger.reclassifyHouseholdTransactions,
      {},
    )
    expect(secondRun.updated).toBe(0)

    const txns = await user.asUser.query(api.ledger.listTransactions, {})
    const groceries = txns.find((tx) => tx.description === 'שופרסל אונליין')!
    expect(groceries.autoCategory).toBe('מזון וסופר')
    expect(groceries.autoCategorySource).toBe('heuristic')
    expect(groceries.merchantKey).toBe('שופרסל אונליין')
    expect(groceries.household).toEqual({
      category: 'קטגוריה ידנית',
      notes: 'שמור',
    })

    const settlement = txns.find((tx) => tx.description === 'חיוב ישראכרט')!
    expect(settlement.autoCategory).toBe('העברות וסליקת אשראי')
    expect(settlement.autoCategorySource).toBe('heuristic')
    expect(settlement.autoExcluded).toBe(true)
  })
})
