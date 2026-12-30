import { z } from 'zod'
import {
  pensionProductTypeSchema,
  pensionTrackSchema,
  pensionWealthBucketSchema,
} from './masleka.ts'
import { rawIngestionProviderSchema } from './rawIngestion.ts'
import { scenarioParamsSchema } from './scenarios.ts'

export const FAMFIN_SNAPSHOT_SCHEMA = 'famfin.snapshot/v1' as const
export const MAX_SNAPSHOT_TRANSACTIONS = 25_000

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const fxRateQuoteSchema = z.strictObject({
  rate: z.number(),
  asOfDate: z.string(),
})

export const snapshotOverviewSchema = z.strictObject({
  asOfIso: z.string().min(1),
  fxRatesToIls: z.record(z.string(), fxRateQuoteSchema),
  netWorthIls: z.strictObject({
    bankAndCashIls: z.number(),
    brokerageCashIls: z.number(),
    brokeragePositionsIls: z.number(),
    vestedEquityIls: z.number(),
    pensionAccessibleIls: z.number(),
    pensionLockedMediumTermIls: z.number(),
    pensionRetirementIls: z.number(),
    totalIls: z.number(),
    unvestedEquitySharesExcluded: z.number(),
  }),
  accountCounts: z.strictObject({
    bankAndCard: z.number().int().min(0),
    brokerage: z.number().int().min(0),
    equityGrants: z.number().int().min(0),
    pension: z.number().int().min(0),
  }),
  syncFreshness: z.strictObject({
    bankAndCardProviders: z.array(
      z.strictObject({
        provider: z.string(),
        lastSyncAt: z.string().optional(),
        latestCoveredDate: z.string().optional(),
      }),
    ),
    connections: z
      .array(
        z.strictObject({
          connectionId: z.string(),
          provider: z.string(),
          label: z.string().optional(),
          enabled: z.boolean(),
          lastSyncAt: z.string().optional(),
          latestCoveredDate: z.string().optional(),
        }),
      )
      .optional(),
    pensionAsOfDate: z.string().optional(),
    recentBatchCount: z.number().int().min(0),
  }),
  caveats: z.array(z.string()),
})

const snapshotBrokeragePositionTaxSchema = z.strictObject({
  provider: z.string(),
  accountAlias: z.string().min(1),
  symbol: z.string(),
  currency: z.string(),
  quantity: z.number(),
  grossIls: z.number(),
  costBasisIls: z.number().nullable(),
  unrealizedPnlIls: z.number().nullable(),
  indicativeTaxIls: z.number().nullable(),
})

const snapshotEquityGrantTaxSchema = z.strictObject({
  provider: z.enum(['schwab', 'trustee']),
  grantAlias: z.string().min(1),
  employerSymbol: z.string(),
  grantType: z.string(),
  grantDate: z.string().optional(),
  heldVestedShares: z.number(),
  unvestedShares: z.number(),
  quotePrice: z.number().optional(),
  quoteCurrency: z.string().optional(),
  grantPrice: z.number().optional(),
  grantPriceCurrency: z.string().optional(),
  effectiveLockupDate: z.string().optional(),
  isReleased102: z.boolean(),
  taxMethod: z.enum([
    'section_102',
    'section_102_fmv_fallback',
    'section_102_marginal_fallback',
    'post_vest_capital_gains',
    'unsupported_grant_type',
    'missing_quote',
  ]),
  grossIls: z.number().nullable(),
  estimatedTaxIls: z.number().nullable(),
  netIls: z.number().nullable(),
  earlySaleNetIls: z.number().nullable(),
  earlySalePenaltyIls: z.number().nullable(),
})

const snapshotPensionAccountTaxSchema = z.strictObject({
  policyAlias: z.string().min(1),
  providerName: z.string(),
  planName: z.string(),
  productType: pensionProductTypeSchema,
  wealthBucket: pensionWealthBucketSchema,
  liquidityDate: z.string().optional(),
  grossIls: z.number(),
  estimatedTaxIls: z.number(),
  netIls: z.number(),
})

const snapshotManualAssetWealthSchema = z.strictObject({
  name: z.string(),
  kind: z.enum([
    'real_estate',
    'vehicle',
    'other_asset',
    'mortgage',
    'loan',
    'other_liability',
  ]),
  side: z.enum(['asset', 'liability']),
  amount: z.number(),
  currency: z.string(),
  amountIls: z.number().nullable(),
})

