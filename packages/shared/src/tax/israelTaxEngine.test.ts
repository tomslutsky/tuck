import { describe, expect, it } from 'vitest'
import {
  calculateIsraeliIncomeTax,
  simulateMarginalTaxEvent,
} from './israelTaxEngine.ts'
import {
  ISRAEL_TAX_TABLES,
  getIsraelTaxTable,
  israelTaxTableSchema,
  israelTaxTablesBundleSchema,
} from './israelTaxTables.ts'
import taxTablesJson from './tax-tables.json' with { type: 'json' }

describe('Israeli Tax Tables & Progressive Tax Engine', () => {
  it('validates mirror tax-tables.json against israelTaxTableSchema and matches built-in tables', () => {
    const parsed = israelTaxTablesBundleSchema.parse(taxTablesJson)

    expect(parsed.schemaVersion).toBe(1)
    expect(israelTaxTableSchema.parse(parsed.tables['2025'])).toEqual(
      ISRAEL_TAX_TABLES[2025],
    )
    expect(israelTaxTableSchema.parse(parsed.tables['2026'])).toEqual(
      ISRAEL_TAX_TABLES[2026],
    )
    expect(getIsraelTaxTable(2025).taxYear).toBe(2025)
    expect(getIsraelTaxTable(2026).taxYear).toBe(2026)
  })

  it('floors income tax at 0 when credit points exceed gross income tax (low income)', () => {
    // ₪60,000/yr => 10% gross income tax = ₪6,000
    // 2.25 credit points * ₪2,904 = ₪6,534 => income tax floored at 0
    const res = calculateIsraeliIncomeTax({
      taxYear: 2026,
      annualGrossIls: 60000,
      creditPoints: 2.25,
    })

    expect(res.grossIncomeTaxIls).toBe(6000)
    expect(res.creditPointsDeductionIls).toBe(6534)
    expect(res.incomeTaxAfterCreditsIls).toBe(0)
    expect(res.surtaxIls).toBe(0)
    // All ₪60,000 is within reduced NI tier (<= ₪90,264/yr): 0.4% NI = 240, 3.1% health = 1,860
    expect(res.bituachLeumiIls).toBe(240)
    expect(res.healthTaxIls).toBe(1860)
    expect(res.totalTaxIls).toBe(2100)
    expect(res.netAnnualIls).toBe(57900)
    expect(res.marginalIncomeTaxRatePct).toBe(10)
    expect(res.marginalCombinedRatePct).toBe(13.5)
  })

  it('computes mid-bracket progressive income tax and full-tier Bituach Leumi accurately', () => {
    // ₪240,000/yr (₪20,000/mo):
    // Bracket 1: 84,120 * 10% = 8,412
    // Bracket 2: (120,720 - 84,120) = 36,600 * 14% = 5,124
    // Bracket 3: (193,800 - 120,720) = 73,080 * 20% = 14,616
    // Bracket 4: (240,000 - 193,800) = 46,200 * 31% = 14,322
    // Gross income tax = 42,474; credits = 6,534 => income tax after credits = 35,940
    const res = calculateIsraeliIncomeTax({
      taxYear: 2026,
      annualGrossIls: 240000,
      creditPoints: 2.25,
    })

    expect(res.grossIncomeTaxIls).toBe(42474)
    expect(res.incomeTaxAfterCreditsIls).toBe(35940)
    expect(res.surtaxIls).toBe(0)
    expect(res.marginalIncomeTaxRatePct).toBe(31)
    // Below NI cap (₪608,340), above reduced ceiling (₪90,264): +7% NI + 5% health = 12%
    expect(res.marginalCombinedRatePct).toBe(43)
    expect(res.aboveBituachLeumiCap).toBe(false)
    expect(res.distanceToSurtaxThresholdIls).toBe(481560)
  })

  it('caps Bituach Leumi and Health Tax at ₪50,695/mo (₪608,340/yr) and applies 0% NI above cap', () => {
    const atCap = calculateIsraeliIncomeTax({
      taxYear: 2026,
      annualGrossIls: 608340,
      creditPoints: 2.25,
    })
    const aboveCap = calculateIsraeliIncomeTax({
      taxYear: 2026,
      annualGrossIls: 700000,
      creditPoints: 2.25,
    })

    // Reduced tier: 90,264; Full tier: 608,340 - 90,264 = 518,076
    // NI: 90,264 * 0.4% + 518,076 * 7% = 361.056 + 36,265.32 = 36,626.38
    // Health: 90,264 * 3.1% + 518,076 * 5% = 2,798.184 + 25,903.80 = 28,701.98
    expect(atCap.bituachLeumiIls).toBeCloseTo(36626.38, 2)
    expect(atCap.healthTaxIls).toBeCloseTo(28701.98, 2)
    expect(aboveCap.bituachLeumiIls).toBe(atCap.bituachLeumiIls)
    expect(aboveCap.healthTaxIls).toBe(atCap.healthTaxIls)
    expect(aboveCap.aboveBituachLeumiCap).toBe(true)
    expect(aboveCap.marginalIncomeTaxRatePct).toBe(47)
    expect(aboveCap.marginalCombinedRatePct).toBe(47)
  })

  it('applies Amendment 277 surtax (+3% on total above ₪721,560; +2% additional ONLY when capital gains alone exceed ₪721,560)', () => {
    // Base salary ₪650,000 (above NI cap ₪608,340, below surtax threshold ₪721,560 by ₪71,560)
    // Add ₪100,000 ordinary bonus + ₪100,000 capital gain:
    // - Ordinary crosses threshold by ₪28,440 (750,000 - 721,560):
    //   * Income tax: 100,000 * 47% = 47,000
    //   * NI/Health: 0 (already above cap)
    //   * Ordinary surtax: 28,440 * 3% = 853.20
    // - Capital gain (₪100,000) sits above total threshold (750k -> 850k) but is below ₪721,560 on its own:
    //   * Base CG tax: 100,000 * 25% = 25,000
    //   * CG surtax: 100,000 * 3% = 3,000 (no +2% capital-only surtax since 100,000 < 721,560)
    const sim = simulateMarginalTaxEvent({
      taxYear: 2026,
      baseAnnualGrossIls: 650000,
      creditPoints: 2.25,
      ordinaryIncomeDeltaIls: 100000,
      capitalGainsDeltaIls: 100000,
    })

    expect(sim.incrementalIncomeTaxIls).toBe(47000)
    expect(sim.incrementalBituachLeumiIls).toBe(0)
    expect(sim.incrementalHealthTaxIls).toBe(0)
    expect(sim.ordinarySurtaxSliceIls).toBe(28440)
    expect(sim.incrementalOrdinarySurtaxIls).toBe(853.2)
    expect(sim.capitalGainsBaseTaxIls).toBe(25000)
    expect(sim.capitalGainsSurtaxSliceIls).toBe(100000)
    expect(sim.incrementalCapitalGainsSurtaxIls).toBe(3000)
    expect(sim.incrementalSurtaxIls).toBe(3853.2)
    expect(sim.totalIncrementalTaxIls).toBe(75853.2)
    expect(sim.netProceedsIls).toBe(124146.8)

    // Large capital gain (₪900,000 alone > ₪721,560) triggers BOTH 3% base surtax + 2% capital-only surtax on ₪178,440
    const largeCg = simulateMarginalTaxEvent({
      taxYear: 2026,
      baseAnnualGrossIls: 400000,
      creditPoints: 2.25,
      ordinaryIncomeDeltaIls: 0,
      capitalGainsDeltaIls: 900000,
    })
    // Total = 1,300,000 => 578,440 above 721,560 * 3% = 17,353.20
    // Capital-only above 721,560 = 178,440 * 2% = 3,568.80
    // Total CG surtax = 20,922
    expect(largeCg.capitalGainsSurtaxSliceIls).toBe(578440)
    expect(largeCg.incrementalCapitalGainsSurtaxIls).toBe(20922)
  })

  it('computes 2-year 50/50 split tax savings when crossing surtax threshold with a Section 102 RSU sale', () => {
    // Base salary ₪650,000; Section 102 RSU sale: ₪50,000 ordinary + ₪150,000 capital gain
    // Single year:
    //   - Ordinary brings income to ₪700,000 (below ₪721,560 => 0 ordinary surtax)
    //   - Capital gain brings total to ₪850,000 => ₪128,440 above threshold * 3% = ₪3,853.20 surtax
    // 2-year split (each year: ₪25,000 ordinary + ₪75,000 capital gain):
    //   - Each year total = ₪750,000 => ₪28,440 above threshold * 3% = ₪853.20 surtax/yr => ₪1,706.40 total
    //   - Tax saved = ₪3,853.20 - ₪1,706.40 = ₪2,146.80!
    const sim = simulateMarginalTaxEvent({
      taxYear: 2026,
      baseAnnualGrossIls: 650000,
      creditPoints: 2.25,
      ordinaryIncomeDeltaIls: 50000,
      capitalGainsDeltaIls: 150000,
    })

    expect(sim.ordinarySurtaxSliceIls).toBe(0)
    expect(sim.capitalGainsSurtaxSliceIls).toBe(128440)
    expect(sim.incrementalCapitalGainsSurtaxIls).toBe(3853.2)
    expect(sim.twoYearSplitComparison.taxSavedIls).toBe(2146.8)
    expect(sim.twoYearSplitComparison.totalTwoYearTaxIls).toBeCloseTo(
      sim.totalIncrementalTaxIls - 2146.8,
      2,
    )
    expect(sim.twoYearSplitComparison.twoYearNetProceedsIls).toBeCloseTo(
      sim.netProceedsIls + 2146.8,
      2,
    )
  })
})
