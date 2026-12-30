import { getIsraelTaxTable } from './israelTaxTables.ts'
import type { IsraelTaxTable } from './israelTaxTables.ts'

export interface IsraeliIncomeTaxInput {
  taxYear?: number
  annualGrossIls: number
  creditPoints?: number
}

export interface TaxBracketBreakdown {
  fromIls: number
  toIls: number | null
  ratePct: number
  taxableInBracketIls: number
  taxIls: number
}

export interface IsraeliIncomeTaxResult {
  taxYear: number
  annualGrossIls: number
  creditPoints: number
  brackets: Array<TaxBracketBreakdown>
  grossIncomeTaxIls: number
  creditPointsDeductionIls: number
  incomeTaxAfterCreditsIls: number
  surtaxIls: number
  bituachLeumiIls: number
  healthTaxIls: number
  totalTaxIls: number
  netAnnualIls: number
  netMonthlyIls: number
  effectiveTaxRatePct: number
  marginalIncomeTaxRatePct: number
  marginalCombinedRatePct: number
  surtaxThresholdIls: number
  distanceToSurtaxThresholdIls: number
  aboveSurtaxThresholdIls: number
  bituachLeumiAnnualCapIls: number
  aboveBituachLeumiCap: boolean
}

export interface MarginalTaxEventInput {
  taxYear?: number
  baseAnnualGrossIls: number
  creditPoints?: number
  ordinaryIncomeDeltaIls?: number
  capitalGainsDeltaIls?: number
  /** Base real capital gains tax rate (%). Defaults to table standard (25%). */
  capitalGainsBaseRatePct?: number
}

export interface TwoYearSplitComparison {
  singleYearTaxIls: number
  perYearSplitTaxIls: number
  totalTwoYearTaxIls: number
  taxSavedIls: number
  twoYearNetProceedsIls: number
  twoYearEffectiveTaxRatePct: number
}