export const snapshotNetWealthSchema = z.strictObject({
  asOfDate: z.string(),
  profile: z.strictObject({
    marginalTaxRatePct: z.number(),
    includeSurtax: z.boolean(),
    capitalGainsTaxRatePct: z.number(),
    gemelEffectiveTaxRatePct: z.number(),
    currentMonthlyRent: z.number().nullable(),
    annualGrossSalaryIls: z.number().nullable().optional(),
    taxCreditPoints: z.number().optional(),
    taxYear: z.number().int().optional(),
    updatedAt: z.number().nullable(),
  }),
  effectiveRates: z.strictObject({
    ordinaryTaxRatePct: z.number(),
    capitalGainsTaxRatePct: z.number(),
    gemelEffectiveTaxRatePct: z.number(),
  }),
  fxRatesToIls: z.record(z.string(), fxRateQuoteSchema),
  bank: z.strictObject({
    checkingGrossIls: z.number(),
    bankSavingsIls: z.number(),
    upcomingCardDebitsIls: z.number(),
    netCheckingIls: z.number(),
    emergencyFloorIls: z.number(),
    lockedEarmarksIls: z.number(),
    freeCheckingIls: z.number(),
    totalNetIls: z.number(),
    accessibleNetIls: z.number(),
  }),
  brokerage: z.strictObject({
    cashIls: z.number(),
    positionsGrossIls: z.number(),
    grossIls: z.number(),
    netUnrealizedGainIls: z.number(),
    estimatedTaxIls: z.number(),
    netIls: z.number(),
    missingCostBasisCount: z.number().int().min(0),
    positions: z.array(snapshotBrokeragePositionTaxSchema),
  }),
  equity: z.strictObject({
    vestedReleasedGrossIls: z.number(),
    vestedReleasedTaxIls: z.number(),
    vestedReleasedNetIls: z.number(),
    vestedLocked102GrossIls: z.number(),
    vestedLocked102PostLockupTaxIls: z.number(),
    vestedLocked102PostLockupNetIls: z.number(),
    vestedLocked102EarlySaleNetIls: z.number(),
    totalVestedGrossIls: z.number(),
    totalVestedEstimatedTaxIls: z.number(),
    totalVestedNetIls: z.number(),
    unvestedSharesExcluded: z.number(),
    next102ReleaseDate: z.string().nullable(),
    grants: z.array(snapshotEquityGrantTaxSchema),
  }),
  pension: z.strictObject({
    hishtalmutAccessibleIls: z.number(),
    hishtalmutLockedIls: z.number(),
    nextHishtalmutUnlockDate: z.string().nullable(),
    gemelGrossIls: z.number(),
    gemelEstimatedTaxIls: z.number(),
    gemelNetIls: z.number(),
    retirementGrossIls: z.number(),
    accessibleGrossIls: z.number(),
    accessibleNetIls: z.number(),
    lockedMediumTermNetIls: z.number(),
    totalGrossIls: z.number(),
    totalNetIls: z.number(),
    accounts: z.array(snapshotPensionAccountTaxSchema),
  }),
  manual: z
    .strictObject({
      assetsIls: z.number(),
      liabilitiesIls: z.number(),
      netIls: z.number(),
      items: z.array(snapshotManualAssetWealthSchema),
    })
    .optional(),
  totals: z.strictObject({
    grossTotalIls: z.number(),
    grossExcludingEquityIls: z.number(),
    estimatedTaxTotalIls: z.number(),
    netTotalIls: z.number(),
    netExcludingEquityIls: z.number(),
    accessibleGrossIls: z.number(),
    accessibleNetIls: z.number(),
    freeAccessibleNetIls: z.number(),
    lockedMediumTermNetIls: z.number(),
    retirementGrossIls: z.number(),
  }),
  caveats: z.array(z.string()),
})

