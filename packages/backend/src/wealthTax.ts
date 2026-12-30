import {
  DEFAULT_ISRAEL_TAX_YEAR,
  calculateIsraeliIncomeTax,
  classifyPensionWealthBucket,
  getIsraelTaxTable,
  isCardAccount,
  normalizeProviderCurrency,
  simulateMarginalTaxEvent,
} from '@famfin/shared'
import { asc, desc, eq } from 'drizzle-orm'
import { getMonthlyCashFlow, toIsraelDateKey } from './cashflow.ts'
import { convertCurrency, convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import {
  equityGrants,
  equityVestingTranches,
  manualAssets,
  normalizedAccounts,
  normalizedCashBalances,
  normalizedPositions,
  pensionAccounts,
  planningProfile,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import type {
  EquityGrantType,
  PensionProductType,
  PensionWealthBucket,
} from '@famfin/shared'
import type { ManualAssetKind, ManualAssetSide } from './manualAssets.ts'

export const DEFAULT_PLANNING_PROFILE = {
  marginalTaxRatePct: 47,
  includeSurtax: false,
  capitalGainsTaxRatePct: 25,
  gemelEffectiveTaxRatePct: 10,
  currentMonthlyRent: null as number | null,
  annualGrossSalaryIls: null as number | null,
  taxCreditPoints: 2.25,
  taxYear: DEFAULT_ISRAEL_TAX_YEAR as number,
} as const

export interface PlanningProfileDto {
  marginalTaxRatePct: number
  includeSurtax: boolean
  capitalGainsTaxRatePct: number
  gemelEffectiveTaxRatePct: number
  currentMonthlyRent: number | null
  annualGrossSalaryIls: number | null
  taxCreditPoints: number
  taxYear: number
  updatedAt: number | null
}

export interface UpdatePlanningProfileInput {
  marginalTaxRatePct?: number
  includeSurtax?: boolean
  capitalGainsTaxRatePct?: number
  gemelEffectiveTaxRatePct?: number
  currentMonthlyRent?: number | null
  annualGrossSalaryIls?: number | null
  taxCreditPoints?: number
  taxYear?: number
}

export interface SimulateTaxInput {
  taxYear?: number
  baseAnnualGrossIls?: number
  creditPoints?: number
  ordinaryIncomeDeltaIls?: number
  capitalGainsDeltaIls?: number
  capitalGainsBaseRatePct?: number
}

export interface NetWealthInput {
  /** Reference date in YYYY-MM-DD (Asia/Jerusalem). Defaults to today. */
  asOfDate?: string
  /** Optional percentage shock to USD/ILS FX rate (e.g. -10 for -10%). */
  usdIlsShockPct?: number
  /** Optional percentage shock to employer equity quotes (e.g. -30 for -30%). */
  employerStockShockPct?: number
}

export type EquityGrantTaxMethod =
  | 'section_102'
  | 'section_102_fmv_fallback'
  | 'section_102_marginal_fallback'
  | 'post_vest_capital_gains'
  | 'unsupported_grant_type'
  | 'missing_quote'

export interface EquityGrantTaxDto {
  id: string
  provider: 'schwab' | 'trustee'
  grantId: string
  employerSymbol: string
  grantType: EquityGrantType
  grantDate?: string
  heldVestedShares: number
  unvestedShares: number
  quotePrice?: number
  quoteCurrency?: string
  grantPrice?: number
  grantPriceCurrency?: string
  effectiveLockupDate?: string
  isReleased102: boolean
  taxMethod: EquityGrantTaxMethod
  grossIls: number | null
  estimatedTaxIls: number | null
  netIls: number | null
  /** If locked under Section 102, net proceeds if sold immediately at full marginal rate. */
  earlySaleNetIls: number | null
  /** Extra tax penalty (ILS) if sold before 102 lockup release. */
  earlySalePenaltyIls: number | null
}

export interface BrokeragePositionTaxDto {
  id: string
  provider: string
  accountNumber: string
  symbol: string
  currency: string
  quantity: number
  grossIls: number
  costBasisIls: number | null
  unrealizedPnlIls: number | null
  indicativeTaxIls: number | null
}

export interface PensionAccountTaxDto {
  id: string
  accountKey: string
  providerName: string
  planName: string
  productType: PensionProductType
  wealthBucket: PensionWealthBucket
  liquidityDate?: string
  grossIls: number
  estimatedTaxIls: number
  netIls: number
}

export interface ManualAssetWealthDto {
  id: string
  name: string
  kind: ManualAssetKind
  side: ManualAssetSide
  amount: number
  currency: string
  amountIls: number | null
}

export interface NetWealthBreakdownDto {
  asOfDate: string
  profile: PlanningProfileDto
  effectiveRates: {
    ordinaryTaxRatePct: number
    capitalGainsTaxRatePct: number
    gemelEffectiveTaxRatePct: number
  }
  fxRatesToIls: Record<string, { rate: number; asOfDate: string }>
  bank: {
    checkingGrossIls: number
    bankSavingsIls: number
    upcomingCardDebitsIls: number
    netCheckingIls: number
    emergencyFloorIls: number
    lockedEarmarksIls: number
    freeCheckingIls: number
    totalNetIls: number
    accessibleNetIls: number
  }
  brokerage: {
    cashIls: number
    positionsGrossIls: number
    grossIls: number
    netUnrealizedGainIls: number
    estimatedTaxIls: number
    netIls: number
    missingCostBasisCount: number
    positions: Array<BrokeragePositionTaxDto>
  }
  equity: {
    vestedReleasedGrossIls: number
    vestedReleasedTaxIls: number
    vestedReleasedNetIls: number
    vestedLocked102GrossIls: number
    vestedLocked102PostLockupTaxIls: number
    vestedLocked102PostLockupNetIls: number
    vestedLocked102EarlySaleNetIls: number
    totalVestedGrossIls: number
    totalVestedEstimatedTaxIls: number
    totalVestedNetIls: number
    unvestedSharesExcluded: number
    next102ReleaseDate: string | null
    grants: Array<EquityGrantTaxDto>
  }
  pension: {
    hishtalmutAccessibleIls: number
    hishtalmutLockedIls: number
    nextHishtalmutUnlockDate: string | null
    gemelGrossIls: number
    gemelEstimatedTaxIls: number
    gemelNetIls: number
    retirementGrossIls: number
    accessibleGrossIls: number
    accessibleNetIls: number
    lockedMediumTermNetIls: number
    totalGrossIls: number
    totalNetIls: number
    accounts: Array<PensionAccountTaxDto>
  }
  manual: {
    assetsIls: number
    liabilitiesIls: number
    netIls: number
    items: Array<ManualAssetWealthDto>
  }
  totals: {
    /** Total pre-tax household wealth including vested RSUs. */
    grossTotalIls: number
    /** Pre-tax total excluding employee equity (matches Overview's scope). */
    grossExcludingEquityIls: number
    /** Total estimated tax across brokerage, vested RSUs (post-102), and Gemel. */
    estimatedTaxTotalIls: number
    /** Total net-of-tax wealth including vested RSUs. */
    netTotalIls: number
    /** Net-of-tax total excluding employee equity (same scope as grossExcludingEquityIls). */
    netExcludingEquityIls: number
    /** Accessible pre-tax wealth (bank + brokerage + released equity + accessible hishtalmut + gemel). */
    accessibleGrossIls: number
    /** Accessible net-of-tax wealth (after taxes, before reserving emergency floor/earmarks). */
    accessibleNetIls: number
    /** Uncommitted spendable net wealth (accessibleNetIls minus emergency floor & locked earmarks). */
    freeAccessibleNetIls: number
    /** Medium-term locked net wealth (locked 102 RSUs at post-102 net + locked Hishtalmut). */
    lockedMediumTermNetIls: number
    /** Long-term retirement balances (pension, provident, managers insurance). */
    retirementGrossIls: number
  }
  caveats: Array<string>
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function clampPct(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function readPlanningProfileRow(
  row: typeof planningProfile.$inferSelect | undefined,
): PlanningProfileDto {
  if (!row) {
    return {
      ...DEFAULT_PLANNING_PROFILE,
      updatedAt: null,
    }
  }
  return {
    marginalTaxRatePct: row.marginalTaxRatePct,
    includeSurtax: row.includeSurtax,
    capitalGainsTaxRatePct: row.capitalGainsTaxRatePct,
    gemelEffectiveTaxRatePct: row.gemelEffectiveTaxRatePct,
    currentMonthlyRent: fromOptionalMinorUnits(row.currentMonthlyRentMinor) ?? null,
    annualGrossSalaryIls:
      fromOptionalMinorUnits(row.annualGrossSalaryMinor) ?? null,
    taxCreditPoints:
      row.taxCreditPoints ?? DEFAULT_PLANNING_PROFILE.taxCreditPoints,
    taxYear: row.taxYear ?? DEFAULT_PLANNING_PROFILE.taxYear,
    updatedAt: row.updatedAt,
  }
}

export const getPlanningProfile = defineQuery((ctx) => {
  const row = ctx.db
    .select()
    .from(planningProfile)
    .where(eq(planningProfile.householdId, ctx.householdId))
    .get()
  return readPlanningProfileRow(row)
})

export const simulateTax = defineQuery(
  (ctx, input: SimulateTaxInput = {}) => {
    const row = ctx.db
      .select()
      .from(planningProfile)
      .where(eq(planningProfile.householdId, ctx.householdId))
      .get()
    const profile = readPlanningProfileRow(row)

    return simulateMarginalTaxEvent({
      taxYear: input.taxYear ?? profile.taxYear,
      baseAnnualGrossIls:
        input.baseAnnualGrossIls ?? profile.annualGrossSalaryIls ?? 0,
      creditPoints: input.creditPoints ?? profile.taxCreditPoints,
      ordinaryIncomeDeltaIls: input.ordinaryIncomeDeltaIls ?? 0,
      capitalGainsDeltaIls: input.capitalGainsDeltaIls ?? 0,
      capitalGainsBaseRatePct:
        input.capitalGainsBaseRatePct ?? profile.capitalGainsTaxRatePct,
    })
  },
)

export const updatePlanningProfile = defineMutation(
  (ctx, input: UpdatePlanningProfileInput) => {
    const now = Date.now()
    const existing = ctx.db
      .select()
      .from(planningProfile)
      .where(eq(planningProfile.householdId, ctx.householdId))
      .get()

    const marginalTaxRatePct =
      input.marginalTaxRatePct !== undefined
        ? clampPct(input.marginalTaxRatePct, 0, 70)
        : (existing?.marginalTaxRatePct ??
          DEFAULT_PLANNING_PROFILE.marginalTaxRatePct)
    const includeSurtax =
      input.includeSurtax !== undefined
        ? input.includeSurtax
        : (existing?.includeSurtax ?? DEFAULT_PLANNING_PROFILE.includeSurtax)
    const capitalGainsTaxRatePct =
      input.capitalGainsTaxRatePct !== undefined
        ? clampPct(input.capitalGainsTaxRatePct, 0, 60)
        : (existing?.capitalGainsTaxRatePct ??
          DEFAULT_PLANNING_PROFILE.capitalGainsTaxRatePct)
    const gemelEffectiveTaxRatePct =
      input.gemelEffectiveTaxRatePct !== undefined
        ? clampPct(input.gemelEffectiveTaxRatePct, 0, 50)
        : (existing?.gemelEffectiveTaxRatePct ??
          DEFAULT_PLANNING_PROFILE.gemelEffectiveTaxRatePct)
    const currentMonthlyRentMinor =
      input.currentMonthlyRent !== undefined
        ? input.currentMonthlyRent === null
          ? null
          : Math.max(0, toOptionalMinorUnits(input.currentMonthlyRent) ?? 0)
        : (existing?.currentMonthlyRentMinor ?? null)
    const annualGrossSalaryMinor =
      input.annualGrossSalaryIls !== undefined
        ? input.annualGrossSalaryIls === null
          ? null
          : Math.max(0, toOptionalMinorUnits(input.annualGrossSalaryIls) ?? 0)
        : (existing?.annualGrossSalaryMinor ?? null)
    const taxCreditPoints =
      input.taxCreditPoints !== undefined
        ? clampPct(input.taxCreditPoints, 0, 30)
        : (existing?.taxCreditPoints ??
          DEFAULT_PLANNING_PROFILE.taxCreditPoints)
    const taxYear =
      input.taxYear !== undefined
        ? getIsraelTaxTable(input.taxYear).taxYear
        : (existing?.taxYear ?? DEFAULT_PLANNING_PROFILE.taxYear)

    if (existing) {
      ctx.db
        .update(planningProfile)
        .set({
          marginalTaxRatePct,
          includeSurtax,
          capitalGainsTaxRatePct,
          gemelEffectiveTaxRatePct,
          currentMonthlyRentMinor,
          annualGrossSalaryMinor,
          taxCreditPoints,
          taxYear,
          updatedAt: now,
        })
        .where(eq(planningProfile.householdId, ctx.householdId))
        .run()
    } else {
      ctx.db
        .insert(planningProfile)
        .values({
          householdId: ctx.householdId,
          marginalTaxRatePct,
          includeSurtax,
          capitalGainsTaxRatePct,
          gemelEffectiveTaxRatePct,
          currentMonthlyRentMinor,
          annualGrossSalaryMinor,
          taxCreditPoints,
          taxYear,
          updatedAt: now,
        })
        .run()
    }

    return {
      marginalTaxRatePct,
      includeSurtax,
      capitalGainsTaxRatePct,
      gemelEffectiveTaxRatePct,
      currentMonthlyRent: fromOptionalMinorUnits(currentMonthlyRentMinor) ?? null,
      annualGrossSalaryIls:
        fromOptionalMinorUnits(annualGrossSalaryMinor) ?? null,
      taxCreditPoints,
      taxYear,
      updatedAt: now,
    } satisfies PlanningProfileDto
  },
)

export const getNetWealthBreakdown = defineQuery(
  (ctx, input: NetWealthInput = {}) => {
    const asOfDate =
      input.asOfDate ?? toIsraelDateKey(new Date().toISOString())
    const profileRow = ctx.db
      .select()
      .from(planningProfile)
      .where(eq(planningProfile.householdId, ctx.householdId))
      .get()
    const profile = readPlanningProfileRow(profileRow)

    const salaryBackedTax =
      profile.annualGrossSalaryIls !== null && profile.annualGrossSalaryIls > 0
    const taxTable = getIsraelTaxTable(profile.taxYear)
    const salaryTaxSummary = salaryBackedTax
      ? calculateIsraeliIncomeTax({
          taxYear: profile.taxYear,
          annualGrossIls: profile.annualGrossSalaryIls!,
          creditPoints: profile.taxCreditPoints,
        })
      : null

    // Israeli 2025 Amendment 277 surtax: +3% on ordinary income, +5% total on capital gains above threshold.
    const ordinaryTaxRatePct = salaryTaxSummary
      ? clampPct(
          salaryTaxSummary.marginalIncomeTaxRatePct +
            (salaryTaxSummary.aboveSurtaxThresholdIls > 0
              ? taxTable.surtax.ordinaryRatePct
              : 0),
          0,
          75,
        )
      : clampPct(
          profile.marginalTaxRatePct + (profile.includeSurtax ? 3 : 0),
          0,
          75,
        )
    const capitalGainsTaxRatePct = salaryTaxSummary
      ? clampPct(
          profile.capitalGainsTaxRatePct +
            (salaryTaxSummary.aboveSurtaxThresholdIls > 0
              ? taxTable.surtax.ordinaryRatePct +
                taxTable.surtax.additionalCapitalGainsRatePct
              : 0),
          0,
          65,
        )
      : clampPct(
          profile.capitalGainsTaxRatePct + (profile.includeSurtax ? 5 : 0),
          0,
          65,
        )
    const gemelEffectiveTaxRatePct = clampPct(
      profile.gemelEffectiveTaxRatePct,
      0,
      50,
    )

    const ordinaryRate = ordinaryTaxRatePct / 100
    const cgRate = capitalGainsTaxRatePct / 100
    const gemelRate = gemelEffectiveTaxRatePct / 100

    const caveats: Array<string> = []
    const missingCurrencies = new Set<string>()

    // 1. Load FX rates (excluding Yahoo) & latest Yahoo quotes strictly ordered newest-first.
    const { fxRatesToIls, symbolPrices } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      asOfDate,
    )

    if (
      input.usdIlsShockPct !== undefined &&
      input.usdIlsShockPct !== 0 &&
      fxRatesToIls.USD
    ) {
      const factor = Math.max(0.05, 1 + input.usdIlsShockPct / 100)
      fxRatesToIls.USD = {
        ...fxRatesToIls.USD,
        rate: round2(fxRatesToIls.USD.rate * factor * 100) / 100,
      }
    }

    // 2. Bank, Checking, Bank Savings & Card Obligations
    const cf = getMonthlyCashFlow.handler(ctx, {
      month: asOfDate.slice(0, 7),
      nowIso: asOfDate,
    })
    const accounts = ctx.db
      .select()
      .from(normalizedAccounts)
      .where(eq(normalizedAccounts.householdId, ctx.householdId))
      .all()

    let checkingGrossIls = 0
    let bankSavingsIls = 0
    for (const acc of accounts) {
      if (isCardAccount(acc)) continue
      if (acc.balanceMinor === null || acc.balanceMinor === undefined) continue
      const ils = convertToIls(
        fromMinorUnits(acc.balanceMinor),
        acc.currency ?? 'ILS',
        fxRatesToIls,
        missingCurrencies,
      )
      if (ils === null) continue
      if (acc.savingsAccount || acc.accountKind === 'savings') {
        bankSavingsIls += ils
      } else {
        checkingGrossIls += ils
      }
    }

    const upcomingCardDebitsIls = cf.forwardCash.upcomingCardDebitsTotal
    const netCheckingIls = checkingGrossIls - upcomingCardDebitsIls
    const emergencyFloorIls = cf.forwardCash.emergencyFloor
    const lockedEarmarksIls = cf.forwardCash.lockedEarmarks
    const freeCheckingIls = Math.max(
      0,
      netCheckingIls - emergencyFloorIls - lockedEarmarksIls,
    )
    const bankTotalNetIls = netCheckingIls + bankSavingsIls
    const bankAccessibleNetIls = freeCheckingIls + bankSavingsIls

    // 3. Brokerage (IBKR cash + sellable positions with portfolio-level loss offsetting)
    const cashRows = ctx.db
      .select()
      .from(normalizedCashBalances)
      .where(eq(normalizedCashBalances.householdId, ctx.householdId))
      .all()
    let brokerageCashIls = 0
    for (const cash of cashRows) {
      const ils = convertToIls(
        fromMinorUnits(cash.endingCashMinor),
        cash.currency,
        fxRatesToIls,
        missingCurrencies,
      )
      if (ils !== null) brokerageCashIls += ils
    }

    const posRows = ctx.db
      .select()
      .from(normalizedPositions)
      .where(eq(normalizedPositions.householdId, ctx.householdId))
      .all()

    let positionsGrossIls = 0
    let sumUnrealizedPnlIls = 0
    let missingCostBasisCount = 0
    const positionDtos: Array<BrokeragePositionTaxDto> = []

    for (const pos of posRows) {
      // Guard against double-counting locked 102 equity grants if ever stored in positions.
      if (pos.restrictionStatus === 'locked_102') continue
      const quote = symbolPrices.get(pos.symbol.toUpperCase())
      const posCurrency = normalizeProviderCurrency(
        quote?.currency ?? pos.currency,
      )
      const grossInCurrency =
        quote && pos.quantity > 0
          ? pos.quantity * quote.price * (pos.multiplier ?? 1)
          : fromMinorUnits(pos.marketValueMinor)
      const grossIls =
        convertToIls(
          grossInCurrency,
          posCurrency,
          fxRatesToIls,
          missingCurrencies,
        ) ?? 0
      positionsGrossIls += grossIls

      let costBasisIls: number | null = null
      let unrealizedPnlIls: number | null = null
      let indicativeTaxIls: number | null = null

      const costBasis = fromOptionalMinorUnits(pos.costBasisMinor)
      if (costBasis !== undefined) {
        // Compute gain in position currency (USD) first, then translate via FX (aligns with Israeli real FX-indexed capital gains).
        const pnlInCurrency = grossInCurrency - costBasis
        costBasisIls = convertToIls(
          costBasis,
          posCurrency,
          fxRatesToIls,
          missingCurrencies,
        )
        unrealizedPnlIls = convertToIls(
          pnlInCurrency,
          posCurrency,
          fxRatesToIls,
          missingCurrencies,
        )
      } else if (pos.unrealizedPnlMinor !== null) {
        unrealizedPnlIls = convertToIls(
          fromMinorUnits(pos.unrealizedPnlMinor),
          pos.currency,
          fxRatesToIls,
          missingCurrencies,
        )
      } else {
        missingCostBasisCount += 1
      }

      if (unrealizedPnlIls !== null) {
        sumUnrealizedPnlIls += unrealizedPnlIls
        indicativeTaxIls = round2(Math.max(0, unrealizedPnlIls) * cgRate)
      }

      positionDtos.push({
        id: pos.id,
        provider: pos.provider,
        accountNumber: pos.accountNumber,
        symbol: pos.symbol,
        currency: posCurrency,
        quantity: pos.quantity,
        grossIls: round2(grossIls),
        costBasisIls: costBasisIls !== null ? round2(costBasisIls) : null,
        unrealizedPnlIls:
          unrealizedPnlIls !== null ? round2(unrealizedPnlIls) : null,
        indicativeTaxIls,
      })
    }

    const netUnrealizedGainIls = Math.max(0, sumUnrealizedPnlIls)
    const brokerageEstimatedTaxIls =
      salaryBackedTax && netUnrealizedGainIls > 0
        ? simulateMarginalTaxEvent({
            taxYear: profile.taxYear,
            baseAnnualGrossIls: profile.annualGrossSalaryIls!,
            creditPoints: profile.taxCreditPoints,
            ordinaryIncomeDeltaIls: 0,
            capitalGainsDeltaIls: netUnrealizedGainIls,
            capitalGainsBaseRatePct: profile.capitalGainsTaxRatePct,
          }).totalIncrementalTaxIls
        : netUnrealizedGainIls * cgRate
    const brokerageGrossIls = brokerageCashIls + positionsGrossIls
    const brokerageNetIls = brokerageGrossIls - brokerageEstimatedTaxIls

    if (missingCostBasisCount > 0) {
      caveats.push(
        `${missingCostBasisCount} אחזקות בתיק ההשקעות חסרות מחיר עלות (Cost Basis); המס עליהן לא הוערך.`,
      )
    }

    // 4. Employee Equity (Section 102 RSU split, already-withheld check, lockup release dates)
    const grantRows = ctx.db
      .select()
      .from(equityGrants)
      .where(eq(equityGrants.householdId, ctx.householdId))
      .all()
    const trancheRows = ctx.db
      .select()
      .from(equityVestingTranches)
      .where(eq(equityVestingTranches.householdId, ctx.householdId))
      .all()

    const tranchesByGrantId = new Map<
      string,
      Array<typeof equityVestingTranches.$inferSelect>
    >()
    for (const t of trancheRows) {
      const list = tranchesByGrantId.get(t.grantId) ?? []
      list.push(t)
      tranchesByGrantId.set(t.grantId, list)
    }

    let vestedReleasedGrossIls = 0
    let vestedReleasedTaxIls = 0
    let vestedReleasedNetIls = 0
    let vestedLocked102GrossIls = 0
    let vestedLocked102PostLockupTaxIls = 0
    let vestedLocked102PostLockupNetIls = 0
    let vestedLocked102EarlySaleNetIls = 0
    let unvestedSharesExcluded = 0
    let next102ReleaseDate: string | null = null
    let usedFmvFallback = false
    let usedMarginalFallback = false
    let hasUnsupportedGrantType = false
    let missingEquityQuoteSymbols = new Set<string>()
    const grantDtos: Array<EquityGrantTaxDto> = []

    const stockShockFactor =
      input.employerStockShockPct !== undefined
        ? Math.max(0.05, 1 + input.employerStockShockPct / 100)
        : 1

    for (const grant of grantRows) {
      unvestedSharesExcluded += grant.unvestedShares
      const heldVestedShares = Math.max(0, grant.vestedShares - grant.soldShares)
      const grantType = grant.grantType as EquityGrantType
      const grantTranches = tranchesByGrantId.get(grant.grantId) ?? []
      const vestedTranches = grantTranches.filter(
        (t) => t.status === 'vested' || t.status === 'sellable',
      )

      // Effective 102 release date: tranche-level release dates take precedence over grant-level lockup.
      const trancheReleaseDates = vestedTranches
        .map((t) => t.section102ReleaseDate)
        .filter((d): d is string => Boolean(d))
      const effectiveLockupDate =
        trancheReleaseDates.length > 0
          ? trancheReleaseDates.sort().at(-1)
          : (grant.section102LockupDate ?? undefined)

      if (effectiveLockupDate && effectiveLockupDate > asOfDate) {
        if (!next102ReleaseDate || effectiveLockupDate < next102ReleaseDate) {
          next102ReleaseDate = effectiveLockupDate
        }
      }

      if (heldVestedShares <= 0) continue

      const rawQuote = symbolPrices.get(grant.employerSymbol.toUpperCase())
      const quotePrice = rawQuote
        ? rawQuote.price * stockShockFactor
        : undefined
      const quoteCurrency = rawQuote?.currency

      const grantPrice = fromOptionalMinorUnits(grant.grantPriceMinor)
      const grantPriceCurrency = grant.grantPriceCurrency ?? quoteCurrency

      if (!rawQuote || quotePrice === undefined || !quoteCurrency) {
        missingEquityQuoteSymbols.add(grant.employerSymbol)
        grantDtos.push({
          id: grant.id,
          provider: grant.provider as 'schwab' | 'trustee',
          grantId: grant.grantId,
          employerSymbol: grant.employerSymbol,
          grantType,
          grantDate: grant.grantDate ?? undefined,
          heldVestedShares,
          unvestedShares: grant.unvestedShares,
          grantPrice,
          grantPriceCurrency,
          effectiveLockupDate,
          isReleased102: !effectiveLockupDate || asOfDate >= effectiveLockupDate,
          taxMethod: 'missing_quote',
          grossIls: null,
          estimatedTaxIls: null,
          netIls: null,
          earlySaleNetIls: null,
          earlySalePenaltyIls: null,
        })
        continue
      }

      const grossInQuoteCcy = heldVestedShares * quotePrice
      const grossIls = convertToIls(
        grossInQuoteCcy,
        quoteCurrency,
        fxRatesToIls,
        missingCurrencies,
      )

      if (grossIls === null) {
        continue
      }

      // Only apply Section 102 RSU tax formula to RSU grants; caveat ESPP / options separately.
      if (grantType !== 'rsu') {
        hasUnsupportedGrantType = true
        grantDtos.push({
          id: grant.id,
          provider: grant.provider as 'schwab' | 'trustee',
          grantId: grant.grantId,
          employerSymbol: grant.employerSymbol,
          grantType,
          grantDate: grant.grantDate ?? undefined,
          heldVestedShares,
          unvestedShares: grant.unvestedShares,
          quotePrice: round2(quotePrice),
          quoteCurrency,
          grantPrice,
          grantPriceCurrency,
          effectiveLockupDate,
          isReleased102: !effectiveLockupDate || asOfDate >= effectiveLockupDate,
          taxMethod: 'unsupported_grant_type',
          grossIls: round2(grossIls),
          estimatedTaxIls: null,
          netIls: null,
          earlySaleNetIls: null,
          earlySalePenaltyIls: null,
        })
        continue
      }

      // Check if ordinary income tax was already withheld at vest (sell-to-cover non-102 grant).
      const alreadyWithheldAtVest = grantTranches.some(
        (t) =>
          (t.taxWithheldShares ?? 0) > 0 || (t.taxWithheldAmountMinor ?? 0) > 0,
      )

      // Weighted-average FMV at vest across vested tranches, converted into quoteCurrency.
      let fmvWeightSum = 0
      let fmvWeightedTotal = 0
      for (const t of vestedTranches) {
        if (t.fmvAtVestMinor !== null && t.shares > 0) {
          const fmvInQuoteCcy = convertCurrency(
            fromMinorUnits(t.fmvAtVestMinor),
            t.currency ?? quoteCurrency,
            quoteCurrency,
            fxRatesToIls,
            missingCurrencies,
          )
          if (fmvInQuoteCcy !== null) {
            fmvWeightSum += t.shares
            fmvWeightedTotal += t.shares * fmvInQuoteCcy
          }
        }
      }
      const avgFmvAtVest =
        fmvWeightSum > 0 ? fmvWeightedTotal / fmvWeightSum : undefined

      // Convert grantPrice from grantPriceCurrency into quoteCurrency before Section 102 split.
      const grantPriceInQuoteCcy =
        grantPrice !== undefined
          ? convertCurrency(
              grantPrice,
              grantPriceCurrency,
              quoteCurrency,
              fxRatesToIls,
              missingCurrencies,
            )
          : null

      let taxMethod: EquityGrantTaxMethod
      let post102TaxIls: number

      if (salaryBackedTax) {
        let ordinaryPortionInQuoteCcy = 0
        let gainPortionInQuoteCcy = 0
        if (alreadyWithheldAtVest) {
          taxMethod = 'post_vest_capital_gains'
          const basis = avgFmvAtVest ?? grantPriceInQuoteCcy ?? quotePrice
          gainPortionInQuoteCcy =
            Math.max(0, quotePrice - basis) * heldVestedShares
        } else if (grantPriceInQuoteCcy !== null) {
          taxMethod = 'section_102'
          ordinaryPortionInQuoteCcy =
            Math.min(quotePrice, grantPriceInQuoteCcy) * heldVestedShares
          gainPortionInQuoteCcy =
            Math.max(0, quotePrice - grantPriceInQuoteCcy) * heldVestedShares
        } else if (avgFmvAtVest !== undefined) {
          taxMethod = 'section_102_fmv_fallback'
          usedFmvFallback = true
          ordinaryPortionInQuoteCcy =
            Math.min(quotePrice, avgFmvAtVest) * heldVestedShares
          gainPortionInQuoteCcy =
            Math.max(0, quotePrice - avgFmvAtVest) * heldVestedShares
        } else {
          taxMethod = 'section_102_marginal_fallback'
          usedMarginalFallback = true
          ordinaryPortionInQuoteCcy = grossInQuoteCcy
        }

        const ordinaryPortionIls =
          convertToIls(
            ordinaryPortionInQuoteCcy,
            quoteCurrency,
            fxRatesToIls,
            missingCurrencies,
          ) ?? 0
        const gainPortionIls =
          convertToIls(
            gainPortionInQuoteCcy,
            quoteCurrency,
            fxRatesToIls,
            missingCurrencies,
          ) ?? 0
        post102TaxIls = simulateMarginalTaxEvent({
          taxYear: profile.taxYear,
          baseAnnualGrossIls: profile.annualGrossSalaryIls!,
          creditPoints: profile.taxCreditPoints,
          ordinaryIncomeDeltaIls: ordinaryPortionIls,
          capitalGainsDeltaIls: gainPortionIls,
          capitalGainsBaseRatePct: profile.capitalGainsTaxRatePct,
        }).totalIncrementalTaxIls
      } else {
        let post102TaxInQuoteCcy: number

        if (alreadyWithheldAtVest) {
          taxMethod = 'post_vest_capital_gains'
          const basis = avgFmvAtVest ?? grantPriceInQuoteCcy ?? quotePrice
          const gainPerShare = Math.max(0, quotePrice - basis)
          post102TaxInQuoteCcy = gainPerShare * heldVestedShares * cgRate
        } else if (grantPriceInQuoteCcy !== null) {
          taxMethod = 'section_102'
          const ordinaryPerShare = Math.min(quotePrice, grantPriceInQuoteCcy)
          const gainPerShare = Math.max(0, quotePrice - grantPriceInQuoteCcy)
          post102TaxInQuoteCcy =
            (ordinaryPerShare * ordinaryRate + gainPerShare * cgRate) *
            heldVestedShares
        } else if (avgFmvAtVest !== undefined) {
          taxMethod = 'section_102_fmv_fallback'
          usedFmvFallback = true
          const ordinaryPerShare = Math.min(quotePrice, avgFmvAtVest)
          const gainPerShare = Math.max(0, quotePrice - avgFmvAtVest)
          post102TaxInQuoteCcy =
            (ordinaryPerShare * ordinaryRate + gainPerShare * cgRate) *
            heldVestedShares
        } else {
          taxMethod = 'section_102_marginal_fallback'
          usedMarginalFallback = true
          post102TaxInQuoteCcy = grossInQuoteCcy * ordinaryRate
        }

        post102TaxIls =
          convertToIls(
            post102TaxInQuoteCcy,
            quoteCurrency,
            fxRatesToIls,
            missingCurrencies,
          ) ?? 0
      }

      const post102NetIls = grossIls - post102TaxIls

      const isReleased102 =
        alreadyWithheldAtVest ||
        !effectiveLockupDate ||
        asOfDate >= effectiveLockupDate

      const earlySaleTaxIls = isReleased102
        ? post102TaxIls
        : salaryBackedTax
          ? simulateMarginalTaxEvent({
              taxYear: profile.taxYear,
              baseAnnualGrossIls: profile.annualGrossSalaryIls!,
              creditPoints: profile.taxCreditPoints,
              ordinaryIncomeDeltaIls: grossIls,
              capitalGainsDeltaIls: 0,
              capitalGainsBaseRatePct: profile.capitalGainsTaxRatePct,
            }).totalIncrementalTaxIls
          : grossIls * ordinaryRate
      const earlySaleNetIls = isReleased102
        ? post102NetIls
        : grossIls - earlySaleTaxIls
      const earlySalePenaltyIls = isReleased102
        ? 0
        : Math.max(0, earlySaleTaxIls - post102TaxIls)

      if (isReleased102) {
        vestedReleasedGrossIls += grossIls
        vestedReleasedTaxIls += post102TaxIls
        vestedReleasedNetIls += post102NetIls
      } else {
        vestedLocked102GrossIls += grossIls
        vestedLocked102PostLockupTaxIls += post102TaxIls
        vestedLocked102PostLockupNetIls += post102NetIls
        vestedLocked102EarlySaleNetIls += earlySaleNetIls
      }

      grantDtos.push({
        id: grant.id,
        provider: grant.provider as 'schwab' | 'trustee',
        grantId: grant.grantId,
        employerSymbol: grant.employerSymbol,
        grantType,
        grantDate: grant.grantDate ?? undefined,
        heldVestedShares,
        unvestedShares: grant.unvestedShares,
        quotePrice: round2(quotePrice),
        quoteCurrency,
        grantPrice,
        grantPriceCurrency,
        effectiveLockupDate,
        isReleased102,
        taxMethod,
        grossIls: round2(grossIls),
        estimatedTaxIls: round2(post102TaxIls),
        netIls: round2(post102NetIls),
        earlySaleNetIls: isReleased102 ? null : round2(earlySaleNetIls),
        earlySalePenaltyIls: isReleased102 ? null : round2(earlySalePenaltyIls),
      })
    }

    if (missingEquityQuoteSymbols.size > 0) {
      caveats.push(
        `חסר שער מניה עדכני עבור ${Array.from(missingEquityQuoteSymbols).join(', ')}; מניות אלה לא נכללו בחישוב הנטו.`,
      )
    }
    if (usedFmvFallback) {
      caveats.push(
        'לחלק ממענקי ה-RSU לא הוזן מחיר הענקה (סעיף 102); שווי ההבשלה (FMV) שימש כחלופה זמנית להערכת המס.',
      )
    }
    if (usedMarginalFallback) {
      caveats.push(
        'לחלק ממענקי ה-RSU חסר מחיר הענקה ושווי הבשלה; הוערך מס שולי מלא מטעמי שמרנות.',
      )
    }
    if (hasUnsupportedGrantType) {
      caveats.push(
        'מענקי ESPP או אופציות הוצגו ברוטו בלבד — חישוב מס סעיף 102 ל-RSU אינו חל עליהם.',
      )
    }

    // 5. Pension, Keren Hishtalmut & Gemel LeHashkaa
    const pensionRows = ctx.db
      .select()
      .from(pensionAccounts)
      .where(eq(pensionAccounts.householdId, ctx.householdId))
      .orderBy(desc(pensionAccounts.balanceMinor))
      .all()

    let hishtalmutAccessibleIls = 0
    let hishtalmutLockedIls = 0
    let nextHishtalmutUnlockDate: string | null = null
    let gemelGrossIls = 0
    let gemelEstimatedTaxIls = 0
    let gemelNetIls = 0
    let retirementGrossIls = 0
    let missingHishtalmutLiquidityDate = false
    const pensionDtos: Array<PensionAccountTaxDto> = []

    for (const row of pensionRows) {
      const productType = row.productType as PensionProductType
      const wealthBucket = classifyPensionWealthBucket(
        productType,
        row.liquidityDate ?? undefined,
        asOfDate,
      )
      const grossIls = fromMinorUnits(row.balanceMinor)
      let estimatedTaxIls = 0

      if (productType === 'hishtalmut') {
        if (!row.liquidityDate) {
          missingHishtalmutLiquidityDate = true
        }
        if (wealthBucket === 'accessible') {
          hishtalmutAccessibleIls += grossIls
        } else {
          hishtalmutLockedIls += grossIls
          if (
            row.liquidityDate &&
            (!nextHishtalmutUnlockDate ||
              row.liquidityDate < nextHishtalmutUnlockDate)
          ) {
            nextHishtalmutUnlockDate = row.liquidityDate
          }
        }
      } else if (productType === 'gemel_lehashkaa') {
        estimatedTaxIls = grossIls * gemelRate
        gemelGrossIls += grossIls
        gemelEstimatedTaxIls += estimatedTaxIls
        gemelNetIls += grossIls - estimatedTaxIls
      } else {
        retirementGrossIls += grossIls
      }

      pensionDtos.push({
        id: row.id,
        accountKey: row.accountKey,
        providerName: row.providerName,
        planName: row.planName,
        productType,
        wealthBucket,
        liquidityDate: row.liquidityDate ?? undefined,
        grossIls: round2(grossIls),
        estimatedTaxIls: round2(estimatedTaxIls),
        netIls: round2(grossIls - estimatedTaxIls),
      })
    }

    // 6. Manual Assets & Liabilities (non-liquid: included in total net worth, excluded from accessible liquid wealth)
    const manualRows = ctx.db
      .select()
      .from(manualAssets)
      .where(eq(manualAssets.householdId, ctx.householdId))
      .orderBy(
        asc(manualAssets.side),
        desc(manualAssets.amountMinor),
        desc(manualAssets.updatedAt),
      )
      .all()

    let manualAssetsIls = 0
    let manualLiabilitiesIls = 0
    const manualItems: Array<ManualAssetWealthDto> = []

    for (const row of manualRows) {
      if (!row.includeInNetWorth) continue
      const currency = normalizeProviderCurrency(row.currency)
      const amount = fromMinorUnits(row.amountMinor)
      const converted = convertToIls(
        amount,
        currency,
        fxRatesToIls,
        missingCurrencies,
      )
      if (converted !== null) {
        if (row.side === 'liability') {
          manualLiabilitiesIls += converted
        } else {
          manualAssetsIls += converted
        }
      }
      manualItems.push({
        id: row.id,
        name: row.name,
        kind: row.kind as ManualAssetKind,
        side: row.side as ManualAssetSide,
        amount,
        currency,
        amountIls: converted !== null ? round2(converted) : null,
      })
    }

    const manualNetIls = manualAssetsIls - manualLiabilitiesIls

    if (missingHishtalmutLiquidityDate) {
      caveats.push(
        'לקרן השתלמות אחת או יותר חסר תאריך נזילות בקובץ המסלקה — הונחה כנזילה.',
      )
    }
    if (gemelGrossIls > 0) {
      caveats.push(
        `בקופת גמל להשקעה הופעל שיעור מס אפקטיבי של ${gemelEffectiveTaxRatePct}% (למסלקה אין נתון עלות קרן מקורית).`,
      )
    }
    if (salaryBackedTax) {
      caveats.push(
        `חישוב המס מבוסס על שכר ברוטו שנתי של ${Math.round(profile.annualGrossSalaryIls!).toLocaleString('he-IL')} ₪ (${profile.taxCreditPoints} נק״ז, שנת מס ${profile.taxYear}) כולל מדרגות מס ומס יסף מדויק מעל ${taxTable.surtax.annualThresholdIls.toLocaleString('he-IL')} ₪.`,
      )
    } else if (profile.includeSurtax) {
      caveats.push(
        'כולל מס יסף (תיקון 277: +3% על הכנסה פירותית / +5% על רווחי הון מעל תקרת ההכנסה השנתית).',
      )
    }
    if (missingCurrencies.size > 0) {
      caveats.push(
        `חסרים שערי המרה לשקל עבור: ${Array.from(missingCurrencies).join(', ')}.`,
      )
    }

    const pensionAccessibleGrossIls = hishtalmutAccessibleIls + gemelGrossIls
    const pensionAccessibleNetIls = hishtalmutAccessibleIls + gemelNetIls
    const pensionLockedMediumTermNetIls = hishtalmutLockedIls
    const pensionTotalGrossIls =
      pensionAccessibleGrossIls + hishtalmutLockedIls + retirementGrossIls
    const pensionTotalNetIls =
      pensionAccessibleNetIls + hishtalmutLockedIls + retirementGrossIls

    const totalVestedGrossIls = vestedReleasedGrossIls + vestedLocked102GrossIls
    const totalVestedEstimatedTaxIls =
      vestedReleasedTaxIls + vestedLocked102PostLockupTaxIls
    const totalVestedNetIls =
      vestedReleasedNetIls + vestedLocked102PostLockupNetIls

    const grossExcludingEquityIls =
      bankTotalNetIls + brokerageGrossIls + pensionTotalGrossIls + manualNetIls
    const grossTotalIls = grossExcludingEquityIls + totalVestedGrossIls

    const estimatedTaxExcludingEquityIls =
      brokerageEstimatedTaxIls + gemelEstimatedTaxIls
    const estimatedTaxTotalIls =
      estimatedTaxExcludingEquityIls + totalVestedEstimatedTaxIls

    const netExcludingEquityIls =
      grossExcludingEquityIls - estimatedTaxExcludingEquityIls
    const netTotalIls = grossTotalIls - estimatedTaxTotalIls

    const accessibleGrossIls =
      bankTotalNetIls +
      brokerageGrossIls +
      vestedReleasedGrossIls +
      pensionAccessibleGrossIls
    const accessibleNetIls =
      bankTotalNetIls +
      brokerageNetIls +
      vestedReleasedNetIls +
      pensionAccessibleNetIls
    const freeAccessibleNetIls =
      bankAccessibleNetIls +
      brokerageNetIls +
      vestedReleasedNetIls +
      pensionAccessibleNetIls
    const lockedMediumTermNetIls =
      vestedLocked102PostLockupNetIls + pensionLockedMediumTermNetIls

    return {
      asOfDate,
      profile,
      effectiveRates: {
        ordinaryTaxRatePct,
        capitalGainsTaxRatePct,
        gemelEffectiveTaxRatePct,
      },
      fxRatesToIls,
      bank: {
        checkingGrossIls: round2(checkingGrossIls),
        bankSavingsIls: round2(bankSavingsIls),
        upcomingCardDebitsIls: round2(upcomingCardDebitsIls),
        netCheckingIls: round2(netCheckingIls),
        emergencyFloorIls: round2(emergencyFloorIls),
        lockedEarmarksIls: round2(lockedEarmarksIls),
        freeCheckingIls: round2(freeCheckingIls),
        totalNetIls: round2(bankTotalNetIls),
        accessibleNetIls: round2(bankAccessibleNetIls),
      },
      brokerage: {
        cashIls: round2(brokerageCashIls),
        positionsGrossIls: round2(positionsGrossIls),
        grossIls: round2(brokerageGrossIls),
        netUnrealizedGainIls: round2(netUnrealizedGainIls),
        estimatedTaxIls: round2(brokerageEstimatedTaxIls),
        netIls: round2(brokerageNetIls),
        missingCostBasisCount,
        positions: positionDtos,
      },
      equity: {
        vestedReleasedGrossIls: round2(vestedReleasedGrossIls),
        vestedReleasedTaxIls: round2(vestedReleasedTaxIls),
        vestedReleasedNetIls: round2(vestedReleasedNetIls),
        vestedLocked102GrossIls: round2(vestedLocked102GrossIls),
        vestedLocked102PostLockupTaxIls: round2(vestedLocked102PostLockupTaxIls),
        vestedLocked102PostLockupNetIls: round2(vestedLocked102PostLockupNetIls),
        vestedLocked102EarlySaleNetIls: round2(vestedLocked102EarlySaleNetIls),
        totalVestedGrossIls: round2(totalVestedGrossIls),
        totalVestedEstimatedTaxIls: round2(totalVestedEstimatedTaxIls),
        totalVestedNetIls: round2(totalVestedNetIls),
        unvestedSharesExcluded,
        next102ReleaseDate,
        grants: grantDtos,
      },
      pension: {
        hishtalmutAccessibleIls: round2(hishtalmutAccessibleIls),
        hishtalmutLockedIls: round2(hishtalmutLockedIls),
        nextHishtalmutUnlockDate,
        gemelGrossIls: round2(gemelGrossIls),
        gemelEstimatedTaxIls: round2(gemelEstimatedTaxIls),
        gemelNetIls: round2(gemelNetIls),
        retirementGrossIls: round2(retirementGrossIls),
        accessibleGrossIls: round2(pensionAccessibleGrossIls),
        accessibleNetIls: round2(pensionAccessibleNetIls),
        lockedMediumTermNetIls: round2(pensionLockedMediumTermNetIls),
        totalGrossIls: round2(pensionTotalGrossIls),
        totalNetIls: round2(pensionTotalNetIls),
        accounts: pensionDtos,
      },
      manual: {
        assetsIls: round2(manualAssetsIls),
        liabilitiesIls: round2(manualLiabilitiesIls),
        netIls: round2(manualNetIls),
        items: manualItems,
      },
      totals: {
        grossTotalIls: round2(grossTotalIls),
        grossExcludingEquityIls: round2(grossExcludingEquityIls),
        estimatedTaxTotalIls: round2(estimatedTaxTotalIls),
        netTotalIls: round2(netTotalIls),
        netExcludingEquityIls: round2(netExcludingEquityIls),
        accessibleGrossIls: round2(accessibleGrossIls),
        accessibleNetIls: round2(accessibleNetIls),
        freeAccessibleNetIls: round2(freeAccessibleNetIls),
        lockedMediumTermNetIls: round2(lockedMediumTermNetIls),
        retirementGrossIls: round2(retirementGrossIls),
      },
      caveats,
    } satisfies NetWealthBreakdownDto
  },
)
