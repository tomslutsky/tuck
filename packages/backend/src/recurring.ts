import { normalizeMerchantKey } from '@tuck/shared'
import { and, eq, gte, lt } from 'drizzle-orm'
import { isOperatingCategory, toIsraelDateKey } from './cashflow.ts'
import { convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import { fromMinorUnits } from './money.ts'
import { normalizedTransactions, recurringOverrides } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import type { RawIngestionProvider } from '@tuck/shared'

export type RecurringCadence = 'monthly' | 'bimonthly' | 'annual'
export type RecurringChargeStatus = 'active' | 'possibly_cancelled'
export type RecurringChargeKind = 'subscription' | 'fixed_bill'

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
  kind: RecurringChargeKind
  cadence: RecurringCadence
  latestAmountIls: number
  previousAmountIls: number
  monthlyEquivalentIls: number
  annualEquivalentIls: number
  priceChangeIls: number
  priceChangePct: number
  priceIncreased: boolean
  priceIncreasedSince: string | null
  lastChargedDate: string
  nextExpectedDate: string
  chargeCount: number
  status: RecurringChargeStatus
  recentCharges: Array<RecurringChargeEntryDto>
}

export interface RecurringChargesSummaryDto {
  activeCount: number
  subscriptionCount: number
  fixedBillCount: number
  monthlyTotalIls: number
  subscriptionsMonthlyIls: number
  fixedBillsMonthlyIls: number
  annualTotalIls: number
  priceIncreaseCount: number
  dismissedCount: number
}

export interface RecurringChargesResultDto {
  summary: RecurringChargesSummaryDto
  items: Array<RecurringChargeDto>
}

export interface ListRecurringChargesInput {
  asOfDate?: string
  includeDismissed?: boolean
  operatingOnly?: boolean
}

export interface SetRecurringOverrideInput {
  merchantKey: string
  kindOverride?: RecurringChargeKind | null
  dismissed?: boolean
}

const LOOKBACK_MONTHS = 14
const MAX_RECENT_CHARGES = 6
const PRICE_INCREASE_MIN_ILS = 5
const PRICE_INCREASE_MIN_PCT = 5
const PRICE_STREAK_SETTLED_COUNT = 3

const SUBSCRIPTION_PATTERN =
  /netflix|נטפליקס|spotify|ספוטיפיי|apple\.com|icloud|google\s*(one|play|storage)|youtube|יוטיוב|openai|chatgpt|anthropic|claude|amazon\s*prime|disney|דיסני|microsoft\s*365|adobe|github|dropbox|zoom|linkedin|canva|duolingo|partner|פרטנר|cellcom|סלקום|\bhot\b|הוט|\byes\b|סטינג|stingtv|bezeq|בזק|pelephone|פלאפון|golan|גולן\s*טלקום|wecom|freetv|wolt\s*\+|וולט\s*פלוס|10bis|תן\s*ביס|next\s*tv|הולמס\s*פלייס|כושר|פילאטיס|fitness|gym|מנוי/i

const FIXED_BILL_PATTERN =
  /שכירות|שכר\s*דירה|משכנתא|ארנונה|עיריית|עיריה|חברת\s*החשמל|חשמל|תאגיד\s*מים|מי\s*אביבים|הגיחון|פזגז|אמישראגז|סופרגז|ועד\s*בית|קופת\s*חולים|מכבי|כללית|מאוחדת|לאומית|גן\s*ילדים|מעון|צהרון|ביטוח|הראל|מגדל|מנורה|הפניקס|כלל\s*ביטוח|איילון|ליברה|ביטוח\s*ישיר|כביש\s*6|דרך\s*ארץ/i

const FIXED_BILL_CATEGORIES = new Set([
  'דיור וארנונה',
  'ביטוח',
  'חינוך וילדים',
  'בריאות ורפואה',
  'תחבורה ורכב',
  'חיסכון והשקעה',
])

function classifyRecurringKind(
  merchantKey: string,
  displayName: string,
  category: string,
  cadence: RecurringCadence,
): RecurringChargeKind {
  const haystack = `${merchantKey} ${displayName}`
  if (SUBSCRIPTION_PATTERN.test(haystack)) return 'subscription'
  if (FIXED_BILL_PATTERN.test(haystack)) return 'fixed_bill'
  if (FIXED_BILL_CATEGORIES.has(category)) return 'fixed_bill'
  if (cadence === 'bimonthly') return 'fixed_bill'
  return 'subscription'
}

const OVERDUE_DAYS_BY_CADENCE: Record<RecurringCadence, number> = {
  monthly: 50,
  bimonthly: 90,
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
  originalAmount: number
  originalCurrency: string | null
  description: string
  category: string
  provider: RawIngestionProvider
}

