import { randomUUID } from 'node:crypto'
import { normalizeProviderCurrency } from '@famfin/shared'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getMonthlyCashFlow, toIsraelDateKey } from './cashflow.ts'
import { convertCurrency, loadFxAndSymbolQuotes } from './fx.ts'
import { fromMinorUnits } from './money.ts'
import {
  equityGrants,
  equityVestingTranches,
  normalizedPositions,
  scenarios,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import { getNetWealthBreakdown } from './wealthTax.ts'

const MAX_SCENARIOS_PER_HOUSEHOLD = 50
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export const scenarioMonthlyAdjustmentSchema = z.object({
  label: z.string().trim().min(1).max(80),
  /** Positive = more cash/savings per month; negative = additional monthly cost. */
  monthlyDeltaIls: z.number().min(-1_000_000).max(1_000_000),
  startMonth: z.string().regex(MONTH_KEY_RE),
  endMonth: z.string().regex(MONTH_KEY_RE).optional(),
})

export const scenarioOneOffEventSchema = z.object({
  label: z.string().trim().min(1).max(80),
  /** Negative = outflow, positive = inflow. */
  amountIls: z.number().min(-50_000_000).max(50_000_000),
  date: z.string().regex(ISO_DATE_RE),
})

export const scenarioParamsSchema = z.object({
  version: z.literal(1).default(1),
  /** Explicit monthly rent change vs baseline (positive = paying MORE rent). */
  monthlyRentDeltaIls: z.number().min(-500_000).max(500_000).optional(),
  /** Optional absolute listing monthly rent (e.g. 8500). */
  targetRentIls: z.number().min(0).max(500_000).optional(),
  /** Optional baseline rent override when targetRentIls is used. */
  currentRentIls: z.number().min(0).max(500_000).optional(),
  /** Monthly average arnona change vs baseline (positive = paying MORE arnona). */
  monthlyArnonaDeltaIls: z.number().min(-100_000).max(100_000).optional(),
  /** Optional absolute monthly arnona for display. */
  targetArnonaMonthlyIls: z.number().min(0).max(100_000).optional(),
  /** Move-in date (YYYY-MM-DD). */
  moveDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Permanently burned moving costs (movers, broker fee, painting). */
  oneOffMoveCostIls: z.number().min(0).max(10_000_000).default(0),
  /** Refundable deposit tied up for the new lease (reduces cash/spendable liquidity, not permanently burned). */
  newDepositIls: z.number().min(0).max(10_000_000).default(0),
  /** Date deposit leaves checking (defaults to moveDate; often earlier at lease signing). */
  newDepositDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Refund of previous apartment deposit returning to checking. */
  oldDepositRefundIls: z.number().min(0).max(10_000_000).default(0),
  /** Date previous deposit returns to checking (defaults to moveDate). */
  oldDepositRefundDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Additional dated monthly adjustments (e.g. pause investing, childcare, 2nd salary). */
  monthlyAdjustments: z
    .array(scenarioMonthlyAdjustmentSchema)
    .max(20)
    .default([]),
  /** Additional dated one-off inflows or outflows. */
  oneOffEvents: z.array(scenarioOneOffEventSchema).max(20).default([]),
})

export type ScenarioParams = z.infer<typeof scenarioParamsSchema>
export type ScenarioParamsInput = z.input<typeof scenarioParamsSchema>

export interface ScenarioDto {
  id: string
  name: string
  kind: 'rental' | 'custom'
  notes: string | null
  params: ScenarioParams
  createdBy: 'user' | 'assistant'
  createdAt: number
  updatedAt: number
}

export interface UpsertScenarioInput {
  id?: string
  name: string
  kind?: 'rental' | 'custom'
  notes?: string | null
  params: ScenarioParamsInput
  createdBy?: 'user' | 'assistant'
}

export interface CompareScenariosInput {
  asOfDate?: string
  horizonMonths?: number
  annualRealReturnPct?: number
  usdIlsShockPct?: number
  employerStockShockPct?: number
  includeFutureRsuVesting?: boolean
  targetAmountIls?: number
  adHocScenario?: {
    name: string
    kind?: 'rental' | 'custom'
    params: ScenarioParamsInput
  }
}

export interface CashFloorProjectionDto {
  horizonDays: number
  horizonEndDate: string
  startingCheckingIls: number
  emergencyFloorIls: number
  lowestBalanceIls: number
  lowestBalanceDate: string
  minMarginAboveFloorIls: number
  breachesFloor: boolean
}

export interface ProjectionMonthPointDto {
  month: string
  monthIndex: number
  /** Net-of-tax liquid wealth (excluding tied-up refundable deposit). */
  spendableLiquidNetIls: number
  /** Net-of-tax liquid wealth including refundable deposits. */
  totalLiquidNetIls: number
}

export interface ScenarioProjectionResultDto {
  id: string
  name: string
  kind: 'baseline' | 'rental' | 'custom'
  createdBy: 'system' | 'user' | 'assistant'
  notes: string | null
  params: ScenarioParams | null
  /** Monthly housing cost change vs baseline (positive = more expensive). */
  monthlyHousingDeltaIls: number
  /** Steady-state monthly surplus added to wealth after move (before temporary adjustments). */
  steadyStateMonthlySurplusIls: number
  cashFloor90d: CashFloorProjectionDto
  year1LiquidNetIls: number
  year3LiquidNetIls: number
  year5LiquidNetIls: number
  year1DiffVsBaselineIls: number
  year3DiffVsBaselineIls: number
  year5DiffVsBaselineIls: number
  tiedUpDepositIls: number
  milestone: {
    targetAmountIls: number
    monthsToTarget: number | null
    projectedTargetMonth: string | null
    gapAtHorizonIls: number
  } | null
  maxRentGuidance: {
    cashFloorMaxExtraMonthlyIls: number
    monthlyBreakEvenMaxExtraMonthlyIls: number
    targetMaxExtraMonthlyIls: number | null
    bindingConstraint: 'cash_floor' | 'monthly_break_even' | 'target'
    bindingMaxExtraMonthlyIls: number
    bindingMaxAbsoluteRentIls: number | null
  }
  series: Array<ProjectionMonthPointDto>
}

export interface ScenarioComparisonDto {
  asOfDate: string
  horizonMonths: number
  assumptions: {
    annualRealReturnPct: number
    usdIlsShockPct: number
    employerStockShockPct: number
    includeFutureRsuVesting: boolean
    baselineMonthlyIncomeIls: number
    baselineOperatingSpendingIls: number
    baselineEarmarksMonthlyIls: number
    baselineMonthlyWealthSurplusIls: number
    baselineCurrentRentIls: number | null
    expectedSalaryDay: number
    emergencyFloorIls: number
    startingSpendableNetIls: number
  }
  baseline: ScenarioProjectionResultDto
  scenarios: Array<ScenarioProjectionResultDto>
  caveats: Array<string>
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function shiftIsoDay(isoDate: string, deltaDays: number) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function addMonths(monthKey: string, delta: number) {
  const [yStr, mStr] = monthKey.split('-')
  const total = Number(yStr) * 12 + (Number(mStr) - 1) + delta
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`
}

function daysInMonth(monthKey: string) {
  const [yStr, mStr] = monthKey.split('-')
  return new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate()
}

function dateOnDayOfMonth(monthKey: string, day: number) {
  const clamped = Math.max(1, Math.min(daysInMonth(monthKey), Math.round(day)))
  return `${monthKey}-${String(clamped).padStart(2, '0')}`
}

function parseScenarioRow(row: typeof scenarios.$inferSelect): ScenarioDto {
  const raw = JSON.parse(row.paramsJson) as unknown
  const params = scenarioParamsSchema.parse(raw)
  return {
    id: row.id,
    name: row.name,
    kind: row.kind === 'custom' ? 'custom' : 'rental',
    notes: row.notes ?? null,
    params,
    createdBy: row.createdBy === 'assistant' ? 'assistant' : 'user',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export const listScenarios = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(scenarios)
    .where(eq(scenarios.householdId, ctx.householdId))
    .orderBy(desc(scenarios.updatedAt))
    .all()
  return rows.map(parseScenarioRow)
})

export const upsertScenario = defineMutation(
  (ctx, input: UpsertScenarioInput) => {
    const name = input.name.trim()
    if (!name) throw new Error('שם התרחיש נדרש.')
    const params = scenarioParamsSchema.parse(input.params)
    const kind = input.kind ?? 'rental'
    const createdBy = input.createdBy ?? 'user'
    const notes = input.notes?.trim() || null
    const now = Date.now()

    let existing: typeof scenarios.$inferSelect | undefined
    if (input.id) {
      existing = ctx.db
        .select()
        .from(scenarios)
        .where(
          and(
            eq(scenarios.householdId, ctx.householdId),
            eq(scenarios.id, input.id),
          ),
        )
        .get()
    }
    if (!existing) {
      existing = ctx.db
        .select()
        .from(scenarios)
        .where(
          and(
            eq(scenarios.householdId, ctx.householdId),
            eq(scenarios.name, name),
          ),
        )
        .get()
    }

    if (existing) {
      ctx.db
        .update(scenarios)
        .set({
          name,
          kind,
          notes,
          paramsJson: JSON.stringify(params),
          updatedAt: now,
        })
        .where(eq(scenarios.id, existing.id))
        .run()

      return {
        id: existing.id,
        name,
        kind,
        notes,
        params,
        createdBy: existing.createdBy === 'assistant' ? 'assistant' : 'user',
        createdAt: existing.createdAt,
        updatedAt: now,
      } satisfies ScenarioDto
    }

    const existingCount = ctx.db
      .select({ id: scenarios.id })
      .from(scenarios)
      .where(eq(scenarios.householdId, ctx.householdId))
      .all().length
    if (existingCount >= MAX_SCENARIOS_PER_HOUSEHOLD) {
      throw new Error(
        `ניתן לשמור עד ${MAX_SCENARIOS_PER_HOUSEHOLD} תרחישים במקביל.`,
      )
    }

    const id = randomUUID()
    ctx.db
      .insert(scenarios)
      .values({
        id,
        householdId: ctx.householdId,
        name,
        kind,
        notes,
        paramsJson: JSON.stringify(params),
        createdBy,
        createdAt: now,
        updatedAt: now,
      })
      .run()

    return {
      id,
      name,
      kind,
      notes,
      params,
      createdBy,
      createdAt: now,
      updatedAt: now,
    } satisfies ScenarioDto
  },
)

export const deleteScenario = defineMutation(
  (ctx, input: { id?: string; name?: string }) => {
    if (!input.id && !input.name) {
      throw new Error('נדרש מזהה או שם תרחיש למחיקה.')
    }
    const existing = input.id
      ? ctx.db
          .select({ id: scenarios.id })
          .from(scenarios)
          .where(
            and(
              eq(scenarios.householdId, ctx.householdId),
              eq(scenarios.id, input.id),
            ),
          )
          .get()
      : ctx.db
          .select({ id: scenarios.id })
          .from(scenarios)
          .where(
            and(
              eq(scenarios.householdId, ctx.householdId),
              eq(scenarios.name, input.name!.trim()),
            ),
          )
          .get()

    if (!existing) return { deleted: false }
    ctx.db.delete(scenarios).where(eq(scenarios.id, existing.id)).run()
    return { deleted: true, id: existing.id }
  },
)

function resolveMonthlyHousingDelta(
  params: ScenarioParams | null,
  baselineCurrentRentIls: number | null,
) {
  if (!params) return 0
  let rentDelta = 0
  if (params.monthlyRentDeltaIls !== undefined) {
    rentDelta = params.monthlyRentDeltaIls
  } else if (params.targetRentIls !== undefined) {
    const baseRent = params.currentRentIls ?? baselineCurrentRentIls
    if (baseRent !== null) {
      rentDelta = params.targetRentIls - baseRent
    }
  }
  const arnonaDelta = params.monthlyArnonaDeltaIls ?? 0
  return round2(rentDelta + arnonaDelta)
}

interface SimulationBase {
  asOfDate: string
  horizonMonths: number
  annualRealReturnPct: number
  startingCheckingIls: number
  emergencyFloorIls: number
  expectedSalaryDay: number
  baselineMonthlyIncomeIls: number
  baselineOperatingSpendingIls: number
  baselineEarmarksMonthlyIls: number
  baselineMonthlyWealthSurplusIls: number
  baselineCurrentRentIls: number | null
  startingSpendableNetIls: number
  upcomingDebits: Array<{ date: string; amountIls: number }>
  unlockEventsByMonth: Map<string, number>
  targetAmountIls?: number
}

function simulate90DayCashFloor(
  base: SimulationBase,
  params: ScenarioParams | null,
  monthlyHousingDeltaIls: number,
  extraMonthlyRentTestIls = 0,
): CashFloorProjectionDto {
  const horizonDays = 90
  const startDate = base.asOfDate
  const endDate = shiftIsoDay(startDate, horizonDays)
  const deltaByDate = new Map<string, number>()

  const addDelta = (date: string, amount: number) => {
    if (!amount || date < startDate || date > endDate) return
    deltaByDate.set(date, (deltaByDate.get(date) ?? 0) + amount)
  }

  // Cycle 1: upcoming already-incurred credit card debits on their charge dates
  let lastCycle1CardDate = startDate
  for (const debit of base.upcomingDebits) {
    addDelta(debit.date, -Math.abs(debit.amountIls))
    if (debit.date > lastCycle1CardDate) {
      lastCycle1CardDate = debit.date
    }
  }

  // Monthly recurring inflows & outflows across the 90-day window
  const startMonth = startDate.slice(0, 7)
  const monthsCovered = [
    startMonth,
    addMonths(startMonth, 1),
    addMonths(startMonth, 2),
    addMonths(startMonth, 3),
  ]

  const moveDate = params?.moveDate ?? `${addMonths(startMonth, 1)}-01`
  const moveMonth = moveDate.slice(0, 7)

  for (let i = 0; i < monthsCovered.length; i++) {
    const mk = monthsCovered[i]!
    const salaryDate = dateOnDayOfMonth(mk, base.expectedSalaryDay)
    addDelta(salaryDate, base.baselineMonthlyIncomeIls)

    // Avoid double-counting credit card spending in cycle 1: only start monthly living outflows from month +1 onward
    if (i >= 1) {
      const billingDay = Math.min(base.expectedSalaryDay, 10)
      const livingDate = dateOnDayOfMonth(mk, billingDay)
      addDelta(
        livingDate,
        -(base.baselineOperatingSpendingIls + base.baselineEarmarksMonthlyIls),
      )
    }

    // Scenario housing delta (applies on the 1st of each month >= moveMonth)
    const totalHousingDelta = monthlyHousingDeltaIls + extraMonthlyRentTestIls
    if (totalHousingDelta !== 0 && mk >= moveMonth) {
      const rentDay = mk === moveMonth ? moveDate : `${mk}-01`
      addDelta(rentDay, -totalHousingDelta)
    }

    // Additional dated monthly adjustments
    if (params) {
      for (const adj of params.monthlyAdjustments) {
        if (mk >= adj.startMonth && (!adj.endMonth || mk <= adj.endMonth)) {
          addDelta(`${mk}-01`, adj.monthlyDeltaIls)
        }
      }
    }
  }

  // Scenario one-off & deposit cash movements
  if (params) {
    if (params.oneOffMoveCostIls > 0) {
      addDelta(moveDate, -params.oneOffMoveCostIls)
    }
    if (params.newDepositIls > 0) {
      addDelta(params.newDepositDate ?? moveDate, -params.newDepositIls)
    }
    if (params.oldDepositRefundIls > 0) {
      addDelta(
        params.oldDepositRefundDate ?? moveDate,
        params.oldDepositRefundIls,
      )
    }
    for (const ev of params.oneOffEvents) {
      addDelta(ev.date, ev.amountIls)
    }
  }

  let balance = base.startingCheckingIls
  let lowestBalance = balance
  let lowestDate = startDate

  for (let dayOffset = 0; dayOffset <= horizonDays; dayOffset++) {
    const day = shiftIsoDay(startDate, dayOffset)
    const delta = deltaByDate.get(day)
    if (delta !== undefined) {
      balance += delta
    }
    if (balance < lowestBalance) {
      lowestBalance = balance
      lowestDate = day
    }
  }

  const minMargin = lowestBalance - base.emergencyFloorIls
  return {
    horizonDays,
    horizonEndDate: endDate,
    startingCheckingIls: round2(base.startingCheckingIls),
    emergencyFloorIls: round2(base.emergencyFloorIls),
    lowestBalanceIls: round2(lowestBalance),
    lowestBalanceDate: lowestDate,
    minMarginAboveFloorIls: round2(minMargin),
    breachesFloor: minMargin < 0,
  }
}

function simulateScenario(
  base: SimulationBase,
  meta: {
    id: string
    name: string
    kind: 'baseline' | 'rental' | 'custom'
    createdBy: 'system' | 'user' | 'assistant'
    notes: string | null
    params: ScenarioParams | null
  },
  baselineResult?: ScenarioProjectionResultDto,
): ScenarioProjectionResultDto {
  const params = meta.params
  const monthlyHousingDeltaIls = resolveMonthlyHousingDelta(
    params,
    base.baselineCurrentRentIls,
  )
  const steadyStateMonthlySurplusIls = round2(
    base.baselineMonthlyWealthSurplusIls - monthlyHousingDeltaIls,
  )

  const cashFloor90d = simulate90DayCashFloor(
    base,
    params,
    monthlyHousingDeltaIls,
  )

  const startMonth = base.asOfDate.slice(0, 7)
  const moveMonth = (
    params?.moveDate ?? `${addMonths(startMonth, 1)}-01`
  ).slice(0, 7)
  const depositMonth = (
    params?.newDepositDate ??
    params?.moveDate ??
    `${addMonths(startMonth, 1)}-01`
  ).slice(0, 7)
  const refundMonth = (
    params?.oldDepositRefundDate ??
    params?.moveDate ??
    `${addMonths(startMonth, 1)}-01`
  ).slice(0, 7)

  const monthlyReturnRate =
    base.annualRealReturnPct !== 0
      ? Math.pow(1 + base.annualRealReturnPct / 100, 1 / 12) - 1
      : 0

  let spendableLiquid = base.startingSpendableNetIls
  let tiedUpDeposit = 0
  const series: Array<ProjectionMonthPointDto> = [
    {
      month: startMonth,
      monthIndex: 0,
      spendableLiquidNetIls: round2(spendableLiquid),
      totalLiquidNetIls: round2(spendableLiquid),
    },
  ]

  let monthsToTarget: number | null =
    base.targetAmountIls !== undefined && spendableLiquid >= base.targetAmountIls
      ? 0
      : null
  let projectedTargetMonth: string | null =
    monthsToTarget === 0 ? startMonth : null

  for (let m = 1; m <= base.horizonMonths; m++) {
    const mk = addMonths(startMonth, m)

    if (monthlyReturnRate !== 0 && spendableLiquid > 0) {
      spendableLiquid *= 1 + monthlyReturnRate
    }

    let monthlyFlow = base.baselineMonthlyWealthSurplusIls
    if (mk >= moveMonth) {
      monthlyFlow -= monthlyHousingDeltaIls
    }

    if (params) {
      for (const adj of params.monthlyAdjustments) {
        if (mk >= adj.startMonth && (!adj.endMonth || mk <= adj.endMonth)) {
          monthlyFlow += adj.monthlyDeltaIls
        }
      }
      if (params.oneOffMoveCostIls > 0 && mk === moveMonth) {
        monthlyFlow -= params.oneOffMoveCostIls
      }
      if (params.newDepositIls > 0 && mk === depositMonth) {
        monthlyFlow -= params.newDepositIls
        tiedUpDeposit += params.newDepositIls
      }
      if (params.oldDepositRefundIls > 0 && mk === refundMonth) {
        monthlyFlow += params.oldDepositRefundIls
        tiedUpDeposit = Math.max(0, tiedUpDeposit - params.oldDepositRefundIls)
      }
      for (const ev of params.oneOffEvents) {
        if (ev.date.slice(0, 7) === mk) {
          monthlyFlow += ev.amountIls
        }
      }
    }

    const unlocked = base.unlockEventsByMonth.get(mk) ?? 0
    spendableLiquid += monthlyFlow + unlocked

    series.push({
      month: mk,
      monthIndex: m,
      spendableLiquidNetIls: round2(spendableLiquid),
      totalLiquidNetIls: round2(spendableLiquid + tiedUpDeposit),
    })

    if (
      base.targetAmountIls !== undefined &&
      monthsToTarget === null &&
      spendableLiquid >= base.targetAmountIls
    ) {
      monthsToTarget = m
      projectedTargetMonth = mk
    }
  }

  const atMonth = (idx: number) =>
    series[Math.min(idx, series.length - 1)]!.spendableLiquidNetIls
  const year1LiquidNetIls = atMonth(12)
  const year3LiquidNetIls = atMonth(36)
  const year5LiquidNetIls = atMonth(60)

  const year1DiffVsBaselineIls = baselineResult
    ? round2(year1LiquidNetIls - baselineResult.year1LiquidNetIls)
    : 0
  const year3DiffVsBaselineIls = baselineResult
    ? round2(year3LiquidNetIls - baselineResult.year3LiquidNetIls)
    : 0
  const year5DiffVsBaselineIls = baselineResult
    ? round2(year5LiquidNetIls - baselineResult.year5LiquidNetIls)
    : 0

  const horizonLiquid = series.at(-1)!.spendableLiquidNetIls
  const milestone =
    base.targetAmountIls !== undefined
      ? {
          targetAmountIls: round2(base.targetAmountIls),
          monthsToTarget,
          projectedTargetMonth,
          gapAtHorizonIls: round2(
            Math.max(0, base.targetAmountIls - horizonLiquid),
          ),
        }
      : null

  // Inverse max-rent guidance:
  // 1) Cash-floor ceiling over the 90-day window (count how many rent payments hit before lowest date, or binary search)
  let cashFloorMaxExtra = 0
  if (cashFloor90d.minMarginAboveFloorIls >= 0) {
    let lo = 0
    let hi = 200_000
    for (let iter = 0; iter < 22; iter++) {
      const mid = (lo + hi) / 2
      const test = simulate90DayCashFloor(
        base,
        params,
        monthlyHousingDeltaIls,
        mid,
      )
      if (!test.breachesFloor) lo = mid
      else hi = mid
    }
    cashFloorMaxExtra = Math.floor(lo)
  } else {
    // Already breaching: negative headroom
    cashFloorMaxExtra = Math.round(cashFloor90d.minMarginAboveFloorIls)
  }

  // 2) Monthly break-even ceiling
  const monthlyBreakEvenMaxExtra = Math.round(steadyStateMonthlySurplusIls)

  // 3) Target milestone ceiling (if targetAmountIls specified, solve extra monthly rent that still hits target by horizon)
  let targetMaxExtra: number | null = null
  if (base.targetAmountIls !== undefined) {
    const surplusAtHorizon = horizonLiquid - base.targetAmountIls
    const activeMonths = Math.max(1, base.horizonMonths)
    targetMaxExtra = Math.round(surplusAtHorizon / activeMonths)
  }

  let bindingConstraint: 'cash_floor' | 'monthly_break_even' | 'target' =
    'monthly_break_even'
  let bindingMaxExtra = monthlyBreakEvenMaxExtra
  if (cashFloorMaxExtra < bindingMaxExtra) {
    bindingConstraint = 'cash_floor'
    bindingMaxExtra = cashFloorMaxExtra
  }
  if (targetMaxExtra !== null && targetMaxExtra < bindingMaxExtra) {
    bindingConstraint = 'target'
    bindingMaxExtra = targetMaxExtra
  }

  const currentEffectiveRent =
    params?.targetRentIls ??
    (base.baselineCurrentRentIls !== null
      ? base.baselineCurrentRentIls + monthlyHousingDeltaIls
      : null)
  const bindingMaxAbsoluteRentIls =
    currentEffectiveRent !== null
      ? Math.max(0, round2(currentEffectiveRent + bindingMaxExtra))
      : null

  return {
    id: meta.id,
    name: meta.name,
    kind: meta.kind,
    createdBy: meta.createdBy,
    notes: meta.notes,
    params,
    monthlyHousingDeltaIls,
    steadyStateMonthlySurplusIls,
    cashFloor90d,
    year1LiquidNetIls,
    year3LiquidNetIls,
    year5LiquidNetIls,
    year1DiffVsBaselineIls,
    year3DiffVsBaselineIls,
    year5DiffVsBaselineIls,
    tiedUpDepositIls: round2(tiedUpDeposit),
    milestone,
    maxRentGuidance: {
      cashFloorMaxExtraMonthlyIls: cashFloorMaxExtra,
      monthlyBreakEvenMaxExtraMonthlyIls: monthlyBreakEvenMaxExtra,
      targetMaxExtraMonthlyIls: targetMaxExtra,
      bindingConstraint,
      bindingMaxExtraMonthlyIls: bindingMaxExtra,
      bindingMaxAbsoluteRentIls,
    },
    series,
  }
}

export const compareScenarios = defineQuery(
  (ctx, input: CompareScenariosInput = {}) => {
    const asOfDate =
      input.asOfDate ?? toIsraelDateKey(new Date().toISOString())
    const horizonMonths = Math.max(
      12,
      Math.min(84, Math.round(input.horizonMonths ?? 60)),
    )
    const annualRealReturnPct = input.annualRealReturnPct ?? 0
    const usdIlsShockPct = input.usdIlsShockPct ?? 0
    const employerStockShockPct = input.employerStockShockPct ?? 0
    const includeFutureRsuVesting = Boolean(input.includeFutureRsuVesting)

    const netWealth = getNetWealthBreakdown.handler(ctx, {
      asOfDate,
      usdIlsShockPct,
      employerStockShockPct,
    })
    const cf = getMonthlyCashFlow.handler(ctx, {
      month: asOfDate.slice(0, 7),
      nowIso: asOfDate,
    })

    // Derive stable monthly baseline from settings or 3m averages (never Math.max with current-month spike)
    const baselineMonthlyIncomeIls =
      cf.settings.expectedMonthlyIncome ??
      (cf.income.avg3m > 0 ? cf.income.avg3m : cf.income.actual)
    const baselineOperatingSpendingIls =
      cf.settings.variableBudget ??
      (cf.spending.avg3m > 0 ? cf.spending.avg3m : cf.spending.operating)
    const baselineEarmarksMonthlyIls = cf.earmarks.totalContributionsThisMonth
    const baselineMonthlyWealthSurplusIls = round2(
      baselineMonthlyIncomeIls -
        baselineOperatingSpendingIls -
        baselineEarmarksMonthlyIls,
    )

    // Build future unlock events map (YYYY-MM -> net ILS unlocking into spendable liquid wealth)
    const unlockEventsByMonth = new Map<string, number>()
    const addUnlock = (monthKey: string, amountIls: number) => {
      if (amountIls <= 0) return
      unlockEventsByMonth.set(
        monthKey,
        (unlockEventsByMonth.get(monthKey) ?? 0) + amountIls,
      )
    }

    // 1. Locked Keren Hishtalmut unlocks tax-free on liquidityDate
    for (const acc of netWealth.pension.accounts) {
      if (
        acc.productType === 'hishtalmut' &&
        acc.wealthBucket === 'locked_medium_term' &&
        acc.liquidityDate &&
        acc.liquidityDate > asOfDate
      ) {
        addUnlock(acc.liquidityDate.slice(0, 7), acc.netIls)
      }
    }

    // 2. Locked vested Section 102 RSUs unlock at post-102 net value on effectiveLockupDate
    for (const grant of netWealth.equity.grants) {
      if (
        !grant.isReleased102 &&
        grant.effectiveLockupDate &&
        grant.effectiveLockupDate > asOfDate &&
        grant.netIls !== null
      ) {
        addUnlock(grant.effectiveLockupDate.slice(0, 7), grant.netIls)
      }
    }

    // 3. Optional future unvested RSU vesting (respecting both vestDate AND 102 lockup!)
    if (includeFutureRsuVesting) {
      const grants = ctx.db
        .select()
        .from(equityGrants)
        .where(eq(equityGrants.householdId, ctx.householdId))
        .all()
      const tranches = ctx.db
        .select()
        .from(equityVestingTranches)
        .where(eq(equityVestingTranches.householdId, ctx.householdId))
        .all()

      const grantById = new Map(grants.map((g) => [g.grantId, g]))
      const ordinaryRate = netWealth.effectiveRates.ordinaryTaxRatePct / 100
      const cgRate = netWealth.effectiveRates.capitalGainsTaxRatePct / 100
      const stockShockFactor = Math.max(0.05, 1 + employerStockShockPct / 100)

      // Lookup live symbol quotes directly from latest Yahoo quotes, falling back to position marks
      // so newly granted or fully-sold grants with heldVestedShares <= 0 are still valued accurately.
      const { symbolPrices } = loadFxAndSymbolQuotes(
        ctx.db,
        ctx.householdId,
        asOfDate,
      )
      const quoteBySymbol = new Map<
        string,
        { price: number; currency: string }
      >()
      for (const [sym, q] of symbolPrices) {
        quoteBySymbol.set(sym, {
          price: q.price * stockShockFactor,
          currency: q.currency,
        })
      }
      const positionRows = ctx.db
        .select({
          symbol: normalizedPositions.symbol,
          markPrice: normalizedPositions.markPrice,
          currency: normalizedPositions.currency,
          asOfDate: normalizedPositions.asOfDate,
          updatedAt: normalizedPositions.updatedAt,
        })
        .from(normalizedPositions)
        .where(eq(normalizedPositions.householdId, ctx.householdId))
        .orderBy(
          desc(normalizedPositions.asOfDate),
          desc(normalizedPositions.updatedAt),
        )
        .all()
      for (const pos of positionRows) {
        const sym = pos.symbol.toUpperCase()
        if (
          !quoteBySymbol.has(sym) &&
          pos.markPrice !== null &&
          pos.markPrice > 0
        ) {
          quoteBySymbol.set(sym, {
            price: pos.markPrice * stockShockFactor,
            currency: normalizeProviderCurrency(pos.currency),
          })
        }
      }

      for (const t of tranches) {
        if (t.status !== 'unvested' || t.vestDate <= asOfDate || t.shares <= 0)
          continue
        const grant = grantById.get(t.grantId)
        if (!grant || grant.grantType !== 'rsu') continue
        const quote = quoteBySymbol.get(grant.employerSymbol.toUpperCase())
        if (!quote) continue
        const fx = netWealth.fxRatesToIls[quote.currency]
        if (!fx) continue

        // Unlocks on max(vestDate, 102 release date)
        const lockupDate =
          t.section102ReleaseDate ?? grant.section102LockupDate ?? t.vestDate
        const unlockDate = lockupDate > t.vestDate ? lockupDate : t.vestDate

        const grossInCcy = t.shares * quote.price
        let taxInCcy: number
        const grantPriceInQuoteCcy =
          grant.grantPriceMinor !== null
            ? convertCurrency(
                fromMinorUnits(grant.grantPriceMinor),
                grant.grantPriceCurrency ?? quote.currency,
                quote.currency,
                netWealth.fxRatesToIls,
              )
            : null
        if (grantPriceInQuoteCcy !== null) {
          const ordinary = Math.min(quote.price, grantPriceInQuoteCcy) * t.shares
          const gain = Math.max(0, quote.price - grantPriceInQuoteCcy) * t.shares
          taxInCcy = ordinary * ordinaryRate + gain * cgRate
        } else {
          // Conservative marginal tax fallback when grant price is missing
          taxInCcy = grossInCcy * ordinaryRate
        }
        const netIls = (grossInCcy - taxInCcy) * fx.rate
        addUnlock(unlockDate.slice(0, 7), netIls)
      }
    }

    // Build cycle-1 upcoming card debits with conservative default chargeDate
    const fallbackDebitDate = shiftIsoDay(cf.forwardCash.nextSalaryDate, -1)
    const upcomingDebits = cf.forwardCash.upcomingDebits.map((d) => ({
      date: d.chargeDate ?? fallbackDebitDate,
      amountIls: Math.abs(d.amountIls ?? d.amount),
    }))

    const simBase: SimulationBase = {
      asOfDate,
      horizonMonths,
      annualRealReturnPct,
      startingCheckingIls: netWealth.bank.checkingGrossIls,
      emergencyFloorIls: netWealth.bank.emergencyFloorIls,
      expectedSalaryDay: cf.settings.expectedSalaryDay,
      baselineMonthlyIncomeIls,
      baselineOperatingSpendingIls,
      baselineEarmarksMonthlyIls,
      baselineMonthlyWealthSurplusIls,
      baselineCurrentRentIls: netWealth.profile.currentMonthlyRent,
      startingSpendableNetIls: netWealth.totals.freeAccessibleNetIls,
      upcomingDebits,
      unlockEventsByMonth,
      targetAmountIls: input.targetAmountIls,
    }

    const baseline = simulateScenario(simBase, {
      id: 'baseline',
      name: 'להישאר (בסיס)',
      kind: 'baseline',
      createdBy: 'system',
      notes: null,
      params: null,
    })

    const savedRows = listScenarios.handler(ctx)
    const scenarioResults = savedRows.map((s) =>
      simulateScenario(
        simBase,
        {
          id: s.id,
          name: s.name,
          kind: s.kind,
          createdBy: s.createdBy,
          notes: s.notes,
          params: s.params,
        },
        baseline,
      ),
    )

    if (input.adHocScenario) {
      const parsedAdHoc = scenarioParamsSchema.parse(input.adHocScenario.params)
      scenarioResults.unshift(
        simulateScenario(
          simBase,
          {
            id: 'ad-hoc',
            name: input.adHocScenario.name,
            kind: input.adHocScenario.kind ?? 'rental',
            createdBy: 'assistant',
            notes: null,
            params: parsedAdHoc,
          },
          baseline,
        ),
      )
    }

    const caveats = [...netWealth.caveats]
    if (annualRealReturnPct === 0) {
      caveats.push(
        'תחזית ההון מניחה תשואה ריאלית של 0% (צבירה שמרנית בלבד).',
      )
    }
    if (baselineMonthlyIncomeIls === 0) {
      caveats.push(
        'לא זוהתה הכנסה חודשית ממוצעת או מוגדרת — מומלץ להגדיר הכנסה צפויה בהגדרות התזרים.',
      )
    }

    return {
      asOfDate,
      horizonMonths,
      assumptions: {
        annualRealReturnPct,
        usdIlsShockPct,
        employerStockShockPct,
        includeFutureRsuVesting,
        baselineMonthlyIncomeIls: round2(baselineMonthlyIncomeIls),
        baselineOperatingSpendingIls: round2(baselineOperatingSpendingIls),
        baselineEarmarksMonthlyIls: round2(baselineEarmarksMonthlyIls),
        baselineMonthlyWealthSurplusIls,
        baselineCurrentRentIls: netWealth.profile.currentMonthlyRent,
        expectedSalaryDay: cf.settings.expectedSalaryDay,
        emergencyFloorIls: netWealth.bank.emergencyFloorIls,
        startingSpendableNetIls: netWealth.totals.freeAccessibleNetIls,
      },
      baseline,
      scenarios: scenarioResults,
      caveats,
    } satisfies ScenarioComparisonDto
  },
)
