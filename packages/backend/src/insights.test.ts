import { describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  ingestRawBankPayload,
  persistBrokerageBatch,
  persistPensionPayload,
  storeGlobalBoiRates,
  storeSymbolPrices,
  updateCashflowSettings,
  updatePlanningProfile,
  upsertEquityGrant,
} from './index.ts'

const AS_OF = '2026-11-15'

function ingestBank(
  backend: ReturnType<typeof createLocalBackend>,
  options: {
    batchId: string
    provider?: 'hapoalim' | 'max'
    accountNumber?: string
    balance?: number
    currency?: string
    txns?: Array<{
      identifier: string
      date: string
      description: string
      chargedAmount: number
      originalAmount?: number
      originalCurrency?: string
      category?: string
      type?: 'normal' | 'installments'
      installments?: { number: number; total: number }
    }>
    futureDebits?: Array<{
      amount: number
      amountCurrency: string
      chargeDate?: string
    }>
  },
) {
  backend.runMutation(ingestRawBankPayload, {
    transport: 'local-collector',
    rawPayload: {
      batchId: options.batchId,
      source: {
        collector: 'test',
        collectorVersion: '1.0.0',
        provider: options.provider ?? 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-07-01',
        scrapedAt: '2026-11-15T10:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: options.accountNumber ?? '100-1',
          currency: options.currency ?? 'ILS',
          ...(options.balance !== undefined ? { balance: options.balance } : {}),
          txns: (options.txns ?? []).map((t) => ({
            type: t.type ?? 'normal',
            identifier: t.identifier,
            date: t.date,
            processedDate: t.date,
            originalAmount: t.originalAmount ?? t.chargedAmount,
            originalCurrency: t.originalCurrency ?? 'ILS',
            chargedAmount: t.chargedAmount,
            chargedCurrency: 'ILS',
            description: t.description,
            status: 'completed' as const,
            category: t.category,
            ...(t.installments ? { installments: t.installments } : {}),
          })),
        },
      ],
      ...(options.futureDebits ? { futureDebits: options.futureDebits } : {}),
    },
  })
}