// A newly stable monthly series can follow sporadic purchases at the same merchant.
// Require one debit per month, near-identical dates and similar amounts.
function hasRecentMonthlySeries(charges: DailyCharge[]) {
  if (charges.length < 3) return false
  const recent = charges.slice(-3)
  if (charges.at(-4)?.date.slice(0, 7) === recent[0].date.slice(0, 7)) return false
  const amounts = recent.map((c) => c.amountIls)
  if (Math.max(...amounts) > 1.2 * Math.min(...amounts)) return false
  return recent.every((charge, index) =>
    Math.abs(diffDays(shiftIsoDateMonths(recent[0].date, index), charge.date)) <= 2,
  )
}

function detectCadence(
  chargesAsc: ReadonlyArray<DailyCharge>,
  isKnownFixedBill: boolean,
): RecurringCadence | null {
  if (chargesAsc.length < 2) return null

  const gaps: Array<number> = []
  for (let i = 1; i < chargesAsc.length; i += 1) {
    gaps.push(diffDays(chargesAsc[i - 1].date, chargesAsc[i].date))
  }

  const medianGap = median(gaps)

  // Monthly: median 25..36 days, at least 60% of gaps within 22..40 days.
  // With only 2 occurrences, require consistent pricing (<= 1.2x) so random
  // store/clinic visits 30 days apart aren't misclassified as subscriptions.
  // With 3+ occurrences on non-utility merchants, reject wild random spend
  // (e.g. monthly grocery/delivery orders with >2.5x spread and no stable center).
  if (medianGap >= 25 && medianGap <= 36) {
    const inRange = gaps.filter((g) => g >= 22 && g <= 40).length
    if (inRange / gaps.length < 0.6) return null
    if (chargesAsc.length === 2) {
      const a = chargesAsc[0].amountIls
      const b = chargesAsc[1].amountIls
      const minAmt = Math.min(a, b)
      const maxAmt = Math.max(a, b)
      if (minAmt <= 0 || maxAmt / minAmt > 1.2) return null
    } else if (!isKnownFixedBill) {
      const amounts = chargesAsc.map((c) => c.amountIls)
      const minAmt = Math.min(...amounts)
      const maxAmt = Math.max(...amounts)
      if (minAmt <= 0) return null
      if (maxAmt / minAmt > 2.5) {
        const med = median(amounts)
        const nearMedian = amounts.filter(
          (a) => Math.abs(a - med) / Math.max(med, 1) <= 0.35,
        ).length
        if (nearMedian / amounts.length < 0.6) return null
      }
    }
    return 'monthly'
  }

  // Bi-monthly: median 52..68 days (Israeli ארנונה / מים / חשמל), >= 60% within 45..76 days.
  // Require at least 3 occurrences so two unrelated events spaced ~2 months apart
  // (e.g. 2 travel insurance policies or 2 household car registrations) aren't flagged.
  if (medianGap >= 52 && medianGap <= 68) {
    if (chargesAsc.length < 3) return null
    const inRange = gaps.filter((g) => g >= 45 && g <= 76).length
    if (inRange / gaps.length < 0.6) return null
    return 'bimonthly'
  }

  // Annual: median 345..385 days, >= 60% within 330..400 days.
  // Require reasonably similar amounts (<= 1.5x) when only 2 occurrences exist.
  if (medianGap >= 345 && medianGap <= 385) {
    const inRange = gaps.filter((g) => g >= 330 && g <= 400).length
    if (inRange / gaps.length < 0.6) return null
    if (chargesAsc.length === 2) {
      const a = chargesAsc[0].amountIls
      const b = chargesAsc[1].amountIls
      const minAmt = Math.min(a, b)
      const maxAmt = Math.max(a, b)
      if (minAmt <= 0 || maxAmt / minAmt > 1.5) return null
    }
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
      if (input?.operatingOnly) {
        if (toIsraelDateKey(row.date) > asOfDate) continue
        const category =
          row.householdCategory?.trim() ||
          row.autoCategory?.trim() ||
          row.providerCategory?.trim()
        if (row.householdEarmarkId || row.householdOneOff || !isOperatingCategory(category)) {
          continue
        }
      }
      if (row.type === 'installments' || (row.installmentTotal ?? 0) > 1) {
        continue
      }

      const merchantKey =
        row.merchantKey?.trim() || normalizeMerchantKey(row.description)
      if (!merchantKey) continue

      const absAmount = Math.abs(fromMinorUnits(row.chargedAmountMinor))
      const currency = row.chargedCurrency ?? row.originalCurrency
      const amountIls = convertToIls(absAmount, currency, fxRatesToIls)
      if (amountIls === null || amountIls <= 0) continue

      const absOriginalAmount = Math.abs(
        fromMinorUnits(row.originalAmountMinor),
      )
      const originalCurrency = row.originalCurrency?.trim().toUpperCase() || null

      const dateKey = input?.operatingOnly ? toIsraelDateKey(row.date) : row.date.slice(0, 10)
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
        if (
          existing.originalCurrency &&
          existing.originalCurrency === originalCurrency
        ) {
          existing.originalAmount = round2(
            existing.originalAmount + absOriginalAmount,
          )
        } else {
          existing.originalCurrency = null
        }
      } else {
        byDay.set(dateKey, {
          date: dateKey,
          amountIls: round2(amountIls),
          originalAmount: round2(absOriginalAmount),
          originalCurrency,
          description,
          category,
          provider,
        })
      }
    }

    const overrideRows = ctx.db
      .select()
      .from(recurringOverrides)
      .where(eq(recurringOverrides.householdId, ctx.householdId))
      .all()

    const overridesByMerchant = new Map(
      overrideRows.map((row) => [row.merchantKey, row]),
    )

    const items: Array<RecurringChargeDto> = []
    let dismissedCount = 0

    for (const [merchantKey, byDay] of byMerchant) {
      if (byDay.size < 2) continue

      const chargesAsc = Array.from(byDay.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      )

      const latest = chargesAsc[chargesAsc.length - 1]
      const isKnownFixedBill = FIXED_BILL_PATTERN.test(
        `${merchantKey} ${latest.description}`,
      )

      const cadence = detectCadence(chargesAsc, isKnownFixedBill) ??
        (input?.operatingOnly && hasRecentMonthlySeries(chargesAsc) ? 'monthly' : null)
      if (!cadence) continue

      const override = overridesByMerchant.get(merchantKey)
      if (override?.dismissed) {
        dismissedCount += 1
        if (!input?.includeDismissed) continue
      }

      const latestAmountIls = round2(latest.amountIls)

      // When all charges share a non-ILS original currency (e.g. USD), compare
      // in that original currency so FX drift doesn't trigger false price hikes.
      const sharedForeignCurrency =
        latest.originalCurrency &&
        latest.originalCurrency !== 'ILS' &&
        chargesAsc.every(
          (c) =>
            c.originalCurrency === latest.originalCurrency &&
            c.originalAmount > 0,
        )
          ? latest.originalCurrency
          : null

      const compareAmount = (c: DailyCharge) =>
        sharedForeignCurrency ? c.originalAmount : c.amountIls
      const latestCompare = compareAmount(latest)

      // Count consecutive tail charges at the same price (within ±5%).
      // Once paid 3+ times in a row (e.g. rent after moving 6 months ago),
      // treat the new price as the settled normal rather than a recent jump.
      let samePriceStreak = 1
      for (let i = chargesAsc.length - 2; i >= 0; i -= 1) {
        const diffRatio =
          Math.abs(compareAmount(chargesAsc[i]) - latestCompare) /
          Math.max(latestCompare, 1)
        if (diffRatio < 0.05) {
          samePriceStreak += 1
        } else {
          break
        }
      }

      const priorEndIdx = chargesAsc.length - samePriceStreak
      const priorCharges = chargesAsc.slice(
        Math.max(0, priorEndIdx - 3),
        priorEndIdx,
      )
      const priorWindowIls = priorCharges.map((c) => c.amountIls)
      const priorWindowCompare = priorCharges.map(compareAmount)

      let previousAmountIls = latestAmountIls
      let priceChangeIls = 0
      let priceChangePct = 0
      let priceIncreased = false
      let priceIncreasedSince: string | null = null

      if (
        samePriceStreak < PRICE_STREAK_SETTLED_COUNT &&
        priorWindowIls.length > 0
      ) {
        previousAmountIls = round2(median(priorWindowIls))
        priceChangeIls = round2(latestAmountIls - previousAmountIls)
        const previousCompare = median(priorWindowCompare)
        priceChangePct =
          previousCompare > 0
            ? round2(((latestCompare - previousCompare) / previousCompare) * 100)
            : 0
        priceIncreased =
          priceChangeIls >= PRICE_INCREASE_MIN_ILS &&
          priceChangePct >= PRICE_INCREASE_MIN_PCT
        if (priceIncreased) {
          priceIncreasedSince = chargesAsc[priorEndIdx].date
        }
      }

      const autoKind = classifyRecurringKind(
        merchantKey,
        latest.description,
        latest.category,
        cadence,
      )
      const kind: RecurringChargeKind =
        override?.kindOverride === 'subscription' ||
        override?.kindOverride === 'fixed_bill'
          ? override.kindOverride
          : autoKind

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
        kind,
        cadence,
        latestAmountIls,
        previousAmountIls,
        monthlyEquivalentIls: monthlyEquivalent(latestAmountIls, cadence),
        annualEquivalentIls: annualEquivalent(latestAmountIls, cadence),
        priceChangeIls,
        priceChangePct,
        priceIncreased,
        priceIncreasedSince,
        lastChargedDate: latest.date,
        nextExpectedDate,
        chargeCount: chargesAsc.length,
        status,
        recentCharges,
      })
    }

    items.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'active' ? -1 : 1
      }
      if (a.priceIncreased !== b.priceIncreased) {
        return a.priceIncreased ? -1 : 1
      }
      if (b.monthlyEquivalentIls !== a.monthlyEquivalentIls) {
        return b.monthlyEquivalentIls - a.monthlyEquivalentIls
      }
      return a.displayName.localeCompare(b.displayName)
    })

    const activeItems = items.filter((item) => item.status === 'active')
    const activeSubs = activeItems.filter((item) => item.kind === 'subscription')
    const activeFixed = activeItems.filter((item) => item.kind === 'fixed_bill')
    const subscriptionsMonthlyIls = round2(
      activeSubs.reduce((sum, item) => sum + item.monthlyEquivalentIls, 0),
    )
    const fixedBillsMonthlyIls = round2(
      activeFixed.reduce((sum, item) => sum + item.monthlyEquivalentIls, 0),
    )
    const summary: RecurringChargesSummaryDto = {
      activeCount: activeItems.length,
      subscriptionCount: activeSubs.length,
      fixedBillCount: activeFixed.length,
      monthlyTotalIls: round2(subscriptionsMonthlyIls + fixedBillsMonthlyIls),
      subscriptionsMonthlyIls,
      fixedBillsMonthlyIls,
      annualTotalIls: round2(
        activeItems.reduce((sum, item) => sum + item.annualEquivalentIls, 0),
      ),
      priceIncreaseCount: activeItems.filter((item) => item.priceIncreased)
        .length,
      dismissedCount,
    }

    return { summary, items }
  },
)