export interface MarginalTaxEventResult {
  taxYear: number
  baseAnnualGrossIls: number
  creditPoints: number
  ordinaryIncomeDeltaIls: number
  capitalGainsDeltaIls: number
  totalEventGrossIls: number
  baseSummary: IsraeliIncomeTaxResult
  incrementalIncomeTaxIls: number
  incrementalBituachLeumiIls: number
  incrementalHealthTaxIls: number
  incrementalOrdinarySurtaxIls: number
  capitalGainsBaseTaxIls: number
  incrementalCapitalGainsSurtaxIls: number
  incrementalSurtaxIls: number
  totalIncrementalTaxIls: number
  netProceedsIls: number
  effectiveEventTaxRatePct: number
  ordinarySurtaxSliceIls: number
  capitalGainsSurtaxSliceIls: number
  twoYearSplitComparison: TwoYearSplitComparison
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function computeIncomeTaxInternal(
  table: IsraelTaxTable,
  annualGrossIls: number,
  creditPoints: number,
) {
  const gross = Math.max(0, annualGrossIls)
  const points = Math.max(0, creditPoints)

  let prevBound = 0
  let grossIncomeTax = 0
  const brackets: Array<TaxBracketBreakdown> = []
  let marginalIncomeTaxRatePct = table.incomeTaxBrackets[0]?.ratePct ?? 10

  for (const bracket of table.incomeTaxBrackets) {
    const upper = bracket.upToIls
    const taxableInBracket =
      upper === null
        ? Math.max(0, gross - prevBound)
        : Math.max(0, Math.min(gross, upper) - prevBound)
    const taxInBracket = taxableInBracket * (bracket.ratePct / 100)
    grossIncomeTax += taxInBracket

    brackets.push({
      fromIls: prevBound,
      toIls: upper,
      ratePct: bracket.ratePct,
      taxableInBracketIls: round2(taxableInBracket),
      taxIls: round2(taxInBracket),
    })

    if (upper === null || gross < upper) {
      if (gross >= prevBound) {
        marginalIncomeTaxRatePct = bracket.ratePct
      }
    }

    if (upper !== null) {
      prevBound = upper
    }
  }

  // Exact marginal income tax rate on the next shekel
  const nextShekelBracket =
    table.incomeTaxBrackets.find(
      (b) => b.upToIls === null || gross < b.upToIls,
    ) ?? table.incomeTaxBrackets[table.incomeTaxBrackets.length - 1]!
  marginalIncomeTaxRatePct = nextShekelBracket.ratePct

  const creditPointsDeduction = points * table.creditPoint.annualValueIls
  const incomeTaxAfterCredits = Math.max(
    0,
    grossIncomeTax - creditPointsDeduction,
  )

  const surtaxThreshold = table.surtax.annualThresholdIls
  const aboveSurtaxThreshold = Math.max(0, gross - surtaxThreshold)
  const distanceToSurtaxThreshold = Math.max(0, surtaxThreshold - gross)
  const surtax = aboveSurtaxThreshold * (table.surtax.ordinaryRatePct / 100)

  const reducedAnnualCeiling =
    table.nationalInsurance.reducedTierMonthlyCeilingIls * 12
  const annualNiCap = table.nationalInsurance.monthlyCapIls * 12

  const tier1Base = Math.min(gross, reducedAnnualCeiling)
  const tier2Base = Math.max(
    0,
    Math.min(gross, annualNiCap) - reducedAnnualCeiling,
  )

  const bituachLeumi =
    tier1Base * (table.nationalInsurance.reducedNiRatePct / 100) +
    tier2Base * (table.nationalInsurance.fullNiRatePct / 100)
  const healthTax =
    tier1Base * (table.nationalInsurance.reducedHealthRatePct / 100) +
    tier2Base * (table.nationalInsurance.fullHealthRatePct / 100)

  const totalTax = incomeTaxAfterCredits + surtax + bituachLeumi + healthTax
  const netAnnual = Math.max(0, gross - totalTax)
  const netMonthly = netAnnual / 12
  const effectiveTaxRatePct = gross > 0 ? (totalTax / gross) * 100 : 0

  let marginalNiHealthRatePct = 0
  if (gross < reducedAnnualCeiling) {
    marginalNiHealthRatePct =
      table.nationalInsurance.reducedNiRatePct +
      table.nationalInsurance.reducedHealthRatePct
  } else if (gross < annualNiCap) {
    marginalNiHealthRatePct =
      table.nationalInsurance.fullNiRatePct +
      table.nationalInsurance.fullHealthRatePct
  }
  const marginalSurtaxRatePct =
    gross >= surtaxThreshold ? table.surtax.ordinaryRatePct : 0
  const marginalCombinedRatePct =
    marginalIncomeTaxRatePct + marginalNiHealthRatePct + marginalSurtaxRatePct

  return {
    raw: {
      gross,
      points,
      grossIncomeTax,
      creditPointsDeduction,
      incomeTaxAfterCredits,
      surtax,
      bituachLeumi,
      healthTax,
      totalTax,
      netAnnual,
      netMonthly,
      effectiveTaxRatePct,
      marginalIncomeTaxRatePct,
      marginalCombinedRatePct,
      surtaxThreshold,
      distanceToSurtaxThreshold,
      aboveSurtaxThreshold,
      annualNiCap,
    },
    dto: {
      taxYear: table.taxYear,
      annualGrossIls: round2(gross),
      creditPoints: round2(points),
      brackets,
      grossIncomeTaxIls: round2(grossIncomeTax),
      creditPointsDeductionIls: round2(creditPointsDeduction),
      incomeTaxAfterCreditsIls: round2(incomeTaxAfterCredits),
      surtaxIls: round2(surtax),
      bituachLeumiIls: round2(bituachLeumi),
      healthTaxIls: round2(healthTax),
      totalTaxIls: round2(totalTax),
      netAnnualIls: round2(netAnnual),
      netMonthlyIls: round2(netMonthly),
      effectiveTaxRatePct: round2(effectiveTaxRatePct),
      marginalIncomeTaxRatePct: round2(marginalIncomeTaxRatePct),
      marginalCombinedRatePct: round2(marginalCombinedRatePct),
      surtaxThresholdIls: surtaxThreshold,
      distanceToSurtaxThresholdIls: round2(distanceToSurtaxThreshold),
      aboveSurtaxThresholdIls: round2(aboveSurtaxThreshold),
      bituachLeumiAnnualCapIls: annualNiCap,
      aboveBituachLeumiCap: gross >= annualNiCap,
    } satisfies IsraeliIncomeTaxResult,
  }
}

export function calculateIsraeliIncomeTax(
  input: IsraeliIncomeTaxInput,
): IsraeliIncomeTaxResult {
  const table = getIsraelTaxTable(input.taxYear)
  const creditPoints =
    input.creditPoints ?? table.creditPoint.defaultResidentPoints
  return computeIncomeTaxInternal(table, input.annualGrossIls, creditPoints).dto
}

function computeSingleYearEventInternal(
  table: IsraelTaxTable,
  baseAnnualGrossIls: number,
  creditPoints: number,
  ordinaryIncomeDeltaIls: number,
  capitalGainsDeltaIls: number,
  capitalGainsBaseRatePct: number,
) {
  const baseGross = Math.max(0, baseAnnualGrossIls)
  const ordinaryDelta = Math.max(0, ordinaryIncomeDeltaIls)
  const cgDelta = Math.max(0, capitalGainsDeltaIls)
  const totalEventGross = ordinaryDelta + cgDelta

  const base = computeIncomeTaxInternal(table, baseGross, creditPoints)
  const afterOrdinary = computeIncomeTaxInternal(
    table,
    baseGross + ordinaryDelta,
    creditPoints,
  )

  const incrementalIncomeTax =
    afterOrdinary.raw.incomeTaxAfterCredits - base.raw.incomeTaxAfterCredits
  const incrementalBituachLeumi =
    afterOrdinary.raw.bituachLeumi - base.raw.bituachLeumi
  const incrementalHealthTax = afterOrdinary.raw.healthTax - base.raw.healthTax
  const incrementalOrdinarySurtax = afterOrdinary.raw.surtax - base.raw.surtax

  const surtaxThreshold = table.surtax.annualThresholdIls
  const ordinarySurtaxSlice =
    Math.max(0, baseGross + ordinaryDelta - surtaxThreshold) -
    Math.max(0, baseGross - surtaxThreshold)

  const totalAfterOrdinary = baseGross + ordinaryDelta
  const totalAfterAll = totalAfterOrdinary + cgDelta
  const capitalGainsSurtaxSlice =
    Math.max(0, totalAfterAll - surtaxThreshold) -
    Math.max(0, totalAfterOrdinary - surtaxThreshold)

  const capitalGainsBaseTax = cgDelta * (capitalGainsBaseRatePct / 100)
  // Amendment 277 (2025):
  // - 3% surtax applies to total taxable income (ordinary + capital) above ₪721,560.
  // - Additional +2% surtax applies ONLY to capital income exceeding ₪721,560 on its own.
  const capitalGainsAdditionalSurtaxSlice = Math.max(
    0,
    cgDelta - surtaxThreshold,
  )
  const incrementalCapitalGainsSurtax =
    capitalGainsSurtaxSlice * (table.surtax.ordinaryRatePct / 100) +
    capitalGainsAdditionalSurtaxSlice *
      (table.surtax.additionalCapitalGainsRatePct / 100)

  const incrementalSurtax =
    incrementalOrdinarySurtax + incrementalCapitalGainsSurtax
  const totalIncrementalTax =
    incrementalIncomeTax +
    incrementalBituachLeumi +
    incrementalHealthTax +
    capitalGainsBaseTax +
    incrementalSurtax

  const netProceeds = totalEventGross - totalIncrementalTax
  const effectiveEventTaxRatePct =
    totalEventGross > 0 ? (totalIncrementalTax / totalEventGross) * 100 : 0

  return {
    baseDto: base.dto,
    totalEventGross,
    incrementalIncomeTax,
    incrementalBituachLeumi,
    incrementalHealthTax,
    incrementalOrdinarySurtax,
    capitalGainsBaseTax,
    incrementalCapitalGainsSurtax,
    incrementalSurtax,
    totalIncrementalTax,
    netProceeds,
    effectiveEventTaxRatePct,
    ordinarySurtaxSlice,
    capitalGainsSurtaxSlice,
  }
}

export function simulateMarginalTaxEvent(
  input: MarginalTaxEventInput,
): MarginalTaxEventResult {
  const table = getIsraelTaxTable(input.taxYear)
  const creditPoints =
    input.creditPoints ?? table.creditPoint.defaultResidentPoints
  const baseGross = Math.max(0, input.baseAnnualGrossIls)
  const ordinaryDelta = Math.max(0, input.ordinaryIncomeDeltaIls ?? 0)
  const cgDelta = Math.max(0, input.capitalGainsDeltaIls ?? 0)
  const cgBaseRatePct =
    input.capitalGainsBaseRatePct ?? table.capitalGains.standardRatePct

  const singleYear = computeSingleYearEventInternal(
    table,
    baseGross,
    creditPoints,
    ordinaryDelta,
    cgDelta,
    cgBaseRatePct,
  )

  const halfYear = computeSingleYearEventInternal(
    table,
    baseGross,
    creditPoints,
    ordinaryDelta / 2,
    cgDelta / 2,
    cgBaseRatePct,
  )

  const totalTwoYearTax = halfYear.totalIncrementalTax * 2
  const taxSaved = singleYear.totalIncrementalTax - totalTwoYearTax
  const twoYearNetProceeds = singleYear.totalEventGross - totalTwoYearTax
  const twoYearEffectiveTaxRatePct =
    singleYear.totalEventGross > 0
      ? (totalTwoYearTax / singleYear.totalEventGross) * 100
      : 0

  return {
    taxYear: table.taxYear,
    baseAnnualGrossIls: round2(baseGross),
    creditPoints: round2(creditPoints),
    ordinaryIncomeDeltaIls: round2(ordinaryDelta),
    capitalGainsDeltaIls: round2(cgDelta),
    totalEventGrossIls: round2(singleYear.totalEventGross),
    baseSummary: singleYear.baseDto,
    incrementalIncomeTaxIls: round2(singleYear.incrementalIncomeTax),
    incrementalBituachLeumiIls: round2(singleYear.incrementalBituachLeumi),
    incrementalHealthTaxIls: round2(singleYear.incrementalHealthTax),
    incrementalOrdinarySurtaxIls: round2(singleYear.incrementalOrdinarySurtax),
    capitalGainsBaseTaxIls: round2(singleYear.capitalGainsBaseTax),
    incrementalCapitalGainsSurtaxIls: round2(
      singleYear.incrementalCapitalGainsSurtax,
    ),
    incrementalSurtaxIls: round2(singleYear.incrementalSurtax),
    totalIncrementalTaxIls: round2(singleYear.totalIncrementalTax),
    netProceedsIls: round2(singleYear.netProceeds),
    effectiveEventTaxRatePct: round2(singleYear.effectiveEventTaxRatePct),
    ordinarySurtaxSliceIls: round2(singleYear.ordinarySurtaxSlice),
    capitalGainsSurtaxSliceIls: round2(singleYear.capitalGainsSurtaxSlice),
    twoYearSplitComparison: {
      singleYearTaxIls: round2(singleYear.totalIncrementalTax),
      perYearSplitTaxIls: round2(halfYear.totalIncrementalTax),
      totalTwoYearTaxIls: round2(totalTwoYearTax),
      taxSavedIls: round2(taxSaved),
      twoYearNetProceedsIls: round2(twoYearNetProceeds),
      twoYearEffectiveTaxRatePct: round2(twoYearEffectiveTaxRatePct),
    },
  }
}