describe('Deterministic Insights Engine V1 (SQLite + tRPC)', () => {
  it('returns zero insights on an empty database (no placeholders or nagging)', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const caller = backend.createCaller()
      const res = await caller.insights.list({ asOfDate: AS_OF })

      expect(res.asOfDate).toBe(AS_OF)
      expect(res.active).toEqual([])
      expect(res.dismissed).toEqual([])
      expect(res.totalCount).toBe(0)
      expect(res.disclaimerHe).toContain('אינו מהווה ייעוץ')
    } finally {
      backend.close()
    }
  })

  it('produces all 4 cashflow insights from bank & credit card data', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const caller = backend.createCaller()

      // Checking account with ₪25,000 balance, ₪20,000 emergency floor, and ₪12,000 upcoming card debit -> ₪7,000 shortfall!
      // Plus 3 prior months of operating spending (₪10,000/month avg) -> Runway ~1.3 months (< 3 months -> attention)
      // Plus recurring subscription price hike (Spotify ₪30 -> ₪55)
      // Plus open installment (₪1,000/mo, 2/10 -> ₪8,000 remaining ahead)
      ingestBank(backend, {
        batchId: 'cf-bank-001',
        provider: 'hapoalim',
        accountNumber: '100-1',
        balance: 25_000,
        futureDebits: [
          { amount: -12_000, amountCurrency: 'ILS', chargeDate: '2026-12-02' },
        ],
        txns: [
          {
            identifier: 'aug-spend',
            date: '2026-08-12',
            description: 'שופרסל אוגוסט',
            chargedAmount: -10_000,
            category: 'סופר ומכולת',
          },
          {
            identifier: 'sep-spend',
            date: '2026-09-12',
            description: 'שופרסל ספטמבר',
            chargedAmount: -10_000,
            category: 'סופר ומכולת',
          },
          {
            identifier: 'oct-spend',
            date: '2026-10-12',
            description: 'שופרסל אוקטובר',
            chargedAmount: -10_000,
            category: 'סופר ומכולת',
          },
        ],
      })

      ingestBank(backend, {
        batchId: 'cf-card-001',
        provider: 'max',
        accountNumber: '4580-1111',
        txns: [
          {
            identifier: 'spot-1',
            date: '2026-08-10',
            description: 'Spotify',
            chargedAmount: -30,
            category: 'מנויים',
          },
          {
            identifier: 'spot-2',
            date: '2026-09-10',
            description: 'Spotify',
            chargedAmount: -30,
            category: 'מנויים',
          },
          {
            identifier: 'spot-3',
            date: '2026-10-10',
            description: 'Spotify',
            chargedAmount: -30,
            category: 'מנויים',
          },
          {
            identifier: 'spot-4',
            date: '2026-11-10',
            description: 'Spotify',
            chargedAmount: -55,
            category: 'מנויים',
          },
          {
            identifier: 'inst-1',
            date: '2026-11-05',
            description: 'איקאה ריהוט',
            chargedAmount: -1_000,
            category: 'בית וריהוט',
            type: 'installments',
            installments: { number: 2, total: 10 },
          },
        ],
      })

      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 20_000,
        expectedSalaryDay: 10,
      })

      const res = await caller.insights.list({ asOfDate: AS_OF })
      const keys = res.active.map((i) => i.key)

      expect(keys).toContain('cashflow.cash_floor_pressure')
      expect(keys).toContain('cashflow.subscription_price_hike')
      expect(keys).toContain('cashflow.open_installments_tail')
      expect(keys).toContain('cashflow.net_runway')

      // Cash floor pressure is warning severity -> must rank first!
      expect(res.active[0]?.key).toBe('cashflow.cash_floor_pressure')
      expect(res.active[0]?.severity).toBe('warning')
      expect(res.active[0]?.headlineHe).toContain('₪7,000')

      const hike = res.active.find(
        (i) => i.key === 'cashflow.subscription_price_hike',
      )!
      expect(hike.headlineHe).toContain('₪25')
      expect(hike.summaryHe).toContain('Spotify')

      const installments = res.active.find(
        (i) => i.key === 'cashflow.open_installments_tail',
      )!
      expect(installments.headlineHe).toContain('₪8,000')

      const runway = res.active.find((i) => i.key === 'cashflow.net_runway')!
      expect(runway.severity).toBe('attention')
      expect(runway.calculationHe.length).toBeGreaterThan(10)
      expect(runway.assumptionsHe.length).toBeGreaterThan(0)
    } finally {
      backend.close()
    }
  })

  it('produces all 4 wealth, pension, equity 102, and hidden tax/FX insights', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const caller = backend.createCaller()

      // FX rate USD/ILS = 3.60 and quote for ACME = $200
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.6,
          reportDate: '2026-11-15',
        },
      ])
      backend.runMutation(storeSymbolPrices, [
        {
          symbol: 'ACME',
          price: 200,
          currency: 'USD',
          reportDate: '2026-11-15',
        },
        {
          symbol: 'VWRA',
          price: 150,
          currency: 'USD',
          reportDate: '2026-11-15',
        },
      ])

      // Checking with ₪110,000 balance and ₪30,000 emergency floor -> ₪80,000 idle checking cash
      ingestBank(backend, {
        batchId: 'wealth-bank-001',
        balance: 110_000,
      })
      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 30_000,
      })

      // Planning profile: 47% marginal, 25% CG
      backend.runMutation(updatePlanningProfile, {
        marginalTaxRatePct: 47,
        capitalGainsTaxRatePct: 25,
      })

      // Pension accounts: active ₪400,000 @ 0.5% (₪2,000/yr) + inactive ₪150,000 @ 0.85% (₪1,275/yr)
      backend.runMutation(persistPensionPayload, {
        payload: {
          provider: 'masleka',
          asOfDate: AS_OF,
          accounts: [
            {
              accountKey: 'pen-active-1',
              providerCode: '101',
              providerName: 'הראל',
              productType: 'pension',
              wealthBucket: 'retirement',
              policyNumber: 'P-1001',
              planName: 'פנסיה מקיפה',
              status: 'active',
              asOfDate: AS_OF,
              balance: 400_000,
              currency: 'ILS',
              feeAccumulationPct: 0.5,
              tracks: [],
            },
            {
              accountKey: 'pen-inactive-1',
              providerCode: '102',
              providerName: 'מגדל',
              productType: 'provident',
              wealthBucket: 'retirement',
              policyNumber: 'P-2002',
              planName: 'קופת גמל ישנה',
              status: 'inactive',
              asOfDate: AS_OF,
              balance: 150_000,
              currency: 'ILS',
              feeAccumulationPct: 0.85,
              tracks: [],
            },
          ],
        },
      })

      // Locked 102 RSU grant releasing in 45 days (2026-12-30):
      // 300 vested shares @ $200 = $60,000 = ₪216,000 gross; grantPrice $100 -> 102 split saves ~22% on $30,000 gain (~₪23,760 penalty!)
      backend.runMutation(upsertEquityGrant, {
        provider: 'schwab',
        grantId: 'G-102-1',
        employerSymbol: 'ACME',
        grantType: 'rsu',
        grantDate: '2024-12-30',
        totalShares: 400,
        vestedShares: 300,
        unvestedShares: 100,
        soldShares: 0,
        grantPrice: 100,
        grantPriceCurrency: 'USD',
        section102LockupDate: '2026-12-30',
      })

      // IBKR brokerage with $50,000 VWRA (cost basis $30,000 -> $20,000 gain -> ₪18,000 CG tax)
      backend.runMutation(persistBrokerageBatch, {
        batchId: 'ibkr-wealth-001',
        payloadHash: 'hash-ibkr-wealth-001',
        transport: 'test',
        source: {
          collector: 'test',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: 'fixture',
        },
        scrapedAt: '2026-11-15T10:00:00.000Z',
        payload: {
          provider: 'ibkr',
          coverageStart: '2026-01-01',
          coverageEnd: AS_OF,
          accounts: [
            {
              accountNumber: 'U1234567',
              baseCurrency: 'USD',
              navInBase: 55_000,
              navDate: AS_OF,
              cashBalances: [
                {
                  currency: 'USD',
                  endingCash: 5_000,
                  asOfDate: AS_OF,
                },
              ],
              positions: [
                {
                  symbol: 'VWRA',
                  currency: 'USD',
                  quantity: 333.3333,
                  markPrice: 150,
                  marketValue: 50_000,
                  costBasis: 30_000,
                  unrealizedPnl: 20_000,
                  asOfDate: AS_OF,
                },
              ],
              activities: [],
            },
          ],
          fxRates: [],
        },
      })

      const res = await caller.insights.list({ asOfDate: AS_OF })
      const byKey = new Map(res.active.map((i) => [i.key, i]))

      expect(byKey.has('pension.management_fees')).toBe(true)
      expect(byKey.has('equity.section_102_and_concentration')).toBe(true)
      expect(byKey.has('wealth.idle_checking_cash')).toBe(true)
      expect(byKey.has('wealth.hidden_tax_and_fx')).toBe(true)

      const pensionFee = byKey.get('pension.management_fees')!
      expect(pensionFee.headlineHe).toContain('₪3,275')
      expect(pensionFee.headlineHe).toContain('₪1,275')
      expect(pensionFee.headlineHe).toContain('קופה אחת לא פעילה')

      const equity = byKey.get('equity.section_102_and_concentration')!
      expect(equity.headlineHe).toContain('45 ימים')
      expect(equity.headlineHe).toContain('ACME')
      expect(equity.severity).toBe('attention')

      const idle = byKey.get('wealth.idle_checking_cash')!
      expect(idle.headlineHe).toContain('₪80,000')
      // Verify "mathematical mirror, not advisor" rule: no investment product push
      expect(idle.headlineHe).not.toContain('כספית')
      expect(idle.summaryHe).not.toContain('כספית')

      const taxFx = byKey.get('wealth.hidden_tax_and_fx')!
      expect(taxFx.headlineHe).toContain('מס עתידי משוער')
      expect(taxFx.headlineHe).toContain('צמוד לדולר')
      expect(taxFx.summaryHe).toContain('10 אג׳')
    } finally {
      backend.close()
    }
  })

  it('persists dismissals by fingerprint, allows manual restore, and auto-resurfaces on material change', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const caller = backend.createCaller()

      ingestBank(backend, {
        batchId: 'dismiss-bank-001',
        balance: 90_000,
      })
      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 30_000,
      })

      const initial = await caller.insights.list({ asOfDate: AS_OF })
      const idle = initial.active.find(
        (i) => i.key === 'wealth.idle_checking_cash',
      )!
      expect(idle).toBeDefined()

      const commitDomains: Array<ReadonlyArray<string> | undefined> = []
      const unsub = backend.backendDb.onCommit((event) => {
        commitDomains.push(event.domains)
      })

      await caller.insights.dismiss({
        insightKey: idle.key,
        fingerprint: idle.fingerprint,
      })
      unsub()

      expect(commitDomains).toEqual([['insights']])

      // Same state -> moves from active to dismissed
      const afterDismiss = await caller.insights.list({ asOfDate: AS_OF })
      expect(
        afterDismiss.active.some((i) => i.key === 'wealth.idle_checking_cash'),
      ).toBe(false)
      const dismissedItem = afterDismiss.dismissed.find(
        (i) => i.key === 'wealth.idle_checking_cash',
      )
      expect(dismissedItem?.dismissed).toBe(true)
      expect(dismissedItem?.dismissedAt).toBeGreaterThan(0)

      // Trivial ₪500 balance change -> stays dismissed (same ₪5,000 fingerprint bucket)
      ingestBank(backend, {
        batchId: 'dismiss-bank-002',
        balance: 90_500,
      })
      const afterJitter = await caller.insights.list({ asOfDate: AS_OF })
      expect(
        afterJitter.active.some((i) => i.key === 'wealth.idle_checking_cash'),
      ).toBe(false)

      // Material +₪20,000 balance jump -> fingerprint changes -> auto-resurfaces!
      ingestBank(backend, {
        batchId: 'dismiss-bank-003',
        balance: 110_000,
      })
      const afterMaterialChange = await caller.insights.list({
        asOfDate: AS_OF,
      })
      const resurfaced = afterMaterialChange.active.find(
        (i) => i.key === 'wealth.idle_checking_cash',
      )
      expect(resurfaced).toBeDefined()
      expect(resurfaced?.dismissed).toBe(false)

      // Dismiss again, then restore via restore mutation
      await caller.insights.dismiss({
        insightKey: resurfaced!.key,
        fingerprint: resurfaced!.fingerprint,
      })
      expect(
        (await caller.insights.list({ asOfDate: AS_OF })).dismissed.length,
      ).toBe(1)

      await caller.insights.restore({
        insightKey: resurfaced!.key,
      })
      const afterRestore = await caller.insights.list({ asOfDate: AS_OF })
      expect(afterRestore.dismissed.length).toBe(0)
      expect(
        afterRestore.active.some((i) => i.key === 'wealth.idle_checking_cash'),
      ).toBe(true)
    } finally {
      backend.close()
    }
  })
})