export const snapshotAccountSchema = z.strictObject({
  provider: rawIngestionProviderSchema,
  accountAlias: z.string().min(1),
  currency: z.string().min(1),
  balance: z.number().optional(),
  balanceDate: z.string().optional(),
  cardFrame: z.number().optional(),
  cardType: z.enum(['bankIssued', 'companyIssued']).optional(),
  accountKind: z.enum(['bank', 'card', 'savings']).optional(),
  savingsAccount: z.boolean().optional(),
  earliestCoveredDate: z.string().optional(),
  latestCoveredDate: z.string().optional(),
  lastSuccessfulSyncAt: z.string().min(1),
})

export const snapshotEarmarkSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(['active', 'paused', 'completed']),
  targetAmount: z.number().nullable(),
  targetDate: z.string().nullable(),
  monthlyContribution: z.number(),
  thisMonthContribution: z.number(),
  isOverriddenThisMonth: z.boolean(),
  initialBalance: z.number(),
  startMonth: z.string(),
  accruedBalance: z.number(),
  spentThisMonth: z.number(),
  spentTotal: z.number(),
})

export const snapshotInvestmentsAndEquitySchema = z.strictObject({
  brokerageAccounts: z.array(
    z.strictObject({
      provider: z.string(),
      accountAlias: z.string().min(1),
      baseCurrency: z.string(),
      navInBase: z.number().optional(),
      navDate: z.string().optional(),
      lastSuccessfulSyncAt: z.string(),
    }),
  ),
  cashBalances: z.array(
    z.strictObject({
      provider: z.string(),
      accountAlias: z.string().min(1),
      currency: z.string(),
      endingCash: z.number(),
      settledCash: z.number().optional(),
      accruedDividends: z.number().optional(),
      asOfDate: z.string(),
    }),
  ),
  positions: z.array(
    z.strictObject({
      provider: z.string(),
      accountAlias: z.string().min(1),
      symbol: z.string(),
      description: z.string().optional(),
      assetCategory: z.string().optional(),
      currency: z.string(),
      quantity: z.number(),
      costBasis: z.number().optional(),
      markPrice: z.number().optional(),
      marketValue: z.number().optional(),
      unrealizedPnl: z.number().optional(),
      restrictionStatus: z.string(),
      asOfDate: z.string(),
    }),
  ),
  fxRates: z.array(
    z.strictObject({
      id: z.string().optional(),
      provider: z.string(),
      fromCurrency: z.string(),
      toCurrency: z.string(),
      rate: z.number(),
      reportDate: z.string(),
    }),
  ),
  symbolPrices: z.array(
    z.strictObject({
      symbol: z.string(),
      price: z.number(),
      currency: z.string(),
      reportDate: z.string(),
    }),
  ),
  equityGrants: z.array(
    z.strictObject({
      grantRowId: z.string().min(1),
      provider: z.enum(['schwab', 'trustee']),
      grantAlias: z.string().min(1),
      employerSymbol: z.string(),
      grantType: z.string(),
      grantDate: z.string().optional(),
      grantPrice: z.number().optional(),
      grantPriceCurrency: z.string().optional(),
      totalShares: z.number(),
      vestedShares: z.number(),
      unvestedShares: z.number(),
      soldShares: z.number(),
      heldVestedShares: z.number(),
      section102LockupDate: z.string().optional(),
      tranches: z.array(
        z.strictObject({
          vestDate: z.string(),
          shares: z.number(),
          status: z.string(),
          fmvAtVest: z.number().optional(),
          currency: z.string().optional(),
          taxWithheldShares: z.number().optional(),
          taxWithheldAmount: z.number().optional(),
          netSharesDelivered: z.number().optional(),
          section102ReleaseDate: z.string().optional(),
        }),
      ),
    }),
  ),
  equitySummary: z.strictObject({
    vestedUnsoldShares: z.number(),
    unvestedSharesExcludedFromWealth: z.number(),
  }),
})

export const snapshotPensionOverviewSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      policyAlias: z.string().min(1),
      providerName: z.string(),
      productType: pensionProductTypeSchema,
      wealthBucket: pensionWealthBucketSchema,
      planName: z.string(),
      status: z.enum(['active', 'inactive']),
      asOfDate: z.string(),
      joinDate: z.string().optional(),
      liquidityDate: z.string().optional(),
      balance: z.number(),
      currency: z.string(),
      feeDepositPct: z.number().optional(),
      feeAccumulationPct: z.number().optional(),
      ytdReturnPct: z.number().optional(),
      expectedMonthlyPension: z.number().optional(),
      expectedRetirementBalance: z.number().optional(),
      tracks: z.array(pensionTrackSchema),
    }),
  ),
  totals: z.strictObject({
    accessible: z.number(),
    lockedMediumTerm: z.number(),
    retirement: z.number(),
    total: z.number(),
  }),
  lastImportedAt: z.string().optional(),
  asOfDate: z.string().optional(),
})

