import { attachCardDetails } from './mobileCards.ts'
import {
  getOperatingTimeline,
  listAccounts,
  listRecurringCharges,
} from '@tuck/backend'
import {
  MAX_SNAPSHOT_TRANSACTIONS,
  normalizeProviderCurrency,
} from '@tuck/shared'
import { mobileSnapshotSchema } from '@tuck/shared/mobile'
import { z } from 'zod'
import { redactSensitiveText } from './adapter.ts'
import { buildTuckSnapshot, formatIsraelDate } from './snapshotBuilder.ts'
import type { TuckSnapshot } from '@tuck/shared'

// MCP v1 intentionally leaves monthlyCashflows unknown. Read only the desktop
// aggregates needed by the phone, independently of the capped ledger.
const cashflow = z.object({
  income: z.object({ actual: z.number() }),
  spending: z.object({ operating: z.number(), oneOff: z.number() }),
  categories: z.array(z.object({ category: z.string(), amount: z.number() })),
  forwardCash: z.object({
    upcomingDebits: z.array(
      z.object({
        chargeDate: z.iso.date().nullable(),
        amountIls: z.number().nullable(),
      }),
    ),
  }),
  untranslatedCurrencies: z.array(z.string()),
})

function projectWealth(snapshot: TuckSnapshot) {
  const {
    bank,
    brokerage,
    equity,
    manual,
    pension,
    totals,
    asOfDate,
    fxRatesToIls,
  } = snapshot.netWealth
  // Match the overview's pre-tax total. Never forward arbitrary caveats,
  // which can include tax profile details such as annual salary.
  const notes: Array<string> = ['הסכומים לפני מס משוער.']
  for (const account of snapshot.accounts) {
    const currency = normalizeProviderCurrency(account.currency)
    const balance =
      account.balance == null ? 'לא ידוע' : `${account.balance} ${currency}`
    notes.push(
      `${account.provider} · ${account.accountAlias} · ${balance} · ${account.balanceDate ?? 'תאריך לא ידוע'}`,
    )
  }
  for (const account of snapshot.investmentsAndEquity.brokerageAccounts) {
    const nav =
      account.navInBase == null
        ? 'לא ידוע'
        : `${account.navInBase} ${account.baseCurrency}`
    notes.push(
      `${account.accountAlias} · ${nav} · ${account.navDate ?? 'תאריך לא ידוע'}`,
    )
  }
  for (const account of snapshot.pensionOverview.accounts) {
    notes.push(
      `${account.policyAlias} · ${account.balance} ${account.currency} · ${account.asOfDate}`,
    )
  }
  for (const [currency, quote] of Object.entries(fxRatesToIls)) {
    if (currency !== 'ILS')
      notes.push(`${currency} · ₪${quote.rate} · ${quote.asOfDate}`)
  }
  if (equity.unvestedSharesExcluded)
    notes.push('מניות שטרם הבשילו אינן נכללות.')
  if (equity.grants.some((g) => g.taxMethod === 'missing_quote'))
    notes.push('חסר מחיר מניה. השווי חלקי.')
  if (
    snapshot.netWealth.caveats.some((note) =>
      note.startsWith('חסרים שערי המרה'),
    )
  ) {
    notes.push('חסרים שערי המרה. השווי חלקי.')
  }
  return {
    total: totals.grossTotalIls,
    asOf: asOfDate,
    items: [
      { name: 'בנק לאחר חיובי אשראי', amount: bank.totalNetIls },
      { name: 'השקעות', amount: brokerage.grossIls },
      { name: 'מניות שהבשילו וזמינות', amount: equity.vestedReleasedGrossIls },
      { name: 'מניות שהבשילו וחסומות', amount: equity.vestedLocked102GrossIls },
      { name: 'חיסכון נזיל', amount: pension.accessibleGrossIls },
      { name: 'קרנות השתלמות חסומות', amount: pension.hishtalmutLockedIls },
      { name: 'פנסיה לפרישה', amount: pension.retirementGrossIls },
      ...(manual
        ? [{ name: 'נכסים והתחייבויות נוספים', amount: manual.netIls }]
        : []),
    ],
    notes: notes.map(redactSensitiveText),
  }
}

