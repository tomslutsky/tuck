import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { getMonthlyCashFlow, toIsraelDateKey } from './cashflow.ts'
import { compareScenarios, listScenarios } from './projections.ts'
import { visitSnapshots } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import { getNetWealthBreakdown } from './wealthTax.ts'
import type { QueryCtx } from './server.ts'

export const visitScenarioBaselineSchema = z.object({
  id: z.string(),
  name: z.string(),
  cashFloorIls: z.number(),
  endingNetWorthIls: z.number(),
  breachesFloor: z.boolean().optional(),
})

export const visitBaselineSchema = z.object({
  version: z.literal(1),
  monthKey: z.string().regex(/^\d{4}-\d{2}$/),
  monthlyOperatingSpentIls: z.number(),
  monthlyIncomeIls: z.number(),
  forwardCashFloorIls: z.number(),
  uncategorizedCount: z.number().int().nonnegative(),
  accessibleNetWorthIls: z.number(),
  totalNetWorthIls: z.number(),
  usdIlsRate: z.number().nullable(),
  scenarios: z.array(visitScenarioBaselineSchema),
})

export type VisitScenarioBaseline = z.infer<typeof visitScenarioBaselineSchema>
export type VisitBaseline = z.infer<typeof visitBaselineSchema>

export type VisitDiffChangeKind =
  | 'spending'
  | 'cash_floor'
  | 'uncategorized'
  | 'net_worth'
  | 'fx'
  | 'scenario'

export type VisitDiffLinkTo =
  | '/cashflow'
  | '/transactions'
  | '/scenarios'
  | '/investments'
  | '/accounts'

export interface VisitDiffChangeDto {
  id: string
  kind: VisitDiffChangeKind
  severity: 'info' | 'warning'
  headlineHe: string
  detailHe?: string
  linkTo: VisitDiffLinkTo
}

export interface VisitDiffInput {
  /** Optional ISO date YYYY-MM-DD (Asia/Jerusalem) for deterministic evaluation/tests. */
  asOfDate?: string
}

export interface VisitDiffDto {
  hasBaseline: boolean
  baselineCapturedAt: number | null
  baseline: VisitBaseline | null
  changes: Array<VisitDiffChangeDto>
  currentSnapshot: VisitBaseline
}

export interface AcknowledgeVisitDiffResult {
  capturedAt: number
  snapshot: VisitBaseline
}

const MIN_SPENDING_CHANGE_ILS = 100
const MIN_CASH_FLOOR_CHANGE_ILS = 500
const MIN_NET_WORTH_CHANGE_ILS = 1000
const MIN_FX_CHANGE_ILS = 0.02
const MIN_SCENARIO_CASH_FLOOR_CHANGE_ILS = 500
const MIN_SCENARIO_NET_WORTH_CHANGE_ILS = 1000

const KIND_PRIORITY: Record<VisitDiffChangeKind, number> = {
  cash_floor: 0,
  scenario: 1,
  spending: 2,
  uncategorized: 3,
  fx: 4,
  net_worth: 5,
}

const WHOLE_NUMBER_FMT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function round4(n: number) {
  return Math.round(n * 10_000) / 10_000
}

function formatWholeIls(amount: number) {
  return `₪${WHOLE_NUMBER_FMT.format(Math.round(Math.abs(amount)))}`
}

function formatSignedWholeIls(delta: number) {
  const prefix = delta > 0 ? '+' : delta < 0 ? '−' : ''
  return `${prefix}${formatWholeIls(delta)}`
}

