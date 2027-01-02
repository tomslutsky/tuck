// Run with node --experimental-strip-types scripts/check-mobile-forecast.ts.
// Replay by transaction date, using today's annotations. No personal ledger rows are printed.
import {
  createReadOnlyBackend,
  resolveTuckDbPath,
  getOperatingTimeline,
  listRecurringCharges,
} from '@tuck/backend'
import { variablePlan } from '../packages/mcp/src/mobile.ts'
import { formatIsraelDate } from '../packages/mcp/src/snapshotBuilder.ts'

const db = createReadOnlyBackend({ dbPath: resolveTuckDbPath() })
try {
  const date = formatIsraelDate(new Date())
  const start = new Date(date.slice(0, 7) + '-01T12:00:00Z')
  for (let offset = 3; offset > 0; offset--) {
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1 - offset, 0, 12),
    )
    const month = end.toISOString().slice(0, 7)
    const asOf = month + '-15'
    const timeline = db.runQuery(getOperatingTimeline, {
      month,
      nowIso: asOf + 'T12:00:00Z',
      replay: true,
    })
    const closed = db.runQuery(getOperatingTimeline, {
      month,
      nowIso: end.toISOString(),
      replay: true,
    })
    const charges = db.runQuery(listRecurringCharges, {
      asOfDate: asOf,
      operatingOnly: true,
    })
    const plan = variablePlan(timeline, charges, asOf)
    const actual = variablePlan(closed, charges, end.toISOString().slice(0, 10))
    if (
      !plan.forecast ||
      timeline.flow.untranslatedCurrencies.length ||
      closed.flow.untranslatedCurrencies.length
    ) {
      console.log({ month, unavailable: true })
      continue
    }
    const projected = plan.forecast.at(-1)!
    const spent = actual.daily.at(-1)!
    const expectedBalance =
      plan.income -
      plan.savings -
      timeline.flow.spending.oneOff -
      plan.fixed.reduce((sum, i) => sum + i.amount, 0) -
      projected
    const finalBalance =
      closed.flow.income.actual -
      closed.flow.spending.total -
      closed.flow.savings.totalCommittedThisMonth
    console.log({
      month,
      variableError: Math.round(projected - spent),
      variableErrorPct:
        spent > 0 ? Math.round((100 * (projected - spent)) / spent) : null,
      balanceError: Math.round(expectedBalance - finalBalance),
      incomeError: Math.round(plan.income - closed.flow.income.actual),
      fixedError: Math.round(
        plan.fixed.reduce((sum, i) => sum + i.amount, 0) -
          (closed.flow.spending.operating - spent),
      ),
      oneOffError: Math.round(
        timeline.flow.spending.oneOff - closed.flow.spending.oneOff,
      ),
    })
  }
} finally {
  db.close()
}