export function projectMobileSnapshot(snapshot: TuckSnapshot) {
  const { accounts, generatedAt, transactions } = snapshot
  const today = formatIsraelDate(generatedAt)
  const coverage = accounts.map((account) => ({
    name: `${account.provider} · ${account.accountAlias}`,
    date: account.latestCoveredDate?.slice(0, 10) ?? null,
  }))
  for (const connection of snapshot.overview.syncFreshness.connections ?? []) {
    if (connection.enabled && !connection.latestCoveredDate) {
      coverage.push({ name: connection.provider, date: null })
    }
  }
  let partial =
    transactions.length >= MAX_SNAPSHOT_TRANSACTIONS ||
    !coverage.length ||
    coverage.some((source) => !source.date || source.date < today)
  const months = Object.keys(snapshot.monthlyCashflows)
    .sort()
    .reverse()
    .filter((key) =>
      accounts.some(
        (account) =>
          account.latestCoveredDate &&
          account.latestCoveredDate.slice(0, 7) >= key &&
          (account.earliestCoveredDate ?? account.latestCoveredDate).slice(
            0,
            7,
          ) <= key,
      ),
    )
    .map((key, index) => {
      const cf = cashflow.parse(snapshot.monthlyCashflows[key])
      if (cf.untranslatedCurrencies.length) partial = true
      return {
        key,
        income: cf.income.actual,
        operating: cf.spending.operating,
        oneOff: cf.spending.oneOff,
        categories: cf.categories.map(({ category, amount }) => ({
          name: redactSensitiveText(category),
          amount,
        })),
        // Forward cash is repeated on every desktop month.
        debits:
          index > 0
            ? []
            : cf.forwardCash.upcomingDebits.flatMap(
                ({ chargeDate, amountIls }) =>
                  chargeDate && chargeDate >= today && amountIls != null
                    ? [{ date: chargeDate, amount: amountIls }]
                    : [],
              ),
      }
    })
  return mobileSnapshotSchema.parse({
    generatedAt,
    coverage,
    partial,
    months,
    transactions: transactions.map((tx) => ({
      id: tx.id,
      date: formatIsraelDate(tx.date),
      description: redactSensitiveText(tx.description),
      category: redactSensitiveText(tx.category),
      amount: tx.chargedAmount,
      currency: normalizeProviderCurrency(tx.chargedCurrency),
      pending: tx.status === 'pending',
      account: `${tx.provider} · ${tx.accountAlias}`,
      ...(tx.installments
        ? { installment: `${tx.installments.number}/${tx.installments.total}` }
        : {}),
    })),
    wealth: projectWealth(snapshot),
  })
}

export function buildMobileSnapshot(
  ...args: Parameters<typeof buildTuckSnapshot>
) {
  const raw = buildTuckSnapshot(...args)
  const result = projectMobileSnapshot(raw)
  const month = result.months[0]
  if (!month) return result
  const backend = args[0]
  const nowIso = result.generatedAt
  const timeline = backend.runQuery(getOperatingTimeline, {
    month: month.key,
    nowIso,
  })
  const { flow } = timeline
  attachCardDetails(
    result,
    raw,
    backend.runQuery(listAccounts),
    flow.forwardCash.upcomingDebits,
  )
  // Avoid mixing incomplete currency conversions with a spendable balance.
  if (flow.untranslatedCurrencies.length)
    return mobileSnapshotSchema.parse(result)
  const recurring = backend.runQuery(listRecurringCharges, {
    asOfDate: formatIsraelDate(nowIso),
    operatingOnly: true,
  })
  month.plan = variablePlan(timeline, recurring, formatIsraelDate(nowIso))
  return mobileSnapshotSchema.parse(result)
}