export const snapshotCategoryRuleSchema = z.strictObject({
  id: z.string().min(1),
  matchKey: z.string().min(1),
  sampleDescription: z.string(),
  category: z.string(),
  excluded: z.boolean(),
})

const snapshotScenarioProjectionResultSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['baseline', 'rental', 'custom']),
  createdBy: z.enum(['system', 'user', 'assistant']),
  notes: z.string().nullable(),
  params: scenarioParamsSchema.nullable(),
  monthlyHousingDeltaIls: z.number(),
  steadyStateMonthlySurplusIls: z.number(),
  cashFloor90d: z.strictObject({
    horizonDays: z.number(),
    horizonEndDate: z.string(),
    startingCheckingIls: z.number(),
    emergencyFloorIls: z.number(),
    lowestBalanceIls: z.number(),
    lowestBalanceDate: z.string(),
    minMarginAboveFloorIls: z.number(),
    breachesFloor: z.boolean(),
  }),
  year1LiquidNetIls: z.number(),
  year3LiquidNetIls: z.number(),
  year5LiquidNetIls: z.number(),
  year1DiffVsBaselineIls: z.number(),
  year3DiffVsBaselineIls: z.number(),
  year5DiffVsBaselineIls: z.number(),
  tiedUpDepositIls: z.number(),
  milestone: z
    .strictObject({
      targetAmountIls: z.number(),
      monthsToTarget: z.number().nullable(),
      projectedTargetMonth: z.string().nullable(),
      gapAtHorizonIls: z.number(),
    })
    .nullable(),
  maxRentGuidance: z.strictObject({
    cashFloorMaxExtraMonthlyIls: z.number(),
    monthlyBreakEvenMaxExtraMonthlyIls: z.number(),
    targetMaxExtraMonthlyIls: z.number().nullable(),
    bindingConstraint: z.enum(['cash_floor', 'monthly_break_even', 'target']),
    bindingMaxExtraMonthlyIls: z.number(),
    bindingMaxAbsoluteRentIls: z.number().nullable(),
  }),
  series: z.array(
    z.strictObject({
      month: z.string(),
      monthIndex: z.number(),
      spendableLiquidNetIls: z.number(),
      totalLiquidNetIls: z.number(),
    }),
  ),
})

export const snapshotScenariosSchema = z.strictObject({
  asOfDate: z.string(),
  horizonMonths: z.number().int().min(1),
  assumptions: z.strictObject({
    annualRealReturnPct: z.number(),
    usdIlsShockPct: z.number(),
    employerStockShockPct: z.number(),
    includeFutureRsuVesting: z.boolean(),
    baselineMonthlyIncomeIls: z.number(),
    baselineOperatingSpendingIls: z.number(),
    baselineEarmarksMonthlyIls: z.number(),
    baselineMonthlyWealthSurplusIls: z.number(),
    baselineCurrentRentIls: z.number().nullable(),
    expectedSalaryDay: z.number(),
    emergencyFloorIls: z.number(),
    startingSpendableNetIls: z.number(),
  }),
  baseline: snapshotScenarioProjectionResultSchema,
  scenarios: z.array(snapshotScenarioProjectionResultSchema),
  caveats: z.array(z.string()),
})

export const snapshotTransactionSchema = z.strictObject({
  id: z.string().min(1),
  date: z.string().min(1),
  processedDate: z.string().min(1),
  provider: rawIngestionProviderSchema,
  accountAlias: z.string().min(1),
  description: z.string(),
  chargedAmount: z.number(),
  chargedCurrency: z.string().min(1),
  originalAmount: z.number(),
  originalCurrency: z.string().min(1),
  status: z.enum(['completed', 'pending']),
  type: z.enum(['normal', 'installments']),
  installments: z
    .strictObject({
      number: z.number().int().min(1),
      total: z.number().int().min(1),
    })
    .optional(),
  category: z.string(),
  categorySource: z.enum([
    'household',
    'rule',
    'heuristic',
    'provider',
    'uncategorized',
  ]),
  excluded: z.boolean(),
  oneOff: z.boolean(),
  hasEarmark: z.boolean(),
})

