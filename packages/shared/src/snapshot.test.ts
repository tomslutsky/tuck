import { describe, expect, it } from 'vitest'
import {
  FAMFIN_SNAPSHOT_SCHEMA,
  parseFamfinSnapshot,
  safeParseFamfinSnapshot,
} from './snapshot.ts'
import type { FamfinSnapshot } from './snapshot.ts'

function createValidSnapshot(): FamfinSnapshot {
  return {
    schema: FAMFIN_SNAPSHOT_SCHEMA,
    generatedAt: '2026-12-29T12:00:00.000Z',
    overview: {
      asOfIso: '2026-12-29T12:00:00.000Z',
      fxRatesToIls: {
        ILS: { rate: 1, asOfDate: '2026-12-29' },
        USD: { rate: 3.65, asOfDate: '2026-12-29' },
      },
      netWorthIls: {
        bankAndCashIls: 42000,
        brokerageCashIls: 5000,
        brokeragePositionsIls: 95000,
        vestedEquityIls: 30000,
        pensionAccessibleIls: 60000,
        pensionLockedMediumTermIls: 25000,
        pensionRetirementIls: 180000,
        totalIls: 437000,
        unvestedEquitySharesExcluded: 80,
      },
      accountCounts: {
        bankAndCard: 2,
        brokerage: 1,
        equityGrants: 1,
        pension: 2,
      },
      syncFreshness: {
        bankAndCardProviders: [
          {
            provider: 'hapoalim',
            lastSyncAt: '2026-12-29T08:00:00.000Z',
            latestCoveredDate: '2026-12-28',
          },
        ],
        pensionAsOfDate: '2026-11-30',
        recentBatchCount: 3,
      },
      caveats: ['Unvested employee shares (80) are excluded from net worth.'],
    },
    netWealth: {
      asOfDate: '2026-12-29',
      profile: {
        marginalTaxRatePct: 47,
        includeSurtax: false,
        capitalGainsTaxRatePct: 25,
        gemelEffectiveTaxRatePct: 10,
        currentMonthlyRent: 6800,
        updatedAt: 1735473600000,
      },
      effectiveRates: {
        ordinaryTaxRatePct: 47,
        capitalGainsTaxRatePct: 25,
        gemelEffectiveTaxRatePct: 10,
      },
      fxRatesToIls: {
        ILS: { rate: 1, asOfDate: '2026-12-29' },
        USD: { rate: 3.65, asOfDate: '2026-12-29' },
      },
      bank: {
        checkingGrossIls: 42000,
        bankSavingsIls: 0,
        upcomingCardDebitsIls: 4500,
        netCheckingIls: 37500,
        emergencyFloorIls: 15000,
        lockedEarmarksIls: 3200,
        freeCheckingIls: 19300,
        totalNetIls: 37500,
        accessibleNetIls: 37500,
      },
      brokerage: {
        cashIls: 5000,
        positionsGrossIls: 95000,
        grossIls: 100000,
        netUnrealizedGainIls: 20000,
        estimatedTaxIls: 5000,
        netIls: 95000,
        missingCostBasisCount: 0,
        positions: [
          {
            provider: 'ibkr',
            accountAlias: 'brokerage #1',
            symbol: 'VWRA',
            currency: 'USD',
            quantity: 200,
            grossIls: 95000,
            costBasisIls: 75000,
            unrealizedPnlIls: 20000,
            indicativeTaxIls: 5000,
          },
        ],
      },
      equity: {
        vestedReleasedGrossIls: 30000,
        vestedReleasedTaxIls: 9000,
        vestedReleasedNetIls: 21000,
        vestedLocked102GrossIls: 0,
        vestedLocked102PostLockupTaxIls: 0,
        vestedLocked102PostLockupNetIls: 0,
        vestedLocked102EarlySaleNetIls: 0,
        totalVestedGrossIls: 30000,
        totalVestedEstimatedTaxIls: 9000,
        totalVestedNetIls: 21000,
        unvestedSharesExcluded: 80,
        next102ReleaseDate: null,
        grants: [
          {
            provider: 'schwab',
            grantAlias: 'grant #1',
            employerSymbol: 'ACME',
            grantType: 'rsu',
            grantDate: '2024-06-01',
            heldVestedShares: 40,
            unvestedShares: 80,
            quotePrice: 205.48,
            quoteCurrency: 'USD',
            grantPrice: 120,
            grantPriceCurrency: 'USD',
            effectiveLockupDate: '2026-06-01',
            isReleased102: true,
            taxMethod: 'section_102',
            grossIls: 30000,
            estimatedTaxIls: 9000,
            netIls: 21000,
            earlySaleNetIls: null,
            earlySalePenaltyIls: null,
          },
        ],
      },
      pension: {
        hishtalmutAccessibleIls: 60000,
        hishtalmutLockedIls: 25000,
        nextHishtalmutUnlockDate: '2028-09-01',
        gemelGrossIls: 0,
        gemelEstimatedTaxIls: 0,
        gemelNetIls: 0,
        retirementGrossIls: 180000,
        accessibleGrossIls: 60000,
        accessibleNetIls: 60000,
        lockedMediumTermNetIls: 25000,
        totalGrossIls: 265000,
        totalNetIls: 265000,
        accounts: [
          {
            policyAlias: 'policy #1',
            providerName: 'מיטב',
            planName: 'קרן השתלמות כללית',
            productType: 'hishtalmut',
            wealthBucket: 'accessible',
            liquidityDate: '2025-01-01',
            grossIls: 60000,
            estimatedTaxIls: 0,
            netIls: 60000,
          },
        ],
      },
      totals: {
        grossTotalIls: 432500,
        grossExcludingEquityIls: 402500,
        estimatedTaxTotalIls: 14000,
        netTotalIls: 418500,
        netExcludingEquityIls: 397500,
        accessibleGrossIls: 227500,
        accessibleNetIls: 213500,
        freeAccessibleNetIls: 195300,
        lockedMediumTermNetIls: 25000,
        retirementGrossIls: 180000,
      },
      caveats: [],
    },
    monthlyCashflows: {
      '2026-12': {
        monthKey: '2026-12',
        income: { actual: 26000, expected: 26000 },
        spending: { operating: 14200, oneOff: 0, total: 14200 },
      },
    },
    accounts: [
      {
        provider: 'hapoalim',
        accountAlias: 'account #1',
        currency: 'ILS',
        balance: 42000,
        accountKind: 'bank',
        lastSuccessfulSyncAt: '2026-12-29T08:00:00.000Z',
      },
    ],
    earmarks: [
      {
        id: 'em-1',
        name: 'ביטוח רכב',
        status: 'active',
        targetAmount: 4800,
        targetDate: '2027-06-01',
        monthlyContribution: 400,
        thisMonthContribution: 400,
        isOverriddenThisMonth: false,
        initialBalance: 2400,
        startMonth: '2026-10',
        accruedBalance: 3200,
        spentThisMonth: 0,
        spentTotal: 0,
      },
    ],
    investmentsAndEquity: {
      brokerageAccounts: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          baseCurrency: 'USD',
          navInBase: 27397,
          navDate: '2026-12-28',
          lastSuccessfulSyncAt: '2026-12-29T08:00:00.000Z',
        },
      ],
      cashBalances: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          currency: 'USD',
          endingCash: 1370,
          asOfDate: '2026-12-28',
        },
      ],
      positions: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          symbol: 'VWRA',
          currency: 'USD',
          quantity: 200,
          marketValue: 26027,
          restrictionStatus: 'unrestricted',
          asOfDate: '2026-12-28',
        },
      ],
      fxRates: [
        {
          provider: 'boi',
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.65,
          reportDate: '2026-12-29',
        },
      ],
      symbolPrices: [
        {
          symbol: 'ACME',
          price: 205.48,
          currency: 'USD',
          reportDate: '2026-12-29',
        },
      ],
      equityGrants: [
        {
          grantRowId: 'grant-row-1',
          provider: 'schwab',
          grantAlias: 'grant #1',
          employerSymbol: 'ACME',
          grantType: 'rsu',
          totalShares: 120,
          vestedShares: 40,
          unvestedShares: 80,
          soldShares: 0,
          heldVestedShares: 40,
          tranches: [
            {
              vestDate: '2026-06-01',
              shares: 40,
              status: 'vested',
            },
          ],
        },
      ],
      equitySummary: {
        vestedUnsoldShares: 40,
        unvestedSharesExcludedFromWealth: 80,
      },
    },
    pensionOverview: {
      accounts: [
        {
          policyAlias: 'policy #1',
          providerName: 'מיטב',
          productType: 'hishtalmut',
          wealthBucket: 'accessible',
          planName: 'קרן השתלמות כללית',
          status: 'active',
          asOfDate: '2026-11-30',
          balance: 60000,
          currency: 'ILS',
          tracks: [{ name: 'מסלול מניות', balance: 60000 }],
        },
      ],
      totals: {
        accessible: 60000,
        lockedMediumTerm: 25000,
        retirement: 180000,
        total: 265000,
      },
      asOfDate: '2026-11-30',
    },
    categoryRules: [
      {
        id: 'rule-1',
        matchKey: 'שופרסל',
        sampleDescription: 'שופרסל דיל',
        category: 'מזון וסופר',
        excluded: false,
      },
    ],
    scenarios: {
      asOfDate: '2026-12-29',
      horizonMonths: 60,
      assumptions: {
        annualRealReturnPct: 4,
        usdIlsShockPct: 0,
        employerStockShockPct: 0,
        includeFutureRsuVesting: false,
        baselineMonthlyIncomeIls: 26000,
        baselineOperatingSpendingIls: 14200,
        baselineEarmarksMonthlyIls: 400,
        baselineMonthlyWealthSurplusIls: 11400,
        baselineCurrentRentIls: 6800,
        expectedSalaryDay: 10,
        emergencyFloorIls: 15000,
        startingSpendableNetIls: 195300,
      },
      baseline: {
        id: 'baseline',
        name: 'להישאר',
        kind: 'baseline',
        createdBy: 'system',
        notes: null,
        params: null,
        monthlyHousingDeltaIls: 0,
        steadyStateMonthlySurplusIls: 11400,
        cashFloor90d: {
          horizonDays: 90,
          horizonEndDate: '2027-03-29',
          startingCheckingIls: 37500,
          emergencyFloorIls: 15000,
          lowestBalanceIls: 31000,
          lowestBalanceDate: '2027-01-09',
          minMarginAboveFloorIls: 16000,
          breachesFloor: false,
        },
        year1LiquidNetIls: 340000,
        year3LiquidNetIls: 650000,
        year5LiquidNetIls: 990000,
        year1DiffVsBaselineIls: 0,
        year3DiffVsBaselineIls: 0,
        year5DiffVsBaselineIls: 0,
        tiedUpDepositIls: 0,
        milestone: null,
        maxRentGuidance: {
          cashFloorMaxExtraMonthlyIls: 5000,
          monthlyBreakEvenMaxExtraMonthlyIls: 11400,
          targetMaxExtraMonthlyIls: null,
          bindingConstraint: 'cash_floor',
          bindingMaxExtraMonthlyIls: 5000,
          bindingMaxAbsoluteRentIls: 11800,
        },
        series: [
          {
            month: '2027-01',
            monthIndex: 1,
            spendableLiquidNetIls: 207000,
            totalLiquidNetIls: 207000,
          },
        ],
      },
      scenarios: [],
      caveats: [],
    },
    transactions: [
      {
        id: 'tx-1',
        date: '2026-12-20T00:00:00.000Z',
        processedDate: '2026-12-21T00:00:00.000Z',
        provider: 'hapoalim',
        accountAlias: 'account #1',
        description: 'שופרסל דיל',
        chargedAmount: -420.5,
        chargedCurrency: 'ILS',
        originalAmount: -420.5,
        originalCurrency: 'ILS',
        status: 'completed',
        type: 'normal',
        category: 'מזון וסופר',
        categorySource: 'rule',
        excluded: false,
        oneOff: false,
        hasEarmark: false,
      },
    ],
  }
}