function captureLiveVisitBaseline(
  ctx: Pick<QueryCtx, 'db' | 'householdId'>,
  input?: VisitDiffInput,
) {
  const asOfDate =
    input?.asOfDate ?? toIsraelDateKey(new Date().toISOString())
  const monthKey = asOfDate.slice(0, 7)

  const cf = getMonthlyCashFlow.handler(ctx, {
    month: monthKey,
    nowIso: asOfDate,
  })
  const netWealth = getNetWealthBreakdown.handler(ctx, { asOfDate })

  const savedScenarios = listScenarios.handler(ctx)
  const scenarioSnapshots: Array<VisitScenarioBaseline> =
    savedScenarios.length > 0
      ? compareScenarios
          .handler(ctx, { asOfDate })
          .scenarios.map((s) => ({
            id: s.id,
            name: s.name,
            cashFloorIls: round2(s.cashFloor90d.lowestBalanceIls),
            endingNetWorthIls: round2(s.year5LiquidNetIls),
            breachesFloor: s.cashFloor90d.breachesFloor,
          }))
      : []

  const usdEntry = netWealth.fxRatesToIls['USD']

  return visitBaselineSchema.parse({
    version: 1,
    monthKey: cf.monthKey,
    monthlyOperatingSpentIls: round2(cf.spending.operating),
    monthlyIncomeIls: round2(cf.income.actual),
    forwardCashFloorIls: round2(cf.forwardCash.freeAboveFloor),
    uncategorizedCount: cf.spending.uncategorizedCount,
    accessibleNetWorthIls: round2(netWealth.totals.accessibleNetIls),
    totalNetWorthIls: round2(netWealth.totals.netTotalIls),
    usdIlsRate: usdEntry ? round4(usdEntry.rate) : null,
    scenarios: scenarioSnapshots,
  })
}

interface RankedChange {
  change: VisitDiffChangeDto
  magnitude: number
}