export function variablePlan(
  {
    entries,
    flow,
    oneOffMerchants,
  }: ReturnType<typeof getOperatingTimeline.handler>,
  recurring: ReturnType<typeof listRecurringCharges.handler>,
  asOf: string,
) {
  const month = { key: flow.monthKey }
  const active = new Map(
    recurring.items
      .filter((r) => r.status === 'active')
      .map((r) => [r.merchantKey, r]),
  )
  const fixed: NonNullable<
    z.infer<typeof mobileSnapshotSchema>['months'][number]['plan']
  >['fixed'] = []
  const recorded = new Set(oneOffMerchants)
  const categories = new Map<string, number>()
  const daily = Array<number>(flow.daysInMonth + 1).fill(0)
  const previous = new Map<string, number[]>()
  for (const entry of entries) {
    const key = entry.date.slice(0, 7)
    const day = Number(entry.date.slice(-2))
    const charge =
      !entry.installment && entry.minor > 0 && active.get(entry.merchant)
    // Scheduled installments are commitments, not discretionary purchases.
    const installment = entry.installment && entry.minor > 0
    const fixedCost = entry.spendingKind
      ? entry.spendingKind === 'fixed'
      : Boolean(charge || installment)
    if (key !== month.key) {
      const history = previous.get(key) ?? Array<number>(32).fill(0)
      if (!fixedCost) history[day] += entry.minor
      previous.set(key, history)
      continue
    }
    if (charge) recorded.add(entry.merchant)
    if (fixedCost || entry.date > asOf) {
      fixed.push({
        name: redactSensitiveText(
          charge
            ? charge.displayName
            : entry.description.trim() || entry.category,
        ),
        date: entry.date,
        source:
          entry.date > asOf
            ? 'scheduled'
            : entry.pending
              ? 'pending'
              : 'recorded',
        installment,
        paid: !entry.pending && entry.date <= asOf,
        amount: entry.minor / 100,
      })
    } else {
      const name = redactSensitiveText(entry.category)
      categories.set(name, (categories.get(name) ?? 0) + entry.minor)
      daily[day] += entry.minor
    }
  }
  if (flow.isCurrentMonth) {
    const previousMonth = new Date(month.key + '-01T00:00:00Z')
    previousMonth.setUTCDate(0)
    for (const charge of active.values()) {
      if (recorded.has(charge.merchantKey)) continue
      // An active monthly schedule may still point to late last month.
      // Reserve this month's occurrence once. Never add an unpaid arrears balance.
      const priorUnconfirmed =
        charge.cadence === 'monthly' &&
        charge.nextExpectedDate.startsWith(
          previousMonth.toISOString().slice(0, 7),
        )
      if (!priorUnconfirmed && !charge.nextExpectedDate.startsWith(month.key))
        continue
      const day = Math.min(
        flow.daysInMonth,
        Number(charge.lastChargedDate.slice(-2)),
      )
      fixed.push({
        name: redactSensitiveText(charge.displayName),
        date: priorUnconfirmed
          ? month.key + '-' + String(day).padStart(2, '0')
          : charge.nextExpectedDate,
        ...(priorUnconfirmed ? { priorUnconfirmed: true } : {}),
        paid: false,
        source: 'estimated',
        amount: charge.latestAmountIls,
      })
    }
  }
  fixed.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  for (let i = 1; i < daily.length; i++) daily[i] += daily[i - 1]
  const today = flow.dayOfMonth
  const actual = daily.map((value) => value / 100)
  let forecast: number[] | null = null
  if (flow.isCurrentMonth && today < flow.daysInMonth && previous.size === 3) {
    forecast = actual.slice()
    let sum = 0
    for (let i = today + 1; i <= flow.daysInMonth; i++) {
      for (const history of previous.values()) sum += history[i]
      forecast[i] = (daily[today] + Math.round(sum / 3)) / 100
    }
  }
  const averageToDate =
    previous.size === 3
      ? Math.round(
          [...previous.values()].reduce(
            (total, history) =>
              total +
              history.slice(1, today + 1).reduce((sum, v) => sum + v, 0),
            0,
          ) / 3,
        ) / 100
      : undefined
  return {
    incomeSource: flow.income.source,
    incomeConfidence: flow.income.confidence,
    possiblePayerChange: flow.income.possiblePayerChange,
    salaryDay: flow.settings.expectedSalaryDay,
    savingsConfigured: flow.settings.plannedSavings != null,
    ...(averageToDate != null ? { averageToDate } : {}),
    income: flow.income.expected,
    savings: flow.savings.totalCommittedThisMonth,
    checking: flow.forwardCash.checkingBalance,
    daily: actual,
    forecast,
    fixed,
    categories: [...categories]
      .map(([name, minor]) => ({ name, amount: minor / 100 }))
      .sort((a, b) => b.amount - a.amount),
  }
}