describe('famfin.snapshot/v1 contract', () => {
  it('accepts a valid sanitized read-only snapshot', () => {
    const valid = createValidSnapshot()
    const parsed = parseFamfinSnapshot(valid)
    expect(parsed.schema).toBe(FAMFIN_SNAPSHOT_SCHEMA)
    expect(parsed.accounts[0]?.accountAlias).toBe('account #1')
    expect(parsed.transactions).toHaveLength(1)
  })

  it('rejects unknown schema versions and malformed payloads', () => {
    const invalidVersion = {
      ...createValidSnapshot(),
      schema: 'famfin.snapshot/v2',
    }
    expect(() => parseFamfinSnapshot(invalidVersion)).toThrow()

    expect(safeParseFamfinSnapshot(null).success).toBe(false)
    expect(safeParseFamfinSnapshot({}).success).toBe(false)
  })

  it('rejects raw account numbers, memos, notes, grantIds, and policyNumbers (privacy hardening)', () => {
    const withRawAccountNumber = createValidSnapshot()
    ;(withRawAccountNumber.accounts[0] as Record<string, unknown>).accountNumber =
      '12-345-678901'
    expect(safeParseFamfinSnapshot(withRawAccountNumber).success).toBe(false)

    const withTxMemo = createValidSnapshot()
    ;(withTxMemo.transactions[0] as Record<string, unknown>).memo =
      'private memo'
    expect(safeParseFamfinSnapshot(withTxMemo).success).toBe(false)

    const withEarmarkNotes = createValidSnapshot()
    ;(withEarmarkNotes.earmarks[0] as Record<string, unknown>).notes =
      'private note'
    expect(safeParseFamfinSnapshot(withEarmarkNotes).success).toBe(false)

    const withGrantId = createValidSnapshot()
    ;(
      withGrantId.investmentsAndEquity.equityGrants[0] as Record<
        string,
        unknown
      >
    ).grantId = 'RAW-GRANT-123'
    expect(safeParseFamfinSnapshot(withGrantId).success).toBe(false)

    const withPolicyNumber = createValidSnapshot()
    ;(
      withPolicyNumber.pensionOverview.accounts[0] as Record<string, unknown>
    ).policyNumber = 'POL-999888'
    expect(safeParseFamfinSnapshot(withPolicyNumber).success).toBe(false)
  })

  it('rejects invalid YYYY-MM month keys in monthlyCashflows', () => {
    const badMonth = createValidSnapshot()
    badMonth.monthlyCashflows['2026-13'] = {}
    expect(safeParseFamfinSnapshot(badMonth).success).toBe(false)
  })
})
