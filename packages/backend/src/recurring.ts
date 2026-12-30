import { normalizeMerchantKey } from '@famfin/shared'
import { and, eq, gte, lt } from 'drizzle-orm'
import { toIsraelDateKey } from './cashflow.ts'
import { convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import { fromMinorUnits } from './money.ts'
import { normalizedTransactions } from './schema.ts'
import { defineQuery } from './server.ts'
import type { RawIngestionProvider } from '@famfin/shared'

export type RecurringCadence = 'monthly' | 'bimonthly' | 'annual'
export type RecurringChargeStatus = 'active' | 'possibly_cancelled'

export interface RecurringChargeEntryDto {
  date: string
  amountIls: number
}

export interface RecurringChargeDto {
  id: string
  merchantKey: string
  displayName: string
  category: string
  provider: RawIngestionProvider
  cadence: RecurringCadence
  latestAmountIls: number
  previousAmountIls: number
  monthlyEquivalentIls: number
  annualEquivalentIls: number
  priceChangeIls: number
  priceChangePct: number
  priceIncreased: boolean
  lastChargedDate: string
  nextExpectedDate: string
  chargeCount: number
  status: RecurringChargeStatus
  recentCharges: Array<RecurringChargeEntryDto>
}

export interface RecurringChargesSummaryDto {
  activeCount: number
  monthlyTotalIls: number
  annualTotalIls: number
  priceIncreaseCount: number
}

export interface RecurringChargesResultDto {
  summary: RecurringChargesSummaryDto
  items: Array<RecurringChargeDto>
}

export interface ListRecurringChargesInput {
  asOfDate?: string
}

const LOOKBACK_MONTHS = 14
const MAX_RECENT_CHARGES = 6
const PRICE_INCREASE_MIN_ILS = 5
const PRICE_INCREASE_MIN_PCT = 5

const OVERDUE_DAYS_BY_CADENCE: Record<RecurringCadence, number> = {
  monthly: 50,
  bimonthly: 105,
  annual: 584,
}

const MONTHS_BY_CADENCE: Record<RecurringCadence, number> = {
  monthly: 1,
  bimonthly: 2,
  annual: 12,
}

function round2(value: number) {
  return Math.round(value * 100) / 100
}

function parseIsoDateUtc(dateKey: string) {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function diffDays(earlierDateKey: string, laterDateKey: string) {
  return Math.round(
    (parseIsoDateUtc(laterDateKey) - parseIsoDateUtc(earlierDateKey)) /
      86_400_000,
  )
}

function shiftIsoDateMonths(dateKey: string, deltaMonths: number) {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number)
  const targetMonthStart = new Date(Date.UTC(y, m - 1 + deltaMonths, 1))
  const targetYear = targetMonthStart.getUTCFullYear()
  const targetMonth = targetMonthStart.getUTCMonth()
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate()
  const clampedDay = Math.min(d, daysInTargetMonth)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

function median(values: ReadonlyArray<number>) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2
}

interface DailyCharge {
  date: string
  amountIls: number
  description: string
  category: string
  provider: RawIngestionProvider
}

function detectCadence(
  chargesAsc: ReadonlyArray<DailyCharge>,
): RecurringCadence | null {
  if (chargesAsc.length < 2) return null

  const gaps: Array<number> = []
  for (let i = 1; i < chargesAsc.length; i += 1) {
    gaps.push(diffDays(chargesAsc[i - 1].date, chargesAsc[i].date))
  }

  const medianGap = median(gaps)

  // Monthly: median 25..36 days, at least 60% of gaps within 22..40 days.
  // If only 2 occurrences and amounts vary wildly (> 2.5x), require >= 3 occurrences.
  if (medianGap >= 25 && medianGap <= 36) {
    const inRange = gaps.filter((g) => g >= 22 && g <= 40).length
    if (inRange / gaps.length < 0.6) return null
    if (chargesAsc.length === 2) {
      const a = chargesAsc[0].amountIls
      const b = chargesAsc[1].amountIls
      const minAmt = Math.min(a, b)
      const maxAmt = Math.max(a, b)
      if (minAmt <= 0 || maxAmt / minAmt > 2.5) return null
    }
    return 'monthly'
  }

  // Bi-monthly: median 52..68 days (Israeli ארנונה / מים / חשמל), >= 60% within 45..76 days.
  if (medianGap >= 52 && medianGap <= 68) {
    const inRange = gaps.filter((g) => g >= 45 && g <= 76).length
    if (inRange / gaps.length < 0.6) return null
    return 'bimonthly'
  }

  // Annual: median 345..385 days, >= 60% within 330..400 days.
  if (medianGap >= 345 && medianGap <= 385) {
    const inRange = gaps.filter((g) => g >= 330 && g <= 400).length
    if (inRange / gaps.length < 0.6) return null
    return 'annual'
  }

  return null
}

function monthlyEquivalent(amountIls: number, cadence: RecurringCadence) {
  switch (cadence) {
    case 'monthly':
      return round2(amountIls)
    case 'bimonthly':
      return round2(amountIls / 2)
    case 'annual':
      return round2(amountIls / 12)
  }
}

function annualEquivalent(amountIls: number, cadence: RecurringCadence) {
  switch (cadence) {
    case 'monthly':
      return round2(amountIls * 12)
    case 'bimonthly':
      return round2(amountIls * 6)
    case 'annual':
      return round2(amountIls)
  }
}

export const listRecurringCharges = defineQuery(
  (ctx, input?: ListRecurringChargesInput): RecurringChargesResultDto => {
    const asOfDate = input?.asOfDate ?? toIsraelDateKey(new Date().toISOString())
    const cutoffDate = shiftIsoDateMonths(asOfDate, -LOOKBACK_MONTHS)

    const { fxRatesToIls } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      asOfDate,
    )

    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          lt(normalizedTransactions.chargedAmountMinor, 0),
          gte(normalizedTransactions.date, cutoffDate),
        ),
      )
      .all()

    // Group by normalized merchant key, deduplicating same-day splits.
    const byMerchant = new Map<string, Map<string, DailyCharge>>()

    for (const row of rows) {
      const excluded = row.householdExcluded ?? row.autoExcluded ?? false
      if (excluded) continue

      const merchantKey =
        row.merchantKey?.trim() || normalizeMerchantKey(row.description)
      if (!merchantKey) continue

      const absAmount = Math.abs(fromMinorUnits(row.chargedAmountMinor))
      const currency = row.chargedCurrency ?? row.originalCurrency
      const amountIls = convertToIls(absAmount, currency, fxRatesToIls)
      if (amountIls === null || amountIls <= 0) continue

      const dateKey = row.date.slice(0, 10)
      const category =
        row.householdCategory ??
        row.autoCategory ??
        row.providerCategory ??
        'ללא קטגוריה'
      const provider = row.provider as RawIngestionProvider
      const description = row.description.trim()

      let byDay = byMerchant.get(merchantKey)
      if (!byDay) {
        byDay = new Map<string, DailyCharge>()
        byMerchant.set(merchantKey, byDay)
      }

      const existing = byDay.get(dateKey)
      if (existing) {
        existing.amountIls = round2(existing.amountIls + amountIls)
      } else {
        byDay.set(dateKey, {
          date: dateKey,
          amountIls: round2(amountIls),
          description,
          category,
          provider,
        })
      }
    }

    const items: Array<RecurringChargeDto> = []

    for (const [merchantKey, byDay] of byMerchant) {
      if (byDay.size < 2) continue

      const chargesAsc = Array.from(byDay.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      )

      const cadence = detectCadence(chargesAsc)
      if (!cadence) continue

      const latest = chargesAsc[chargesAsc.length - 1]
      const priorAmounts = chargesAsc.slice(0, -1).map((c) => c.amountIls)
      const latestAmountIls = round2(latest.amountIls)
      const previousAmountIls = round2(median(priorAmounts))

      const priceChangeIls = round2(latestAmountIls - previousAmountIls)
      const priceChangePct =
        previousAmountIls > 0
          ? round2((priceChangeIls / previousAmountIls) * 100)
          : 0
      const priceIncreased =
        priceChangeIls >= PRICE_INCREASE_MIN_ILS &&
        priceChangePct >= PRICE_INCREASE_MIN_PCT

      const daysSinceLast = diffDays(latest.date, asOfDate)
      const status: RecurringChargeStatus =
        daysSinceLast > OVERDUE_DAYS_BY_CADENCE[cadence]
          ? 'possibly_cancelled'
          : 'active'

      const nextExpectedDate = shiftIsoDateMonths(
        latest.date,
        MONTHS_BY_CADENCE[cadence],
      )

      const recentCharges = chargesAsc
        .slice(-MAX_RECENT_CHARGES)
        .reverse()
        .map((c) => ({
          date: c.date,
          amountIls: round2(c.amountIls),
        }))

      items.push({
        id: `rec:${merchantKey}`,
        merchantKey,
        displayName: latest.description,
        category: latest.category,
        provider: latest.provider,
        cadence,
        latestAmountIls,
        previousAmountIls,
        monthlyEquivalentIls: monthlyEquivalent(latestAmountIls, cadence),
        annualEquivalentIls: annualEquivalent(latestAmountIls, cadence),
        priceChangeIls,
        priceChangePct,
        priceIncreased,
        lastChargedDate: latest.date,
        nextExpectedDate,
        chargeCount: chargesAsc.length,
        status,
        recentCharges,
      })
    }

    items.sort((a, b) => {
      if (a.priceIncreased !== b.priceIncreased) {
        return a.priceIncreased ? -1 : 1
      }
      if (b.monthlyEquivalentIls !== a.monthlyEquivalentIls) {
        return b.monthlyEquivalentIls - a.monthlyEquivalentIls
      }
      return a.displayName.localeCompare(b.displayName)
    })

    const activeItems = items.filter((item) => item.status === 'active')
    const summary: RecurringChargesSummaryDto = {
      activeCount: activeItems.length,
      monthlyTotalIls: round2(
        activeItems.reduce((sum, item) => sum + item.monthlyEquivalentIls, 0),
      ),
      annualTotalIls: round2(
        activeItems.reduce((sum, item) => sum + item.annualEquivalentIls, 0),
      ),
      priceIncreaseCount: activeItems.filter((item) => item.priceIncreased)
        .length,
    }

    return { summary, items }
  },
)