export const snapshotRecurringChargesSchema = z.strictObject({
  summary: z.strictObject({
    activeCount: z.number().int().min(0),
    subscriptionCount: z.number().int().min(0).optional(),
    fixedBillCount: z.number().int().min(0).optional(),
    monthlyTotalIls: z.number(),
    subscriptionsMonthlyIls: z.number().optional(),
    fixedBillsMonthlyIls: z.number().optional(),
    annualTotalIls: z.number(),
    priceIncreaseCount: z.number().int().min(0),
    dismissedCount: z.number().int().min(0).optional(),
  }),
  items: z.array(
    z.strictObject({
      id: z.string().min(1),
      merchantKey: z.string().min(1),
      displayName: z.string(),
      category: z.string(),
      provider: rawIngestionProviderSchema,
      kind: z.enum(['subscription', 'fixed_bill']).optional(),
      cadence: z.enum(['monthly', 'bimonthly', 'annual']),
      latestAmountIls: z.number(),
      previousAmountIls: z.number(),
      monthlyEquivalentIls: z.number(),
      annualEquivalentIls: z.number(),
      priceChangeIls: z.number(),
      priceChangePct: z.number(),
      priceIncreased: z.boolean(),
      priceIncreasedSince: z.string().nullable().optional(),
      lastChargedDate: z.string().min(1),
      nextExpectedDate: z.string().min(1),
      chargeCount: z.number().int().min(2),
      status: z.enum(['active', 'possibly_cancelled']),
      recentCharges: z.array(
        z.strictObject({
          date: z.string().min(1),
          amountIls: z.number(),
        }),
      ),
    }),
  ),
})

export const famfinSnapshotSchema = z.strictObject({
  schema: z.literal(FAMFIN_SNAPSHOT_SCHEMA),
  generatedAt: z.iso.datetime({ offset: true }),
  overview: snapshotOverviewSchema,
  netWealth: snapshotNetWealthSchema,
  monthlyCashflows: z.record(
    z.string().regex(MONTH_KEY_RE, 'Month key must use YYYY-MM format'),
    z.unknown(),
  ),
  accounts: z.array(snapshotAccountSchema),
  earmarks: z.array(snapshotEarmarkSchema),
  investmentsAndEquity: snapshotInvestmentsAndEquitySchema,
  pensionOverview: snapshotPensionOverviewSchema,
  categoryRules: z.array(snapshotCategoryRuleSchema),
  scenarios: snapshotScenariosSchema,
  recurringCharges: snapshotRecurringChargesSchema.optional(),
  transactions: z
    .array(snapshotTransactionSchema)
    .max(MAX_SNAPSHOT_TRANSACTIONS),
})

export type FamfinSnapshot = z.infer<typeof famfinSnapshotSchema>
export type SnapshotOverview = z.infer<typeof snapshotOverviewSchema>
export type SnapshotNetWealth = z.infer<typeof snapshotNetWealthSchema>
export type SnapshotAccount = z.infer<typeof snapshotAccountSchema>
export type SnapshotEarmark = z.infer<typeof snapshotEarmarkSchema>
export type SnapshotInvestmentsAndEquity = z.infer<
  typeof snapshotInvestmentsAndEquitySchema
>
export type SnapshotPensionOverview = z.infer<
  typeof snapshotPensionOverviewSchema
>
export type SnapshotCategoryRule = z.infer<typeof snapshotCategoryRuleSchema>
export type SnapshotScenarios = z.infer<typeof snapshotScenariosSchema>
export type SnapshotRecurringCharges = z.infer<
  typeof snapshotRecurringChargesSchema
>
export type SnapshotTransaction = z.infer<typeof snapshotTransactionSchema>

export function parseFamfinSnapshot(input: unknown) {
  return famfinSnapshotSchema.parse(input)
}

export function safeParseFamfinSnapshot(input: unknown) {
  return famfinSnapshotSchema.safeParse(input)
}
