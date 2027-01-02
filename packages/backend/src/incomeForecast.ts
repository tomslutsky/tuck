interface IncomeEntry {
  date: string
  account: string
  source: string
  amountMinor: number
}

interface ForecastInput {
  month: string
  asOf: string
  entries: readonly IncomeEntry[]
}

interface Payment {
  month: number
  day: number
  amount: number
}

type Reason =
  | 'month_closed'
  | 'no_recurring_history'
  | 'established_income'
  | 'limited_history'
  | 'possible_payer_change'
  | 'missing_regular_payment'
  | 'irregular_receipts'
  | 'actual_receipts'
  | 'atypical_current_receipt'

const HISTORY_MONTHS = 9
const DAY_GRACE = 7

function monthNumber(date: string) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
}

function median(amounts: number[]) {
  const sorted = amounts.sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

function similarAmount(left: number, right: number) {
  return Math.max(left, right) <= 1.25 * Math.min(left, right)
}

function findRegularPayments(history: Payment[]) {
  let best: Payment[] = []
  for (const anchor of history) {
    // History is sorted newest first, then by distance-independent tie breakers.
    const byMonth = new Map<number, Payment>()
    for (const payment of history) {
      if (!similarAmount(payment.amount, anchor.amount)) continue
      const previous = byMonth.get(payment.month)
      if (
        !previous ||
        Math.abs(payment.amount - anchor.amount) <
          Math.abs(previous.amount - anchor.amount)
      ) {
        byMonth.set(payment.month, payment)
      }
    }

    const matches = [...byMonth.values()]
    const first = matches.at(-1)!
    const last = matches[0]
    // Two widely spaced deposits at the same amount do not establish monthly pay.
    if (
      matches.length < 2 ||
      matches.length * 3 < (last.month - first.month + 1) * 2
    )
      continue
    if (
      matches.length > best.length ||
      (matches.length === best.length && last.month > best[0].month)
    ) {
      best = matches
    }
  }
  return best
}

/** Estimates the full target month from prefiltered income in Israel calendar dates. */
export function forecastIncome({ month, asOf, entries }: ForecastInput) {
  const target = monthNumber(month)
  const cutoff = monthNumber(asOf)
  const cutoffDay = Number(asOf.slice(8, 10))
  const cutoffMonthEnd = new Date(
    Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)), 0),
  ).getUTCDate()
  const monthClosed =
    target < cutoff || (target === cutoff && cutoffDay === cutoffMonthEnd)
  const lastComplete = cutoffDay === cutoffMonthEnd ? cutoff : cutoff - 1
  const historyStart = Math.min(target, cutoff + 1) - HISTORY_MONTHS
  const byAccount = new Map<string, Map<string, Payment[]>>()
  const reasons = new Set<Reason>()
  let actualMinor = 0

  for (const entry of entries) {
    if (entry.date > asOf) continue
    const paymentMonth = monthNumber(entry.date)
    if (paymentMonth > target || paymentMonth < historyStart) continue
    if (paymentMonth === target) actualMinor += entry.amountMinor
    if (monthClosed) continue

    const sources = byAccount.get(entry.account) ?? new Map<string, Payment[]>()
    byAccount.set(entry.account, sources)
    const payments = sources.get(entry.source) ?? []
    sources.set(entry.source, payments)
    payments.push({
      month: paymentMonth,
      day: Number(entry.date.slice(8, 10)),
      amount: entry.amountMinor,
    })
  }

  if (actualMinor > 0) reasons.add('actual_receipts')
  let projectedMinor = 0
  let inferredSources = 0

  if (monthClosed) {
    reasons.add('month_closed')
  } else {
    for (const sources of byAccount.values()) {
      const profiles = [...sources.values()].map((payments) => {
        payments.sort(
          (a, b) => b.month - a.month || a.amount - b.amount || a.day - b.day,
        )
        const history = payments.filter((payment) => payment.month < target)
        const receipts = payments.filter((payment) => payment.month === target)
        const regular = findRegularPayments(history)
        return { history, receipts, regular }
      })

      for (const { history, receipts, regular } of profiles) {
        let expected = 0
        let latestDay = 0
        if (regular.length > 0) {
          expected = median(regular.map((payment) => payment.amount))
          latestDay = Math.max(...regular.map((payment) => payment.day))
          const paidNormally = receipts.some((payment) =>
            similarAmount(payment.amount, expected),
          )
          if (history.length > regular.length) reasons.add('irregular_receipts')
          if (regular[0].month < lastComplete && !paidNormally) {
            reasons.add('missing_regular_payment')
            continue
          }
          reasons.add(
            regular.length >= 3 ? 'established_income' : 'limited_history',
          )
        } else {
          const [latest, first] = history
          if (
            history.length === 2 &&
            latest.month === first.month + 1 &&
            latest.month >= lastComplete &&
            first.amount <= latest.amount * 0.65 &&
            Math.abs(first.day - latest.day) <= DAY_GRACE &&
            profiles.filter(
              (profile) =>
                profile.regular.length >= 3 &&
                // Avoid turning two unrelated small credits into replacement pay.
                latest.amount >=
                  median(profile.regular.map((p) => p.amount)) / 2 &&
                profile.regular[0].month < first.month &&
                profile.regular[0].month >= first.month - 2 &&
                profile.history.every(
                  (payment) => payment.month < first.month,
                ) &&
                profile.receipts.length === 0,
            ).length === 1
          ) {
            expected = latest.amount
            latestDay = latest.day
            reasons.add('possible_payer_change')
          } else {
            if (history.length > 0 || receipts.length > 0)
              reasons.add('irregular_receipts')
            continue
          }
        }

        inferredSources++
        if (receipts.length > 0) {
          // An existing deposit could already settle this month's pay.
          if (
            !receipts.some((payment) => similarAmount(payment.amount, expected))
          ) {
            reasons.add('atypical_current_receipt')
          }
          continue
        }
        if (target === cutoff && cutoffDay > latestDay + DAY_GRACE) {
          reasons.add('missing_regular_payment')
          continue
        }
        projectedMinor += expected
      }
    }

    if (inferredSources === 0) reasons.add('no_recurring_history')
  }

  let confidence: 'low' | 'medium' | 'high' = 'low'
  if (monthClosed) {
    confidence = 'high'
  } else if (inferredSources > 0) {
    confidence =
      reasons.has('possible_payer_change') ||
      reasons.has('limited_history') ||
      reasons.has('missing_regular_payment') ||
      reasons.has('irregular_receipts') ||
      reasons.has('atypical_current_receipt')
        ? 'medium'
        : 'high'
    if (projectedMinor === 0 && actualMinor === 0) confidence = 'low'
  }

  return {
    expectedMinor: actualMinor + projectedMinor,
    actualMinor,
    projectedMinor,
    confidence,
    reasons: [...reasons].sort(),
  }
}