export function computeVisitDiffChanges(
  baseline: VisitBaseline,
  current: VisitBaseline,
) {
  const ranked: Array<RankedChange> = []

  // 1. Forward cash floor change or breach
  const floorDelta = round2(
    current.forwardCashFloorIls - baseline.forwardCashFloorIls,
  )
  const newlyBreached =
    baseline.forwardCashFloorIls >= 0 && current.forwardCashFloorIls < 0
  const worsenedBreach =
    current.forwardCashFloorIls < 0 && floorDelta <= -MIN_SPENDING_CHANGE_ILS
  const recoveredFromBreach =
    baseline.forwardCashFloorIls < 0 && current.forwardCashFloorIls >= 0

  if (newlyBreached || worsenedBreach) {
    ranked.push({
      magnitude: Math.abs(floorDelta) + Math.abs(current.forwardCashFloorIls),
      change: {
        id: 'cash_floor:breach',
        kind: 'cash_floor',
        severity: 'warning',
        headlineHe: `יתרת העו״ש החזויה ירדה מתחת לסכום החירום (${formatWholeIls(current.forwardCashFloorIls)} חסר)`,
        detailHe: `שינוי של ${formatSignedWholeIls(floorDelta)} מהביקור האחרון`,
        linkTo: '/cashflow',
      },
    })
  } else if (recoveredFromBreach) {
    ranked.push({
      magnitude: Math.abs(floorDelta),
      change: {
        id: 'cash_floor:recovered',
        kind: 'cash_floor',
        severity: 'info',
        headlineHe: 'יתרת העו״ש החזויה חזרה מעל סכום החירום',
        detailHe: `מרווח חזוי כעת: ${formatWholeIls(current.forwardCashFloorIls)}`,
        linkTo: '/cashflow',
      },
    })
  } else if (Math.abs(floorDelta) >= MIN_CASH_FLOOR_CHANGE_ILS) {
    ranked.push({
      magnitude: Math.abs(floorDelta),
      change: {
        id: 'cash_floor:shift',
        kind: 'cash_floor',
        severity: 'info',
        headlineHe: `המרווח מעל סכום החירום ${floorDelta > 0 ? 'עלה' : 'ירד'} ב־${formatWholeIls(floorDelta)}`,
        detailHe: `מרווח חזוי כעת: ${formatWholeIls(current.forwardCashFloorIls)}`,
        linkTo: '/cashflow',
      },
    })
  }

  // 2. Monthly operating spending jump/drop (same calendar month only)
  if (current.monthKey === baseline.monthKey) {
    const spendDelta = round2(
      current.monthlyOperatingSpentIls - baseline.monthlyOperatingSpentIls,
    )
    if (Math.abs(spendDelta) >= MIN_SPENDING_CHANGE_ILS) {
      ranked.push({
        magnitude: Math.abs(spendDelta),
        change: {
          id: `spending:${current.monthKey}`,
          kind: 'spending',
          severity: 'info',
          headlineHe: `הוצאות החודש ${spendDelta > 0 ? 'עלו' : 'ירדו'} ב־${formatWholeIls(spendDelta)}`,
          detailHe: `סה״כ ${formatWholeIls(current.monthlyOperatingSpentIls)} הוצאות שוטפות החודש`,
          linkTo: '/cashflow',
        },
      })
    }
  }

  // 3. New uncategorized transactions waiting for review
  const newUncategorized =
    current.monthKey === baseline.monthKey
      ? current.uncategorizedCount - baseline.uncategorizedCount
      : current.uncategorizedCount

  if (newUncategorized > 0) {
    ranked.push({
      magnitude: newUncategorized * 500,
      change: {
        id: `uncategorized:${current.monthKey}`,
        kind: 'uncategorized',
        severity: 'info',
        headlineHe:
          newUncategorized === 1
            ? 'תנועה חדשה אחת ממתינה לסיווג'
            : `${newUncategorized} תנועות חדשות ממתינות לסיווג`,
        ...(current.uncategorizedCount > newUncategorized
          ? {
              detailHe: `סה״כ ${current.uncategorizedCount} תנועות ללא קטגוריה החודש`,
            }
          : {}),
        linkTo: '/transactions',
      },
    })
  }

  // 4. Saved scenario impact
  const baselineScenarioById = new Map(
    baseline.scenarios.map((s) => [s.id, s]),
  )
  for (const cur of current.scenarios) {
    const prev = baselineScenarioById.get(cur.id)
    if (!prev) continue

    const cashFloorDelta = round2(cur.cashFloorIls - prev.cashFloorIls)
    const endingDelta = round2(cur.endingNetWorthIls - prev.endingNetWorthIls)
    const scenarioNewlyBreached =
      prev.breachesFloor === false && cur.breachesFloor === true

    if (scenarioNewlyBreached) {
      ranked.push({
        magnitude: Math.abs(cashFloorDelta) + Math.abs(endingDelta),
        change: {
          id: `scenario:${cur.id}:breach`,
          kind: 'scenario',
          severity: 'warning',
          headlineHe: `התרחיש "${cur.name}" חורג כעת מרצפת המזומן`,
          detailHe: `רצפת מזומן חזויה: ${formatWholeIls(cur.cashFloorIls)}`,
          linkTo: '/scenarios',
        },
      })
    } else if (Math.abs(cashFloorDelta) >= MIN_SCENARIO_CASH_FLOOR_CHANGE_ILS) {
      ranked.push({
        magnitude: Math.abs(cashFloorDelta),
        change: {
          id: `scenario:${cur.id}:cash_floor`,
          kind: 'scenario',
          severity: cur.breachesFloor && cashFloorDelta < 0 ? 'warning' : 'info',
          headlineHe: `רצפת המזומן בתרחיש "${cur.name}" ${cashFloorDelta > 0 ? 'עלתה' : 'ירדה'} ב־${formatWholeIls(cashFloorDelta)}`,
          detailHe: `הון צפוי ל־5 שנים: ${formatWholeIls(cur.endingNetWorthIls)}`,
          linkTo: '/scenarios',
        },
      })
    } else if (Math.abs(endingDelta) >= MIN_SCENARIO_NET_WORTH_CHANGE_ILS) {
      ranked.push({
        magnitude: Math.abs(endingDelta),
        change: {
          id: `scenario:${cur.id}:ending_nw`,
          kind: 'scenario',
          severity: 'info',
          headlineHe: `ההון הצפוי בתרחיש "${cur.name}" ${endingDelta > 0 ? 'עלה' : 'ירד'} ב־${formatWholeIls(endingDelta)}`,
          detailHe: `הון צפוי ל־5 שנים: ${formatWholeIls(cur.endingNetWorthIls)}`,
          linkTo: '/scenarios',
        },
      })
    }
  }

  // 5. USD/ILS FX rate material move
  if (baseline.usdIlsRate !== null && current.usdIlsRate !== null) {
    const fxDelta = round4(current.usdIlsRate - baseline.usdIlsRate)
    if (Math.abs(fxDelta) >= MIN_FX_CHANGE_ILS) {
      ranked.push({
        magnitude: Math.abs(fxDelta) * 10_000,
        change: {
          id: 'fx:USD_ILS',
          kind: 'fx',
          severity: 'info',
          headlineHe: `שער הדולר ${fxDelta > 0 ? 'עלה' : 'ירד'} ל־₪${current.usdIlsRate.toFixed(2)}`,
          detailHe: `שינוי של ${fxDelta > 0 ? '+' : '−'}${Math.abs(fxDelta).toFixed(2)} ₪`,
          linkTo: '/investments',
        },
      })
    }
  }

  // 6. Accessible or total net worth material move
  const accessibleDelta = round2(
    current.accessibleNetWorthIls - baseline.accessibleNetWorthIls,
  )
  const totalDelta = round2(
    current.totalNetWorthIls - baseline.totalNetWorthIls,
  )

  if (Math.abs(accessibleDelta) >= MIN_NET_WORTH_CHANGE_ILS) {
    ranked.push({
      magnitude: Math.abs(accessibleDelta),
      change: {
        id: 'net_worth:accessible',
        kind: 'net_worth',
        severity: 'info',
        headlineHe: `ההון הנגיש ${accessibleDelta > 0 ? 'עלה' : 'ירד'} ב־${formatWholeIls(accessibleDelta)}`,
        detailHe: `הון נגיש נטו כעת: ${formatWholeIls(current.accessibleNetWorthIls)}`,
        linkTo: '/accounts',
      },
    })
  } else if (Math.abs(totalDelta) >= MIN_NET_WORTH_CHANGE_ILS) {
    ranked.push({
      magnitude: Math.abs(totalDelta),
      change: {
        id: 'net_worth:total',
        kind: 'net_worth',
        severity: 'info',
        headlineHe: `סך ההון נטו ${totalDelta > 0 ? 'עלה' : 'ירד'} ב־${formatWholeIls(totalDelta)}`,
        detailHe: `סך ההון נטו כעת: ${formatWholeIls(current.totalNetWorthIls)}`,
        linkTo: '/investments',
      },
    })
  }

  ranked.sort((a, b) => {
    const sevDiff =
      (a.change.severity === 'warning' ? 0 : 1) -
      (b.change.severity === 'warning' ? 0 : 1)
    if (sevDiff !== 0) return sevDiff
    const kindDiff = KIND_PRIORITY[a.change.kind] - KIND_PRIORITY[b.change.kind]
    if (kindDiff !== 0) return kindDiff
    if (b.magnitude !== a.magnitude) return b.magnitude - a.magnitude
    return a.change.id.localeCompare(b.change.id)
  })

  return ranked.map((r) => r.change)
}

