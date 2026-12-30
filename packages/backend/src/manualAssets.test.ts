import { describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  deleteManualAsset,
  getNetWealthBreakdown,
  ingestRawBankPayload,
  listManualAssets,
  storeGlobalBoiRates,
  upsertManualAsset,
} from './index.ts'

describe('Manual assets & liabilities', () => {
  it('supports create, update, list, delete and validates input', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const initial = backend.runQuery(listManualAssets)
      expect(initial.items).toEqual([])
      expect(initial.summary).toEqual({
        totalAssetsIls: 0,
        totalLiabilitiesIls: 0,
        netManualIls: 0,
        excludedCount: 0,
        missingCurrencies: [],
      })

      const createdHome = backend.runMutation(upsertManualAsset, {
        name: 'דירת מגורים (דוגמה)',
        kind: 'real_estate',
        amount: 2_400_000,
        currency: 'ILS',
        notes: 'הערכת שמאי לדוגמה',
      })
      expect(createdHome.side).toBe('asset')
      expect(createdHome.amountMinor).toBe(240_000_000)
      expect(createdHome.includeInNetWorth).toBe(true)

      const createdMortgage = backend.runMutation(upsertManualAsset, {
        name: 'משכנתא בנק דוגמה',
        kind: 'mortgage',
        amount: 1_100_000,
        currency: 'ILS',
      })
      expect(createdMortgage.side).toBe('liability')
      expect(createdMortgage.amountMinor).toBe(110_000_000)

      const listed = backend.runQuery(listManualAssets)
      expect(listed.items).toHaveLength(2)
      expect(listed.summary.totalAssetsIls).toBe(2_400_000)
      expect(listed.summary.totalLiabilitiesIls).toBe(1_100_000)
      expect(listed.summary.netManualIls).toBe(1_300_000)

      // Update amount & notes
      const updatedHome = backend.runMutation(upsertManualAsset, {
        id: createdHome.id,
        name: 'דירת מגורים מעודכנת',
        kind: 'real_estate',
        amount: 2_500_000,
        currency: 'ILS',
        notes: null,
      })
      expect(updatedHome.id).toBe(createdHome.id)
      expect(updatedHome.amount).toBe(2_500_000)
      expect(updatedHome.notes).toBeNull()

      // Rejects non-positive amount and mismatched side
      expect(() =>
        backend.runMutation(upsertManualAsset, {
          name: 'סכום אפס',
          kind: 'vehicle',
          amount: 0,
        }),
      ).toThrow()

      expect(() =>
        backend.runMutation(upsertManualAsset, {
          name: 'סיווג שגוי',
          kind: 'mortgage',
          side: 'asset',
          amount: 100_000,
        }),
      ).toThrow()

      // Verify tRPC router endpoints
      const caller = backend.createCaller()
      const viaRouter = await caller.ledger.listManualAssets()
      expect(viaRouter.items).toHaveLength(2)
      expect(viaRouter.summary.netManualIls).toBe(1_400_000)

      const delResult = await caller.ledger.deleteManualAsset({
        id: createdMortgage.id,
      })
      expect(delResult).toEqual({ id: createdMortgage.id, deleted: true })

      const afterDelete = backend.runQuery(listManualAssets)
      expect(afterDelete.items).toHaveLength(1)
      expect(afterDelete.summary.totalLiabilitiesIls).toBe(0)
      expect(afterDelete.summary.netManualIls).toBe(2_500_000)

      const missingDel = backend.runMutation(deleteManualAsset, {
        id: 'non-existent-id',
      })
      expect(missingDel.deleted).toBe(false)
    } finally {
      backend.close()
    }
  })

  it('converts USD/EUR items to ILS using BOI FX rates and tracks missing currencies', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.6,
          reportDate: '2026-11-15',
        },
      ])

      backend.runMutation(upsertManualAsset, {
        name: 'פיקדון דולרי',
        kind: 'other_asset',
        amount: 20_000,
        currency: 'USD',
      })
      backend.runMutation(upsertManualAsset, {
        name: 'הלוואה דולרית',
        kind: 'loan',
        amount: 5_000,
        currency: 'USD',
      })
      backend.runMutation(upsertManualAsset, {
        name: 'רכב באירו (ללא שער)',
        kind: 'vehicle',
        amount: 10_000,
        currency: 'EUR',
      })

      const listed = backend.runQuery(listManualAssets, {
        asOfDate: '2026-11-15',
      })
      expect(listed.summary.totalAssetsIls).toBe(72_000)
      expect(listed.summary.totalLiabilitiesIls).toBe(18_000)
      expect(listed.summary.netManualIls).toBe(54_000)
      expect(listed.summary.missingCurrencies).toEqual(['EUR'])

      const eurItem = listed.items.find((i) => i.currency === 'EUR')
      expect(eurItem?.amountIls).toBeNull()
      expect(eurItem?.fxRate).toBeNull()

      const usdAsset = listed.items.find(
        (i) => i.currency === 'USD' && i.side === 'asset',
      )
      expect(usdAsset?.amountIls).toBe(72_000)
      expect(usdAsset?.fxRate).toBe(3.6)
      expect(usdAsset?.fxAsOfDate).toBe('2026-11-15')
    } finally {
      backend.close()
    }
  })

  it('respects includeInNetWorth toggle and integrates into getNetWealthBreakdown without affecting liquid wealth', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.5,
          reportDate: '2026-11-15',
        },
      ])

      // Seed checking balance of 100,000 ILS
      backend.runMutation(ingestRawBankPayload, {
        transport: 'local-collector',
        rawPayload: {
          batchId: 'manual-assets-bank-001',
          source: {
            collector: 'test',
            collectorVersion: '1.0.0',
            provider: 'hapoalim',
            mode: 'fixture',
          },
          coverage: {
            startDate: '2026-11-01',
            scrapedAt: '2026-11-15T10:00:00.000Z',
            combineInstallments: false,
          },
          accounts: [
            {
              accountNumber: '200-1',
              currency: 'ILS',
              balance: 100_000,
              txns: [],
            },
          ],
        },
      })

      // Baseline with 0 manual assets
      const baseline = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })
      expect(baseline.manual).toEqual({
        assetsIls: 0,
        liabilitiesIls: 0,
        netIls: 0,
        items: [],
      })
      expect(baseline.totals.grossTotalIls).toBe(100_000)
      expect(baseline.totals.netTotalIls).toBe(100_000)
      expect(baseline.totals.accessibleGrossIls).toBe(100_000)
      expect(baseline.totals.accessibleNetIls).toBe(100_000)
      expect(baseline.totals.freeAccessibleNetIls).toBe(100_000)

      // Add real estate (2,500,000 ILS), mortgage (1,200,000 ILS), USD loan ($10,000 = 35,000 ILS),
      // and an excluded vehicle (120,000 ILS)
      backend.runMutation(upsertManualAsset, {
        name: 'דירת מגורים',
        kind: 'real_estate',
        amount: 2_500_000,
        currency: 'ILS',
        includeInNetWorth: true,
      })
      backend.runMutation(upsertManualAsset, {
        name: 'משכנתא',
        kind: 'mortgage',
        amount: 1_200_000,
        currency: 'ILS',
        includeInNetWorth: true,
      })
      backend.runMutation(upsertManualAsset, {
        name: 'הלוואה בדולרים',
        kind: 'loan',
        amount: 10_000,
        currency: 'USD',
        includeInNetWorth: true,
      })
      const excludedCar = backend.runMutation(upsertManualAsset, {
        name: 'רכב (מעקב בלבד)',
        kind: 'vehicle',
        amount: 120_000,
        currency: 'ILS',
        includeInNetWorth: false,
      })

      const listed = backend.runQuery(listManualAssets, {
        asOfDate: '2026-11-15',
      })
      expect(listed.items).toHaveLength(4)
      expect(listed.summary.excludedCount).toBe(1)
      expect(listed.summary.totalAssetsIls).toBe(2_500_000)
      expect(listed.summary.totalLiabilitiesIls).toBe(1_235_000)
      expect(listed.summary.netManualIls).toBe(1_265_000)

      const withManual = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })
      expect(withManual.manual.assetsIls).toBe(2_500_000)
      expect(withManual.manual.liabilitiesIls).toBe(1_235_000)
      expect(withManual.manual.netIls).toBe(1_265_000)
      expect(withManual.manual.items).toHaveLength(3)

      // Total net worth includes assets - liabilities (+1,265,000)
      expect(withManual.totals.grossTotalIls).toBe(1_365_000)
      expect(withManual.totals.grossExcludingEquityIls).toBe(1_365_000)
      expect(withManual.totals.netTotalIls).toBe(1_365_000)
      expect(withManual.totals.netExcludingEquityIls).toBe(1_365_000)

      // Liquid / accessible wealth is completely unaffected by manual real estate / mortgage / loans
      expect(withManual.totals.accessibleGrossIls).toBe(
        baseline.totals.accessibleGrossIls,
      )
      expect(withManual.totals.accessibleNetIls).toBe(
        baseline.totals.accessibleNetIls,
      )
      expect(withManual.totals.freeAccessibleNetIls).toBe(
        baseline.totals.freeAccessibleNetIls,
      )

      // Toggling includeInNetWorth to true includes the vehicle in net worth
      backend.runMutation(upsertManualAsset, {
        id: excludedCar.id,
        name: excludedCar.name,
        kind: excludedCar.kind,
        amount: excludedCar.amount,
        currency: excludedCar.currency,
        includeInNetWorth: true,
      })

      const afterToggle = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })
      expect(afterToggle.manual.assetsIls).toBe(2_620_000)
      expect(afterToggle.manual.netIls).toBe(1_385_000)
      expect(afterToggle.totals.netTotalIls).toBe(1_485_000)
      expect(afterToggle.totals.accessibleNetIls).toBe(100_000)

      // FX shock applies to USD manual liability
      const shocked = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
        usdIlsShockPct: 10,
      })
      // USD rate 3.5 -> 3.85 => $10,000 loan = 38,500 ILS (3,500 ILS more liability)
      expect(shocked.manual.liabilitiesIls).toBe(1_238_500)
      expect(shocked.totals.netTotalIls).toBe(1_481_500)
    } finally {
      backend.close()
    }
  })
})