export const setRecurringOverride = defineMutation(
  (ctx, input: SetRecurringOverrideInput) => {
    const merchantKey = input.merchantKey.trim()
    if (!merchantKey) {
      throw new Error('merchantKey is required')
    }
    const existing = ctx.db
      .select()
      .from(recurringOverrides)
      .where(
        and(
          eq(recurringOverrides.householdId, ctx.householdId),
          eq(recurringOverrides.merchantKey, merchantKey),
        ),
      )
      .get()

    const nextKindOverride =
      input.kindOverride !== undefined
        ? input.kindOverride
        : (existing?.kindOverride ?? null)
    const nextDismissed =
      input.dismissed !== undefined
        ? input.dismissed
        : (existing?.dismissed ?? false)
    const now = Date.now()

    if (nextKindOverride === null && !nextDismissed) {
      if (existing) {
        ctx.db
          .delete(recurringOverrides)
          .where(
            and(
              eq(recurringOverrides.householdId, ctx.householdId),
              eq(recurringOverrides.merchantKey, merchantKey),
            ),
          )
          .run()
      }
      return {
        merchantKey,
        kindOverride: null,
        dismissed: false,
      }
    }

    ctx.db
      .insert(recurringOverrides)
      .values({
        householdId: ctx.householdId,
        merchantKey,
        kindOverride: nextKindOverride,
        dismissed: nextDismissed,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          recurringOverrides.householdId,
          recurringOverrides.merchantKey,
        ],
        set: {
          kindOverride: nextKindOverride,
          dismissed: nextDismissed,
          updatedAt: now,
        },
      })
      .run()

    return {
      merchantKey,
      kindOverride: nextKindOverride,
      dismissed: nextDismissed,
    }
  },
)

export const restoreDismissedRecurring = defineMutation((ctx) => {
  const rows = ctx.db
    .select()
    .from(recurringOverrides)
    .where(
      and(
        eq(recurringOverrides.householdId, ctx.householdId),
        eq(recurringOverrides.dismissed, true),
      ),
    )
    .all()

  const now = Date.now()
  for (const row of rows) {
    if (row.kindOverride === null) {
      ctx.db
        .delete(recurringOverrides)
        .where(
          and(
            eq(recurringOverrides.householdId, ctx.householdId),
            eq(recurringOverrides.merchantKey, row.merchantKey),
          ),
        )
        .run()
    } else {
      ctx.db
        .update(recurringOverrides)
        .set({ dismissed: false, updatedAt: now })
        .where(
          and(
            eq(recurringOverrides.householdId, ctx.householdId),
            eq(recurringOverrides.merchantKey, row.merchantKey),
          ),
        )
        .run()
    }
  }

  return { restoredCount: rows.length }
})