function parseStoredBaseline(snapshotJson: string) {
  try {
    const raw: unknown = JSON.parse(snapshotJson)
    const parsed = visitBaselineSchema.safeParse(raw)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export const getVisitDiff = defineQuery(
  (ctx, input: VisitDiffInput = {}): VisitDiffDto => {
    const currentSnapshot = captureLiveVisitBaseline(ctx, input)
    const row = ctx.db
      .select()
      .from(visitSnapshots)
      .where(eq(visitSnapshots.householdId, ctx.householdId))
      .get()

    if (!row) {
      return {
        hasBaseline: false,
        baselineCapturedAt: null,
        baseline: null,
        changes: [],
        currentSnapshot,
      }
    }

    const baseline = parseStoredBaseline(row.snapshotJson)
    if (!baseline) {
      return {
        hasBaseline: false,
        baselineCapturedAt: null,
        baseline: null,
        changes: [],
        currentSnapshot,
      }
    }

    const changes = computeVisitDiffChanges(baseline, currentSnapshot)
    return {
      hasBaseline: true,
      baselineCapturedAt: row.capturedAt,
      baseline,
      changes,
      currentSnapshot,
    }
  },
)

export const acknowledgeVisitDiff = defineMutation(
  (ctx, input: VisitDiffInput = {}): AcknowledgeVisitDiffResult => {
    const snapshot = captureLiveVisitBaseline(ctx, input)
    const capturedAt = Date.now()
    const snapshotJson = JSON.stringify(snapshot)

    ctx.db
      .insert(visitSnapshots)
      .values({
        id: randomUUID(),
        householdId: ctx.householdId,
        capturedAt,
        version: snapshot.version,
        snapshotJson,
      })
      .onConflictDoUpdate({
        target: visitSnapshots.householdId,
        set: {
          capturedAt,
          version: snapshot.version,
          snapshotJson,
        },
      })
      .run()

    return {
      capturedAt,
      snapshot,
    }
  },
  { domain: 'visitDiff' },
)
