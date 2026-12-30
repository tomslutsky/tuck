import { describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  getNetWealthBreakdown,
  getPlanningProfile,
  getPortfolioOverview,
  ingestRawBankPayload,
  persistBrokerageBatch,
  persistPensionPayload,
  simulateTax,
  storeGlobalBoiRates,
  storeSymbolPrices,
  updateCashflowSettings,
  updatePlanningProfile,
  upsertCashflowEarmark,
  upsertEquityGrant,
} from './index.ts'

describe('Net-of-tax wealth & planning profile (Slice A)', () => {
  it('returns default planning profile and persists updates', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const initial = backend.runQuery(getPlanningProfile)
      expect(initial.marginalTaxRatePct).toBe(47)
      expect(initial.includeSurtax).toBe(false)
      expect(initial.capitalGainsTaxRatePct).toBe(25)
      expect(initial.gemelEffectiveTaxRatePct).toBe(10)
      expect(initial.currentMonthlyRent).toBeNull()

      const updated = backend.runMutation(updatePlanningProfile, {
        marginalTaxRatePct: 47,
        includeSurtax: true,
        capitalGainsTaxRatePct: 25,
        gemelEffectiveTaxRatePct: 12,
        currentMonthlyRent: 6700,
      })
      expect(updated.includeSurtax).toBe(true)
      expect(updated.gemelEffectiveTaxRatePct).toBe(12)
      expect(updated.currentMonthlyRent).toBe(6700)

      const reloaded = backend.runQuery(getPlanningProfile)
      expect(reloaded.includeSurtax).toBe(true)
      expect(reloaded.currentMonthlyRent).toBe(6700)
    } finally {
      backend.close()
    }
  })

  it('computes Israeli Section 102 RSU tax, already-withheld RSUs, IBKR loss offsetting, bank savings, and pension buckets', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      // Seed older & newer FX rates to verify newest-first ordering
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.1,
          reportDate: '2025-01-01',
        },
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.5,
          reportDate: '2026-11-15',
        },
      ])
      backend.runMutation(storeSymbolPrices, [
        {
          symbol: 'ACME',
          price: 120,
          currency: 'USD',
          reportDate: '2025-01-01',
        },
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

      // Verify getPortfolioOverview returns newest FX & Yahoo quote first
      const portfolio = backend.runQuery(getPortfolioOverview)
      expect(portfolio.fxRates[0]?.rate).toBe(3.5)
      expect(
        portfolio.symbolPrices.find((q) => q.symbol === 'ACME')?.price,
      ).toBe(200)

      // Seed checking (50,000 ILS) + bank savings (30,000 ILS)
      backend.runMutation(ingestRawBankPayload, {
        transport: 'local-collector',
        rawPayload: {
          batchId: 'tax-test-bank-001',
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
              accountNumber: '100-1',
              currency: 'ILS',
              balance: 50000,
              txns: [],
            },
            {
              accountNumber: '100-SAV',
              currency: 'ILS',
              balance: 30000,
              savingsAccount: true,
              txns: [],
            },
          ],
        },
      })

      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 20000,
      })
      backend.runMutation(upsertCashflowEarmark, {
        name: 'ביטוח שנתי',
        monthlyContribution: 0,
        initialBalance: 5000,
        startMonth: '2026-11',
      })

      // Seed IBKR brokerage: $1,000 cash + 100 VWRA (cost $10,000, live $15,000 => +$5,000 gain)
      // + 100 LOSER (cost $4,000, market $3,000 => -$1,000 loss) => net portfolio gain = $4,000 = 14,000 ILS => 25% tax = 3,500 ILS
      backend.runMutation(persistBrokerageBatch, {
        batchId: 'tax-test-ibkr-001',
        payloadHash: 'hash-ibkr-001',
        transport: 'batch-import',
        source: {
          collector: 'test',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: 'fixture',
        },
        scrapedAt: '2026-11-15T10:00:00.000Z',
        payload: {
          provider: 'ibkr',
          coverageStart: '2026-11-01',
          coverageEnd: '2026-11-15',
          accounts: [
            {
              accountNumber: 'U123456',
              baseCurrency: 'USD',
              navInBase: 19000,
              navDate: '2026-11-15',
              cashBalances: [
                {
                  currency: 'USD',
                  endingCash: 1000,
                  asOfDate: '2026-11-15',
                },
              ],
              positions: [
                {
                  symbol: 'VWRA',
                  currency: 'USD',
                  quantity: 100,
                  marketValue: 14000, // older IBKR mark; live Yahoo is $150 -> $15,000
                  costBasis: 10000,
                  asOfDate: '2026-11-15',
                  restrictionStatus: 'sellable',
                },
                {
                  symbol: 'LOSER',
                  currency: 'USD',
                  quantity: 100,
                  marketValue: 3000,
                  costBasis: 4000,
                  asOfDate: '2026-11-15',
                  restrictionStatus: 'sellable',
                },
              ],
              activities: [],
            },
          ],
          fxRates: [],
        },
      })

      // Grant 1: Post-lockup Section 102 RSU — 10 shares held, grantPrice $100, live $200, FX 3.5
      // Ordinary: 10 * $100 * 47% = $470; CapGain: 10 * $100 * 25% = $250 => Total tax $720 = 2,520 ILS
      // Gross = $2,000 = 7,000 ILS; Net = 4,480 ILS
      backend.runMutation(upsertEquityGrant, {
        provider: 'schwab',
        grantId: 'RSU-102-RELEASED',
        employerSymbol: 'ACME',
        grantType: 'rsu',
        grantDate: '2023-01-01',
        totalShares: 20,
        vestedShares: 10,
        unvestedShares: 10,
        soldShares: 0,
        grantPrice: 100,
        grantPriceCurrency: 'USD',
        section102LockupDate: '2025-01-01',
      })

      // Grant 2: Locked Section 102 RSU — 10 shares held, grantPrice $100, lockup 2028-01-01
      // Post-102 tax = $720 (2,520 ILS), post-102 net = 4,480 ILS
      // Early-sale tax = $2,000 * 47% = $940 (3,290 ILS), early-sale net = 3,710 ILS, penalty = 770 ILS
      backend.runMutation(upsertEquityGrant, {
        provider: 'schwab',
        grantId: 'RSU-102-LOCKED',
        employerSymbol: 'ACME',
        grantType: 'rsu',
        grantDate: '2026-01-01',
        totalShares: 10,
        vestedShares: 10,
        unvestedShares: 0,
        soldShares: 0,
        grantPrice: 100,
        grantPriceCurrency: 'USD',
        section102LockupDate: '2028-01-01',
      })

      // Grant 3: Already-withheld non-102 RSU — 10 net shares held, fmvAtVest $160, live $200
      // Only post-vest gain ($40 * 10 = $400) taxed at 25% = $100 = 350 ILS; Net = 6,650 ILS
      backend.runMutation(upsertEquityGrant, {
        provider: 'schwab',
        grantId: 'RSU-WITHHELD',
        employerSymbol: 'ACME',
        grantType: 'rsu',
        totalShares: 20,
        vestedShares: 10,
        unvestedShares: 0,
        soldShares: 0,
        tranches: [
          {
            grantId: 'RSU-WITHHELD',
            vestDate: '2026-05-01',
            shares: 20,
            status: 'vested',
            fmvAtVest: 160,
            currency: 'USD',
            taxWithheldShares: 10,
            netSharesDelivered: 10,
          },
        ],
      })

      // Seed Pension / Hishtalmut / Gemel
      backend.runMutation(persistPensionPayload, {
        payload: {
          provider: 'masleka',
          asOfDate: '2026-11-01',
          accounts: [
            {
              accountKey: 'HISHTALMUT-LIQUID',
              providerCode: '1',
              providerName: 'אלטשולר',
              productType: 'hishtalmut',
              wealthBucket: 'accessible',
              policyNumber: 'H-1',
              planName: 'קרן השתלמות נזילה',
              status: 'active',
              asOfDate: '2026-11-01',
              liquidityDate: '2025-06-01',
              balance: 100000,
              currency: 'ILS',
              tracks: [],
            },
            {
              accountKey: 'HISHTALMUT-LOCKED',
              providerCode: '1',
              providerName: 'אלטשולר',
              productType: 'hishtalmut',
              wealthBucket: 'locked_medium_term',
              policyNumber: 'H-2',
              planName: 'קרן השתלמות חסומה',
              status: 'active',
              asOfDate: '2026-11-01',
              liquidityDate: '2028-06-01',
              balance: 40000,
              currency: 'ILS',
              tracks: [],
            },
            {
              accountKey: 'GEMEL-1',
              providerCode: '1',
              providerName: 'מגדל',
              productType: 'gemel_lehashkaa',
              wealthBucket: 'accessible',
              policyNumber: 'G-1',
              planName: 'גמל להשקעה',
              status: 'active',
              asOfDate: '2026-11-01',
              balance: 50000,
              currency: 'ILS',
              tracks: [],
            },
            {
              accountKey: 'PENSION-1',
              providerCode: '1',
              providerName: 'מגדל',
              productType: 'pension',
              wealthBucket: 'retirement',
              policyNumber: 'P-1',
              planName: 'פנסיה מקיפה',
              status: 'active',
              asOfDate: '2026-11-01',
              balance: 300000,
              currency: 'ILS',
              tracks: [],
            },
          ],
        },
      })

      const wealth = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })

      // Bank
      expect(wealth.bank.checkingGrossIls).toBe(50000)
      expect(wealth.bank.bankSavingsIls).toBe(30000)
      expect(wealth.bank.emergencyFloorIls).toBe(20000)
      expect(wealth.bank.lockedEarmarksIls).toBe(5000)
      expect(wealth.bank.freeCheckingIls).toBe(25000)
      expect(wealth.bank.accessibleNetIls).toBe(55000)

      // Brokerage (cash $1k + VWRA $15k + LOSER $3k = $19k * 3.5 = 66,500 ILS; net gain $4k * 3.5 = 14,000; tax 3,500)
      expect(wealth.brokerage.grossIls).toBe(66500)
      expect(wealth.brokerage.netUnrealizedGainIls).toBe(14000)
      expect(wealth.brokerage.estimatedTaxIls).toBe(3500)
      expect(wealth.brokerage.netIls).toBe(63000)

      // Equity
      expect(wealth.equity.vestedReleasedGrossIls).toBe(14000) // Grant 1 + Grant 3
      expect(wealth.equity.vestedReleasedTaxIls).toBe(2870) // 2520 + 350
      expect(wealth.equity.vestedReleasedNetIls).toBe(11130) // 4480 + 6650
      expect(wealth.equity.vestedLocked102GrossIls).toBe(7000) // Grant 2
      expect(wealth.equity.vestedLocked102PostLockupNetIls).toBe(4480)
      expect(wealth.equity.vestedLocked102EarlySaleNetIls).toBe(3710)
      expect(wealth.equity.unvestedSharesExcluded).toBe(10)
      expect(wealth.equity.next102ReleaseDate).toBe('2028-01-01')

      // Pension
      expect(wealth.pension.hishtalmutAccessibleIls).toBe(100000)
      expect(wealth.pension.hishtalmutLockedIls).toBe(40000)
      expect(wealth.pension.nextHishtalmutUnlockDate).toBe('2028-06-01')
      expect(wealth.pension.gemelGrossIls).toBe(50000)
      expect(wealth.pension.gemelEstimatedTaxIls).toBe(5000)
      expect(wealth.pension.gemelNetIls).toBe(45000)
      expect(wealth.pension.retirementGrossIls).toBe(300000)

      // Totals sanity: net <= gross on both scopes
      expect(wealth.totals.netExcludingEquityIls).toBeLessThanOrEqual(
        wealth.totals.grossExcludingEquityIls,
      )
      expect(wealth.totals.netTotalIls).toBeLessThanOrEqual(
        wealth.totals.grossTotalIls,
      )
      expect(wealth.totals.freeAccessibleNetIls).toBe(
        55000 + 63000 + 11130 + 100000 + 45000,
      )

      // Surtax toggle (Amendment 277: +3% ordinary, +5% capital gains on both RSUs & IBKR)
      backend.runMutation(updatePlanningProfile, { includeSurtax: true })
      const withSurtax = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })
      expect(withSurtax.effectiveRates.ordinaryTaxRatePct).toBe(50)
      expect(withSurtax.effectiveRates.capitalGainsTaxRatePct).toBe(30)
      expect(withSurtax.brokerage.estimatedTaxIls).toBe(4200) // 14,000 * 30%

      // Stress shock: -10% USD/ILS and -30% employer stock
      const shocked = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
        usdIlsShockPct: -10,
        employerStockShockPct: -30,
      })
      expect(shocked.fxRatesToIls.USD?.rate).toBeCloseTo(3.15, 2)
      expect(shocked.equity.totalVestedGrossIls).toBeLessThan(
        withSurtax.equity.totalVestedGrossIls,
      )
    } finally {
      backend.close()
    }
  })

  it('converts Section 102 ILS grant prices into USD quote currency and honors asOfDate for upcoming card debits', () => {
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
      // Also store a Yahoo symbol quote for a ticker with toCurrency ILS to confirm cashflow FX ignores yahoo rows
      backend.runMutation(storeSymbolPrices, [
        {
          symbol: 'ACME',
          price: 200,
          currency: 'USD',
          reportDate: '2026-11-15',
        },
        {
          symbol: 'USD',
          price: 999,
          currency: 'ILS',
          reportDate: '2026-12-20',
        },
      ])

      // Seed checking balance + historical future debit on 2026-11-20 (before wall-clock today, after asOfDate 2026-11-15)
      backend.runMutation(ingestRawBankPayload, {
        transport: 'local-collector',
        rawPayload: {
          batchId: 'tax-asof-bank-001',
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
              accountNumber: '100-1',
              currency: 'ILS',
              balance: 40000,
              txns: [],
            },
          ],
          futureDebits: [
            {
              amount: 1000,
              amountCurrency: 'USD',
              chargeDate: '2026-11-20',
            },
          ],
        },
      })

      // Grant with ILS grant price = 350 ILS (= $100 USD at 3.5 USD/ILS) vs $200 USD live quote.
      // 10 shares: ordinary = 10 * $100 * 47% = $470; cap gains = 10 * $100 * 25% = $250 => total tax $720 = 2,520 ILS; net = 4,480 ILS.
      backend.runMutation(upsertEquityGrant, {
        provider: 'trustee',
        grantId: 'RSU-102-ILS-BASIS',
        employerSymbol: 'ACME',
        grantType: 'rsu',
        grantDate: '2023-01-01',
        totalShares: 10,
        vestedShares: 10,
        unvestedShares: 0,
        soldShares: 0,
        grantPrice: 350,
        grantPriceCurrency: 'ILS',
        section102LockupDate: '2025-01-01',
      })

      const wealth = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })

      // Historical asOfDate sees the 2026-11-20 $1,000 debit converted at BOI 3.5 (NOT Yahoo 999)
      expect(wealth.bank.upcomingCardDebitsIls).toBe(3500)
      expect(wealth.bank.netCheckingIls).toBe(36500)

      // Section 102 ILS grant price converted accurately to $100 USD before comparing with $200 USD quote
      expect(wealth.equity.grants).toHaveLength(1)
      expect(wealth.equity.grants[0]?.taxMethod).toBe('section_102')
      expect(wealth.equity.grants[0]?.grossIls).toBe(7000)
      expect(wealth.equity.grants[0]?.estimatedTaxIls).toBe(2520)
      expect(wealth.equity.grants[0]?.netIls).toBe(4480)
    } finally {
      backend.close()
    }
  })

  it('uses Israeli progressive tax engine for salary-backed net wealth and planning.simulateTax tRPC endpoint', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const initial = backend.runQuery(getPlanningProfile)
      expect(initial.annualGrossSalaryIls).toBeNull()
      expect(initial.taxCreditPoints).toBe(2.25)
      expect(initial.taxYear).toBe(2026)

      // Persist salary-backed tax profile: ₪650,000/yr (above NI cap, ₪71,560 below surtax threshold)
      const updated = backend.runMutation(updatePlanningProfile, {
        annualGrossSalaryIls: 650000,
        taxCreditPoints: 2.25,
        taxYear: 2026,
      })
      expect(updated.annualGrossSalaryIls).toBe(650000)
      expect(updated.taxCreditPoints).toBe(2.25)
      expect(updated.taxYear).toBe(2026)

      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 4.0,
          reportDate: '2026-11-15',
        },
      ])

      // Brokerage unrealized gain = $25,000 * 4.0 = ₪100,000
      // With ₪650,000 salary, only ₪28,440 crosses ₪721,560 surtax threshold:
      // Base CG tax = ₪100,000 * 25% = ₪25,000
      // Surtax = ₪28,440 * 5% = ₪1,422
      // Total brokerage tax = ₪26,422
      backend.runMutation(persistBrokerageBatch, {
        batchId: 'tax-salary-ibkr-001',
        payloadHash: 'hash-salary-ibkr-001',
        transport: 'batch-import',
        source: {
          collector: 'test',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: 'fixture',
        },
        scrapedAt: '2026-11-15T10:00:00.000Z',
        payload: {
          provider: 'ibkr',
          coverageStart: '2026-11-01',
          coverageEnd: '2026-11-15',
          accounts: [
            {
              accountNumber: 'U999999',
              baseCurrency: 'USD',
              navInBase: 50000,
              navDate: '2026-11-15',
              cashBalances: [],
              positions: [
                {
                  symbol: 'VWRA',
                  currency: 'USD',
                  quantity: 100,
                  marketValue: 50000,
                  costBasis: 25000,
                  asOfDate: '2026-11-15',
                  restrictionStatus: 'sellable',
                },
              ],
              activities: [],
            },
          ],
          fxRates: [],
        },
      })

      const wealth = backend.runQuery(getNetWealthBreakdown, {
        asOfDate: '2026-11-15',
      })
      expect(wealth.effectiveRates.ordinaryTaxRatePct).toBe(47)
      expect(wealth.effectiveRates.capitalGainsTaxRatePct).toBe(25)
      expect(wealth.brokerage.netUnrealizedGainIls).toBe(100000)
      expect(wealth.brokerage.estimatedTaxIls).toBe(25853.2)

      // Direct query defaults baseAnnualGrossIls & creditPoints from planning_profile
      const directSim = backend.runQuery(simulateTax, {
        ordinaryIncomeDeltaIls: 50000,
        capitalGainsDeltaIls: 150000,
      })
      expect(directSim.baseAnnualGrossIls).toBe(650000)
      expect(directSim.creditPoints).toBe(2.25)
      expect(directSim.twoYearSplitComparison.taxSavedIls).toBe(2146.8)

      // tRPC endpoint planning.simulateTax works identically
      const caller = backend.createCaller()
      const rpcSim = await caller.planning.simulateTax({
        ordinaryIncomeDeltaIls: 50000,
        capitalGainsDeltaIls: 150000,
      })
      expect(rpcSim.totalIncrementalTaxIls).toBe(
        directSim.totalIncrementalTaxIls,
      )
      expect(rpcSim.twoYearSplitComparison.taxSavedIls).toBe(2146.8)
    } finally {
      backend.close()
    }
  })
})
