import { randomUUID } from 'node:crypto'
import {
  CARD_PROVIDERS,
  isCardAccount,
  normalizeProviderCurrency,
  normalizeMerchantKey,
} from '@tuck/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, gt, gte, isNotNull, lt, or } from 'drizzle-orm'
import { z } from 'zod'
import { forecastIncome } from './incomeForecast.ts'
import { convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
} from './money.ts'
import {
  cashflowEarmarks,
  cashflowSettings,
  normalizedAccounts,
  normalizedTransactions,
  rawIngestionBatches,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'

// ---------------------------------------------------------------------------
// Constants & Helpers
// ---------------------------------------------------------------------------

const SAVINGS_CATEGORY = 'חיסכון והשקעות'
const TRANSFER_CATEGORY = 'העברות וסליקת אשראי'
const INCOME_CATEGORY = 'הכנסות ומשכורת'

export function isOperatingCategory(category: string | null | undefined) {
  return category !== SAVINGS_CATEGORY && category !== TRANSFER_CATEGORY && category !== INCOME_CATEGORY
}

const futureDebitArraySchema = z.array(
  z.object({
    amount: z.number(),
    amountCurrency: z.string(),
    chargeDate: z.string().optional(),
    bankAccountNumber: z.string().optional(),
  }),
)

const categoryTargetsPayloadSchema = z.strictObject({
  version: z.literal(1),
  targets: z.record(z.string().min(1).max(80), z.number().int().nonnegative()),
})
export type CategoryTargetsPayloadV1 = z.infer<
  typeof categoryTargetsPayloadSchema
>

const earmarkMonthOverridesPayloadSchema = z.strictObject({
  version: z.literal(1),
  overrides: z.record(
    z.string().regex(/^\d{4}-\d{2}$/),
    z.number().int().nonnegative(),
  ),
})
export type EarmarkMonthOverridesPayloadV1 = z.infer<
  typeof earmarkMonthOverridesPayloadSchema
>

export function parseCategoryTargetsJson(
  json: string | null | undefined,
): Record<string, number> {
  if (!json || json === '{}') return {}
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('Corrupt category_targets_json in cashflow_settings')
  }
  const parsed = categoryTargetsPayloadSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(
      `Invalid category_targets_json schema: ${parsed.error.message}`,
    )
  }
  return parsed.data.targets
}

export function serializeCategoryTargetsJson(targets: Record<string, number>) {
  const payload = categoryTargetsPayloadSchema.parse({
    version: 1,
    targets,
  })
  return JSON.stringify(payload)
}

export function parseEarmarkMonthOverridesJson(
  json: string | null | undefined,
): Record<string, number> {
  if (!json || json === '{}') return {}
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('Corrupt month_overrides_json in cashflow_earmarks')
  }
  const parsed = earmarkMonthOverridesPayloadSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(
      `Invalid month_overrides_json schema: ${parsed.error.message}`,
    )
  }
  return parsed.data.overrides
}

export function serializeEarmarkMonthOverridesJson(
  overrides: Record<string, number>,
) {
  const payload = earmarkMonthOverridesPayloadSchema.parse({
    version: 1,
    overrides,
  })
  return JSON.stringify(payload)
}

const ISRAEL_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Converts an ISO date or UTC timestamp (e.g. `2026-11-30T22:00:00.000Z`, which
 * is midnight Dec 1 in Israel) to its `Asia/Jerusalem` calendar date `YYYY-MM-DD`.
 * Plain `YYYY-MM-DD` strings are preserved as-is.
 */
export function toIsraelDateKey(iso: string) {
  if (iso.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return iso
  }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return ISRAEL_DATE_FMT.format(d)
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

function monthRange(startMonth: string, endMonth: string) {
  if (startMonth > endMonth) return [] as Array<string>
  const out: Array<string> = []
  let cur = startMonth
  // Guard against accidental extreme ranges (cap at 240 months = 20 years)
  let guard = 0
  while (cur <= endMonth && guard < 240) {
    out.push(cur)
    cur = addMonths(cur, 1)
    guard += 1
  }
  return out
}

function daysInMonth(monthKey: string) {
  const [yStr, mStr] = monthKey.split('-')
  return new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate()
}

function formatMonthLabel(monthKey: string) {
  const [yStr, mStr] = monthKey.split('-')
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1))
  return new Intl.DateTimeFormat('he-IL', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d)
}

function nextSalaryDateFrom(todayIso: string, salaryDay: number) {
  const todayDay = Number(todayIso.slice(8, 10))
  const thisMonth = todayIso.slice(0, 7)
  const clampedDay = Math.max(1, Math.min(28, salaryDay))
  const targetMonth = todayDay < clampedDay ? thisMonth : addMonths(thisMonth, 1)
  return `${targetMonth}-${String(clampedDay).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Public DTOs & Inputs
// ---------------------------------------------------------------------------

export interface CashflowSettingsDto {
  emergencyFloor: number
  expectedSalaryDay: number
  expectedMonthlyIncome: number | null
  variableBudget: number | null
  plannedSavings: number | null
  categoryTargets: Record<string, number>
}

export interface CashflowMonthAmountDto {
  monthKey: string
  monthLabel: string
  amount: number
}

export interface CashflowCategoryBreakdownDto {
  category: string
  amount: number
  oneOffAmount: number
  avg3m: number
  avg3mBreakdown: Array<CashflowMonthAmountDto>
  target: number | null
  count: number
}

export interface CashflowEarmarkDto {
  id: string
  name: string
  status: 'active' | 'paused' | 'completed'
  targetAmount: number | null
  targetDate: string | null
  monthlyContribution: number
  thisMonthContribution: number
  isOverriddenThisMonth: boolean
  initialBalance: number
  startMonth: string
  accruedBalance: number
  spentThisMonth: number
  spentTotal: number
  notes: string | null
}

export interface UpcomingDebitDto {
  provider: string
  chargeDate: string | null
  amount: number
  currency: string
  amountIls: number | null
  source: 'future_debits' | 'open_card_balance'
}

export interface OpenInstallmentDto {
  id: string
  description: string
  provider: string
  installmentNumber: number
  installmentTotal: number
  monthlyAmount: number
  remainingCount: number
  remainingTotal: number
  category: string
}

export interface ExcludedItemSummaryDto {
  id: string
  date: string
  description: string
  provider: string
  category: string
  amount: number
  kind: 'card_settlement' | 'internal_transfer' | 'other_excluded'
}

export interface MonthlyCashFlowDto {
  monthKey: string
  monthLabel: string
  isCurrentMonth: boolean
  isPastMonth: boolean
  dayOfMonth: number
  daysInMonth: number
  monthProgressPct: number
  settings: CashflowSettingsDto
  income: {
    actual: number
    expected: number
    avg3m: number
    source: 'override' | 'recurring' | 'actual'
    confidence?: 'low' | 'medium' | 'high'
    possiblePayerChange?: boolean
  }
  spending: {
    /** Operating monthly spending (excludes one-off / non-cashflow items). */
    operating: number
    /** One-off / non-cashflow spending paid from past savings (below the line). */
    oneOff: number
    /** Combined operating + one-off spending. */
    total: number
    /** 3-month rolling average of operating spending. */
    avg3m: number
    avg3mBreakdown: Array<CashflowMonthAmountDto>
    /** Monthly spending target (explicit budget if set, otherwise 3-month average). */
    target: number
    targetSource: 'budget' | 'avg3m'
    /** Expected income - committed savings/earmarks - operating spending. */
    remainingToSpend: number
    remainingPerWeek: number
    uncategorizedAmount: number
    uncategorizedCount: number
  }
  savings: {
    actual: number
    planned: number
    avg3m: number
    earmarkContributionsThisMonth: number
    totalCommittedThisMonth: number
  }
  net: {
    actualRemaining: number
    projectedRemaining: number
    savingsRatePct: number
  }
  categories: Array<CashflowCategoryBreakdownDto>
  earmarks: {
    items: Array<CashflowEarmarkDto>
    totalLockedInChecking: number
    totalContributionsThisMonth: number
    totalSpentFromEarmarksThisMonth: number
  }
  openInstallments: {
    items: Array<OpenInstallmentDto>
    totalRemainingAhead: number
  }
  forwardCash: {
    checkingBalance: number
    upcomingCardDebitsTotal: number
    upcomingCardDebitsSource: 'future_debits' | 'open_card_balance' | 'none'
    upcomingDebits: Array<UpcomingDebitDto>
    emergencyFloor: number
    lockedEarmarks: number
    freeAboveFloor: number
    nextSalaryDate: string
  }
  excluded: {
    cardSettlementsTotal: number
    internalTransfersTotal: number
    otherExcludedTotal: number
    count: number
    items: Array<ExcludedItemSummaryDto>
  }
  untranslatedCurrencies: Array<string>
}

export interface UpdateCashflowSettingsInput {
  emergencyFloor?: number
  expectedSalaryDay?: number
  expectedMonthlyIncome?: number | null
  variableBudget?: number | null
  plannedSavings?: number | null
}

export interface UpsertCashflowEarmarkInput {
  id?: string
  name: string
  targetAmount?: number | null
  targetDate?: string | null
  monthlyContribution: number
  initialBalance?: number
  startMonth: string
  status?: 'active' | 'paused' | 'completed'
  notes?: string | null
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

type OperatingEntry = {
  spendingKind: 'fixed' | 'variable' | null
  date: string
  merchant: string
  category: string
  minor: number
  installment: boolean
  description: string
  pending: boolean
}

// The mobile projection needs the same Israel dates, FX, refunds and exclusions
// as cashflow. Keep the working ledger out of the public cashflow response.
const monthlyCashFlowQuery = (entries?: OperatingEntry[], replay = false, oneOffMerchants?: Set<string>) => defineQuery(
  (ctx, input?: { month?: string; nowIso?: string }): MonthlyCashFlowDto => {
    const todayIso = input?.nowIso
      ? toIsraelDateKey(input.nowIso)
      : toIsraelDateKey(new Date().toISOString())
    const currentMonthKey = todayIso.slice(0, 7)
    const monthKey = input?.month ?? currentMonthKey

    const totalDays = daysInMonth(monthKey)
    const isCurrentMonth = monthKey === currentMonthKey
    const isPastMonth = monthKey < currentMonthKey
    const dayOfMonth = isCurrentMonth
      ? Math.min(totalDays, Number(todayIso.slice(8, 10)))
      : isPastMonth
        ? totalDays
        : 0
    const monthProgressPct =
      totalDays > 0 ? Math.round((dayOfMonth / totalDays) * 100) : 0

    // 1. Load settings (with sensible defaults when not yet configured)
    const settingsRow = ctx.db
      .select()
      .from(cashflowSettings)
      .where(eq(cashflowSettings.householdId, ctx.householdId))
      .get()

    const categoryTargetsMinor = parseCategoryTargetsJson(
      settingsRow?.categoryTargetsJson,
    )
    const categoryTargets: Record<string, number> = {}
    for (const [k, v] of Object.entries(categoryTargetsMinor)) {
      categoryTargets[k] = fromMinorUnits(v)
    }

    const settingsDto: CashflowSettingsDto = {
      emergencyFloor: fromMinorUnits(settingsRow?.emergencyFloorMinor ?? 0),
      expectedSalaryDay: settingsRow?.expectedSalaryDay ?? 10,
      expectedMonthlyIncome:
        settingsRow?.expectedMonthlyIncomeMinor != null
          ? fromMinorUnits(settingsRow.expectedMonthlyIncomeMinor)
          : null,
      variableBudget:
        settingsRow?.variableBudgetMinor != null
          ? fromMinorUnits(settingsRow.variableBudgetMinor)
          : null,
      plannedSavings:
        settingsRow?.plannedSavingsMinor != null
          ? fromMinorUnits(settingsRow.plannedSavingsMinor)
          : null,
      categoryTargets,
    }

    // 2. Load FX rates (excluding Yahoo quotes) and normalized accounts
    const { fxRatesToIls } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      todayIso,
    )

    const untranslatedSet = new Set<string>()
    const toIlsMinor = (
      amountMinor: number,
      rawCurrency: string | null | undefined,
    ) => {
      const converted = convertToIls(
        amountMinor,
        rawCurrency,
        fxRatesToIls,
        untranslatedSet,
      )
      return converted === null ? null : Math.round(converted)
    }

    const accounts = ctx.db
      .select()
      .from(normalizedAccounts)
      .where(eq(normalizedAccounts.householdId, ctx.householdId))
      .all()
    const accountByKey = new Map(
      accounts.map((acct) => [`${acct.provider}:${acct.accountNumber}`, acct]),
    )
    const isCardTransaction = (provider: string, accountNumber: string) => {
      const acct = accountByKey.get(`${provider}:${accountNumber}`)
      if (acct) return isCardAccount(acct)
      return CARD_PROVIDERS.has(provider)
    }

    // Spending still uses three prior months. Only fetch older credits for
    // automatic income detection. Account and payer keys stay in this query.
    const useForecast = !isPastMonth && settingsRow?.expectedMonthlyIncomeMinor == null
    const incomeEntries: Array<Parameters<typeof forecastIncome>[0]['entries'][number]> = []
    const incomeStart = addMonths(currentMonthKey, -9)
    // Widen SQLite string bounds by ±1 day so UTC timestamps like
    // `2026-11-30T22:00:00.000Z` (Dec 1 midnight Israel time) are included.
    const windowStartMonth = addMonths(monthKey, -3)
    const windowStart = shiftIsoDay(`${windowStartMonth}-01`, -1)
    const nextMonthStart = `${addMonths(monthKey, 1)}-01`
    const windowEnd = shiftIsoDay(nextMonthStart, 1)
    const priorMonths = [
      addMonths(monthKey, -3),
      addMonths(monthKey, -2),
      addMonths(monthKey, -1),
    ]
    const priorMonthSet = new Set(priorMonths)

    const windowTxns = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          gte(normalizedTransactions.date, useForecast
            ? shiftIsoDay(incomeStart + '-01', -1) : windowStart),
          useForecast ? or(gte(normalizedTransactions.date, windowStart), gt(normalizedTransactions.chargedAmountMinor, 0)) : undefined,
          lt(normalizedTransactions.date, windowEnd),
        ),
      )
      .orderBy(desc(normalizedTransactions.date), desc(normalizedTransactions.id))
      .all()

    // Track per-month aggregates for prior 3 months
    const priorIncomeByMonth = new Map<string, number>()
    const priorOperatingByMonth = new Map<string, number>()
    const priorSavingsByMonth = new Map<string, number>()
    const priorCatByMonth = new Map<string, Map<string, number>>()

    // Current month accumulators
    let incomeActualMinor = 0
    let operatingSpendMinor = 0
    let oneOffSpendMinor = 0
    let savingsActualMinor = 0
    let uncategorizedMinor = 0
    let uncategorizedCount = 0

    let cardSettlementsMinor = 0
    let internalTransfersMinor = 0
    let otherExcludedMinor = 0
    const excludedItems: Array<ExcludedItemSummaryDto> = []

    const currentCatMap = new Map<
      string,
      {
        amountMinor: number
        oneOffMinor: number
        count: number
      }
    >()

    const installmentCandidates: Array<OpenInstallmentDto> = []
    const earmarkSpentThisMonthMap = new Map<string, number>()

    for (const txn of windowTxns) {
      const txnDateKey = toIsraelDateKey(txn.date)
      if (replay && txnDateKey > todayIso) continue
      const txnMonth = txnDateKey.slice(0, 7)
      const isTargetMonth = txnMonth === monthKey
      const olderCredit = !isTargetMonth && !priorMonthSet.has(txnMonth)
      if (olderCredit && (!useForecast || txnMonth < incomeStart || txnDateKey > todayIso || txn.chargedAmountMinor <= 0)) continue
      const ccy = txn.chargedCurrency ?? txn.originalCurrency
      const olderAmount = olderCredit ? convertToIls(txn.chargedAmountMinor, ccy, fxRatesToIls) : null
      const amtIls = olderCredit
        ? olderAmount == null ? null : Math.round(olderAmount)
        : toIlsMinor(txn.chargedAmountMinor, ccy)
      if (amtIls === null) continue

      const resolvedCat =
        txn.householdCategory?.trim() ||
        txn.autoCategory?.trim() ||
        txn.providerCategory?.trim() ||
        null
      const isExcluded = Boolean(txn.householdExcluded ?? txn.autoExcluded)
      const isOneOff = Boolean(txn.householdOneOff)

      // Priority 1: Savings & Investments (checked BEFORE excluded because
      // `חיסכון והשקעות` has autoExcluded=true for spending summaries)
      const isExplicitlyExcludedByUser =
        txn.householdExcluded === true && txn.householdCategory !== SAVINGS_CATEGORY
      if (resolvedCat === SAVINGS_CATEGORY && !isExplicitlyExcludedByUser) {
        const outflow = amtIls < 0 ? -amtIls : 0
        if (outflow > 0) {
          if (isTargetMonth) {
            savingsActualMinor += outflow
          } else {
            priorSavingsByMonth.set(
              txnMonth,
              (priorSavingsByMonth.get(txnMonth) ?? 0) + outflow,
            )
          }
        }
        continue
      }

      // Priority 2: Excluded / Transfers / Credit Card Settlements
      if (isExcluded || resolvedCat === TRANSFER_CATEGORY) {
        if (isTargetMonth) {
          const absMinor = Math.abs(amtIls)
          const isCardSettlement =
            !isCardTransaction(txn.provider, txn.accountNumber) &&
            amtIls < 0 &&
            resolvedCat === TRANSFER_CATEGORY
          const kind = isCardSettlement
            ? 'card_settlement'
            : resolvedCat === TRANSFER_CATEGORY
              ? 'internal_transfer'
              : 'other_excluded'

          if (kind === 'card_settlement') cardSettlementsMinor += absMinor
          else if (kind === 'internal_transfer') internalTransfersMinor += absMinor
          else otherExcludedMinor += absMinor

          excludedItems.push({
            id: txn.id,
            date: txn.date,
            description: txn.description,
            provider: txn.provider,
            category: resolvedCat ?? 'מוחרג',
            amount: fromMinorUnits(amtIls),
            kind,
          })
        }
        continue
      }

      // Priority 3: Earmark-funded spending (released from checking earmark, not regular spending)
      if (txn.householdEarmarkId) {
        if (isTargetMonth && amtIls < 0) {
          earmarkSpentThisMonthMap.set(
            txn.householdEarmarkId,
            (earmarkSpentThisMonthMap.get(txn.householdEarmarkId) ?? 0) + -amtIls,
          )
        }
        continue
      }

      // Priority 4: Income vs Spending Refund/Offset
      // Positive inflows are Income ONLY when explicitly categorized as income
      // or when they are uncategorized bank deposits. Positive credits on credit
      // cards or in a spending category (e.g. store refunds, card replacement
      // offsets) net against that spending category instead of inflating income.
      const isCardTxn = isCardTransaction(txn.provider, txn.accountNumber)
      const isTrueIncome =
        resolvedCat === INCOME_CATEGORY ||
        (amtIls > 0 && !isCardTxn && !resolvedCat)

      if (isTrueIncome) {
        if (amtIls > 0) {
          if (useForecast && txnDateKey <= todayIso) {
            incomeEntries.push({
              date: txnDateKey,
              account: txn.provider + ':' + txn.accountNumber,
              source: txn.merchantKey?.trim() || normalizeMerchantKey(txn.description) || txn.id,
              amountMinor: amtIls,
            })
          }
          if (olderCredit || (isCurrentMonth && txnDateKey > todayIso)) continue
          if (isTargetMonth) {
            incomeActualMinor += amtIls
          } else {
            priorIncomeByMonth.set(
              txnMonth,
              (priorIncomeByMonth.get(txnMonth) ?? 0) + amtIls,
            )
          }
        }
        continue
      }

      if (olderCredit) continue

      // Priority 5: Spending (and refunds/offsets netting against their category)
      // Positive amtIls here is a refund/credit -> negative delta on spendMinor.
      const spendDeltaMinor = -amtIls
      const catLabel = resolvedCat ?? 'ללא קטגוריה'
      if (oneOffMerchants && isTargetMonth && isOneOff && spendDeltaMinor > 0) {
        oneOffMerchants.add(txn.merchantKey?.trim() || normalizeMerchantKey(txn.description))
      }
      if (entries && !isOneOff) {
        entries.push({
          spendingKind: txn.householdSpendingKind,
          date: txnDateKey,
          description: txn.description,
          pending: txn.status === 'pending',
          merchant: txn.merchantKey?.trim() || normalizeMerchantKey(txn.description),
          category: catLabel,
          minor: spendDeltaMinor,
          installment: txn.type === 'installments' || (txn.installmentTotal ?? 0) > 1,
        })
      }

      if (isTargetMonth) {
        if (isOneOff) {
          oneOffSpendMinor += spendDeltaMinor
        } else {
          operatingSpendMinor += spendDeltaMinor
        }
        if (!resolvedCat && spendDeltaMinor > 0) {
          uncategorizedMinor += spendDeltaMinor
          uncategorizedCount += 1
        }

        const prev = currentCatMap.get(catLabel)
        if (prev) {
          prev.amountMinor += spendDeltaMinor
          if (isOneOff) prev.oneOffMinor += spendDeltaMinor
          prev.count += 1
        } else {
          currentCatMap.set(catLabel, {
            amountMinor: spendDeltaMinor,
            oneOffMinor: isOneOff ? spendDeltaMinor : 0,
            count: 1,
          })
        }

        if (
          spendDeltaMinor > 0 &&
          txn.type === 'installments' &&
          txn.installmentNumber != null &&
          txn.installmentTotal != null &&
          txn.installmentNumber < txn.installmentTotal
        ) {
          const remainingCount = txn.installmentTotal - txn.installmentNumber
          installmentCandidates.push({
            id: txn.id,
            description: txn.description,
            provider: txn.provider,
            installmentNumber: txn.installmentNumber,
            installmentTotal: txn.installmentTotal,
            monthlyAmount: fromMinorUnits(spendDeltaMinor),
            remainingCount,
            remainingTotal: fromMinorUnits(spendDeltaMinor * remainingCount),
            category: catLabel,
          })
        }
      } else if (!isOneOff) {
        priorOperatingByMonth.set(
          txnMonth,
          (priorOperatingByMonth.get(txnMonth) ?? 0) + spendDeltaMinor,
        )
        let mMap = priorCatByMonth.get(catLabel)
        if (!mMap) {
          mMap = new Map()
          priorCatByMonth.set(catLabel, mMap)
        }
        mMap.set(txnMonth, (mMap.get(txnMonth) ?? 0) + spendDeltaMinor)
      }
    }

    // Clamp net spending accumulators at 0 so refunds never produce negative spend
    operatingSpendMinor = Math.max(0, operatingSpendMinor)
    oneOffSpendMinor = Math.max(0, oneOffSpendMinor)

    // Helper: average across prior months that actually have data (or 0 if none)
    const activePriorMonths = priorMonths.filter(
      (m) =>
        (priorIncomeByMonth.get(m) ?? 0) > 0 ||
        (priorOperatingByMonth.get(m) ?? 0) > 0,
    )
    const priorDivisor = activePriorMonths.length

    const avgFromMap = (map: Map<string, number>) => {
      if (priorDivisor === 0) return 0
      let sum = 0
      for (const m of activePriorMonths) sum += Math.max(0, map.get(m) ?? 0)
      return Math.round(sum / priorDivisor)
    }

    const incomeAvg3mMinor = avgFromMap(priorIncomeByMonth)
    const operatingAvg3mMinor = avgFromMap(priorOperatingByMonth)
    const savingsAvg3mMinor = avgFromMap(priorSavingsByMonth)

    // 4. Deterministic Earmarks Ledger Projection (startMonth..monthKey)
    const earmarkRows = ctx.db
      .select()
      .from(cashflowEarmarks)
      .where(eq(cashflowEarmarks.householdId, ctx.householdId))
      .all()

    const earmarkSpentRows = ctx.db
      .select({
        earmarkId: normalizedTransactions.householdEarmarkId,
        date: normalizedTransactions.date,
        chargedAmountMinor: normalizedTransactions.chargedAmountMinor,
        chargedCurrency: normalizedTransactions.chargedCurrency,
        originalCurrency: normalizedTransactions.originalCurrency,
      })
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          isNotNull(normalizedTransactions.householdEarmarkId),
          lt(normalizedTransactions.date, windowEnd),
        ),
      )
      .all()

    const earmarkSpentTotalMap = new Map<string, number>()
    for (const row of earmarkSpentRows) {
      if (!row.earmarkId) continue
      if (toIsraelDateKey(row.date).slice(0, 7) > monthKey) continue
      const amtIls = toIlsMinor(
        row.chargedAmountMinor,
        row.chargedCurrency ?? row.originalCurrency,
      )
      if (amtIls !== null && amtIls < 0) {
        earmarkSpentTotalMap.set(
          row.earmarkId,
          (earmarkSpentTotalMap.get(row.earmarkId) ?? 0) + -amtIls,
        )
      }
    }

    let totalEarmarkContribThisMonthMinor = 0
    let totalLockedInCheckingMinor = 0
    let totalSpentFromEarmarksThisMonthMinor = 0

    const earmarkDtos: Array<CashflowEarmarkDto> = earmarkRows.map((row) => {
      const overrides = parseEarmarkMonthOverridesJson(row.monthOverridesJson)
      const months = monthRange(row.startMonth, monthKey)
      let totalAccruedContribMinor = 0
      let thisMonthContribMinor = 0
      const isOverriddenThisMonth = Object.prototype.hasOwnProperty.call(
        overrides,
        monthKey,
      )

      for (const m of months) {
        const contrib = Object.prototype.hasOwnProperty.call(overrides, m)
          ? overrides[m]!
          : row.status === 'active'
            ? row.monthlyContributionMinor
            : 0
        totalAccruedContribMinor += contrib
        if (m === monthKey) {
          thisMonthContribMinor = contrib
        }
      }

      const spentTotalMinor = earmarkSpentTotalMap.get(row.id) ?? 0
      const spentThisMonthMinor = earmarkSpentThisMonthMap.get(row.id) ?? 0
      const accruedBalanceMinor =
        row.initialBalanceMinor + totalAccruedContribMinor - spentTotalMinor

      totalEarmarkContribThisMonthMinor += thisMonthContribMinor
      totalSpentFromEarmarksThisMonthMinor += spentThisMonthMinor
      if (row.status !== 'completed') {
        totalLockedInCheckingMinor += Math.max(0, accruedBalanceMinor)
      }

      return {
        id: row.id,
        name: row.name,
        status: row.status as 'active' | 'paused' | 'completed',
        targetAmount: fromOptionalMinorUnits(row.targetAmountMinor) ?? null,
        targetDate: row.targetDate ?? null,
        monthlyContribution: fromMinorUnits(row.monthlyContributionMinor),
        thisMonthContribution: fromMinorUnits(thisMonthContribMinor),
        isOverriddenThisMonth,
        initialBalance: fromMinorUnits(row.initialBalanceMinor),
        startMonth: row.startMonth,
        accruedBalance: fromMinorUnits(accruedBalanceMinor),
        spentThisMonth: fromMinorUnits(spentThisMonthMinor),
        spentTotal: fromMinorUnits(spentTotalMinor),
        notes: row.notes ?? null,
      }
    })

    // 5. Compute Expected Income / Fixed / Savings & Remaining for Variable
    const forecast = useForecast
      ? forecastIncome({ month: monthKey, asOf: todayIso, entries: incomeEntries })
      : undefined
    const expectedIncomeMinor =
      settingsRow?.expectedMonthlyIncomeMinor ?? forecast?.expectedMinor ?? incomeActualMinor
    const incomeSource = settingsRow?.expectedMonthlyIncomeMinor != null
      ? 'override'
      : forecast?.projectedMinor ? 'recurring' : 'actual'

    // Only explicit planned monthly savings + earmark contributions reserve money
    // out of this month's paycheck. Unplanned lump-sum transfers from checking to
    // investments/deposits are balance-sheet moves and must NOT blow up monthly flow.
    const plannedSavingsMinor = settingsRow?.plannedSavingsMinor ?? 0

    const spendingTargetMinor =
      settingsRow?.variableBudgetMinor != null
        ? settingsRow.variableBudgetMinor
        : operatingAvg3mMinor
    const spendingTargetSource: 'budget' | 'avg3m' =
      settingsRow?.variableBudgetMinor != null ? 'budget' : 'avg3m'

    const totalCommittedSavingsMinor =
      plannedSavingsMinor + totalEarmarkContribThisMonthMinor

    const remainingToSpendMinor =
      expectedIncomeMinor - totalCommittedSavingsMinor - operatingSpendMinor

    const remainingDays = isCurrentMonth
      ? Math.max(1, totalDays - dayOfMonth + 1)
      : isPastMonth
        ? 0
        : totalDays
    // Never extrapolate a weekly rate higher than what's left for the entire month
    const remainingWeeks = remainingDays > 0 ? Math.max(1, remainingDays / 7) : 0
    const remainingPerWeekMinor =
      remainingWeeks > 0
        ? Math.round(remainingToSpendMinor / remainingWeeks)
        : 0

    const totalSpentMinor = operatingSpendMinor + oneOffSpendMinor
    const actualRemainingMinor =
      incomeActualMinor - operatingSpendMinor - totalCommittedSavingsMinor
    const projectedSpendMinor = Math.max(
      operatingSpendMinor,
      spendingTargetMinor,
    )
    const projectedRemainingMinor =
      expectedIncomeMinor - projectedSpendMinor - totalCommittedSavingsMinor
    const savingsRatePct =
      incomeActualMinor > 0
        ? Math.round(
            ((incomeActualMinor - operatingSpendMinor) / incomeActualMinor) *
              100,
          )
        : 0

    // 6. Categories list (current month + any category with an explicit target)
    const allCategoryNames = new Set<string>([
      ...currentCatMap.keys(),
      ...Object.keys(categoryTargetsMinor),
    ])

    const categories: Array<CashflowCategoryBreakdownDto> = []
    for (const catName of allCategoryNames) {
      const cur = currentCatMap.get(catName)
      const netAmountMinor = Math.max(0, cur?.amountMinor ?? 0)
      const targetMinor = categoryTargetsMinor[catName] ?? null
      // Skip categories whose debits & refunds netted completely to 0 (unless targeted)
      if (netAmountMinor === 0 && targetMinor === null) continue

      const priorMap = priorCatByMonth.get(catName)
      const avg3mMinor = priorMap
        ? Math.max(0, avgFromMap(priorMap))
        : 0
      const avg3mBreakdown = activePriorMonths.map((m) => ({
        monthKey: m,
        monthLabel: formatMonthLabel(m),
        amount: fromMinorUnits(Math.max(0, priorMap?.get(m) ?? 0)),
      }))

      categories.push({
        category: catName,
        amount: fromMinorUnits(netAmountMinor),
        oneOffAmount: fromMinorUnits(Math.max(0, cur?.oneOffMinor ?? 0)),
        avg3m: fromMinorUnits(avg3mMinor),
        avg3mBreakdown,
        target: targetMinor !== null ? fromMinorUnits(targetMinor) : null,
        count: cur?.count ?? 0,
      })
    }
    categories.sort((a, b) => b.amount - a.amount)

    // 7. Forward Checking Cash & Cash Floor (`future_debits_json` + fallback)
    let checkingBalanceMinor = 0
    const cardAccounts: Array<typeof normalizedAccounts.$inferSelect> = []
    for (const acct of accounts) {
      if (isCardAccount(acct)) {
        cardAccounts.push(acct)
        continue
      }
      if (acct.savingsAccount || acct.accountKind === 'savings') continue
      if (acct.balanceMinor != null) {
        const ils = toIlsMinor(acct.balanceMinor, acct.currency)
        if (ils !== null) checkingBalanceMinor += ils
      }
    }

    // Fetch latest batch with futureDebitsJson per provider
    const recentBatches = ctx.db
      .select({
        provider: rawIngestionBatches.provider,
        receivedAt: rawIngestionBatches.receivedAt,
        futureDebitsJson: rawIngestionBatches.futureDebitsJson,
      })
      .from(rawIngestionBatches)
      .where(
        and(
          eq(rawIngestionBatches.householdId, ctx.householdId),
          eq(rawIngestionBatches.payloadKind, 'bank'),
        ),
      )
      .orderBy(desc(rawIngestionBatches.receivedAt))
      .all()

    const latestBatchByProvider = new Map<
      string,
      { provider: string; futureDebitsJson: string | null }
    >()
    for (const b of recentBatches) {
      if (!latestBatchByProvider.has(b.provider)) {
        latestBatchByProvider.set(b.provider, b)
      }
    }

    const upcomingDebits: Array<UpcomingDebitDto> = []
    let upcomingCardDebitsMinor = 0
    const providersWithFutureDebits = new Set<string>()

    for (const [provider, batch] of latestBatchByProvider) {
      if (!batch.futureDebitsJson) continue
      let parsedList: z.infer<typeof futureDebitArraySchema> = []
      try {
        const parsed = futureDebitArraySchema.safeParse(
          JSON.parse(batch.futureDebitsJson),
        )
        if (parsed.success) parsedList = parsed.data
      } catch {
        continue
      }

      for (const item of parsedList) {
        const chargeDate = item.chargeDate ? item.chargeDate.slice(0, 10) : null
        // Skip already-past charge dates
        if (chargeDate && chargeDate < todayIso) continue
        const absAmount = Math.abs(item.amount)
        if (absAmount === 0) continue

        providersWithFutureDebits.add(provider)
        const absMinor = toMinorUnits(absAmount)
        const ilsMinor = toIlsMinor(absMinor, item.amountCurrency)
        if (ilsMinor !== null) {
          upcomingCardDebitsMinor += ilsMinor
        }
        upcomingDebits.push({
          provider,
          chargeDate,
          amount: absAmount,
          currency: normalizeProviderCurrency(item.amountCurrency),
          amountIls: ilsMinor !== null ? fromMinorUnits(ilsMinor) : null,
          source: 'future_debits',
        })
      }
    }

    // Fallback to open card balances for card providers that didn't report futureDebitsJson
    let usedOpenCardFallback = false
    for (const card of cardAccounts) {
      if (providersWithFutureDebits.has(card.provider)) continue
      if (card.balanceMinor != null && card.balanceMinor < 0) {
        const absMinor = -card.balanceMinor
        const ilsMinor = toIlsMinor(absMinor, card.currency)
        if (ilsMinor !== null) {
          upcomingCardDebitsMinor += ilsMinor
          usedOpenCardFallback = true
          upcomingDebits.push({
            provider: card.provider,
            chargeDate: null,
            amount: fromMinorUnits(absMinor),
            currency: normalizeProviderCurrency(card.currency),
            amountIls: fromMinorUnits(ilsMinor),
            source: 'open_card_balance',
          })
        }
      }
    }

    upcomingDebits.sort((a, b) =>
      (a.chargeDate ?? '9999-99-99').localeCompare(b.chargeDate ?? '9999-99-99'),
    )

    const emergencyFloorMinor = settingsRow?.emergencyFloorMinor ?? 0
    const freeAboveFloorMinor =
      checkingBalanceMinor -
      upcomingCardDebitsMinor -
      emergencyFloorMinor -
      totalLockedInCheckingMinor

    const upcomingCardDebitsSource:
      | 'future_debits'
      | 'open_card_balance'
      | 'none' =
      providersWithFutureDebits.size > 0
        ? 'future_debits'
        : usedOpenCardFallback
          ? 'open_card_balance'
          : 'none'

    const openInstallmentsTotalRemaining = installmentCandidates.reduce(
      (sum, item) => sum + item.remainingTotal,
      0,
    )

    return {
      monthKey,
      monthLabel: formatMonthLabel(monthKey),
      isCurrentMonth,
      isPastMonth,
      dayOfMonth,
      daysInMonth: totalDays,
      monthProgressPct,
      settings: settingsDto,
      income: {
        actual: fromMinorUnits(incomeActualMinor),
        expected: fromMinorUnits(expectedIncomeMinor),
        avg3m: fromMinorUnits(incomeAvg3mMinor),
        source: incomeSource,
        ...(forecast && {
          confidence: forecast.confidence,
          possiblePayerChange: forecast.reasons.includes('possible_payer_change'),
        }),
      },
      spending: {
        operating: fromMinorUnits(operatingSpendMinor),
        oneOff: fromMinorUnits(oneOffSpendMinor),
        total: fromMinorUnits(totalSpentMinor),
        avg3m: fromMinorUnits(operatingAvg3mMinor),
        avg3mBreakdown: activePriorMonths.map((m) => ({
          monthKey: m,
          monthLabel: formatMonthLabel(m),
          amount: fromMinorUnits(
            Math.max(0, priorOperatingByMonth.get(m) ?? 0),
          ),
        })),
        target: fromMinorUnits(spendingTargetMinor),
        targetSource: spendingTargetSource,
        remainingToSpend: fromMinorUnits(remainingToSpendMinor),
        remainingPerWeek: fromMinorUnits(remainingPerWeekMinor),
        uncategorizedAmount: fromMinorUnits(uncategorizedMinor),
        uncategorizedCount,
      },
      savings: {
        actual: fromMinorUnits(savingsActualMinor),
        planned: fromMinorUnits(plannedSavingsMinor),
        avg3m: fromMinorUnits(savingsAvg3mMinor),
        earmarkContributionsThisMonth: fromMinorUnits(
          totalEarmarkContribThisMonthMinor,
        ),
        totalCommittedThisMonth: fromMinorUnits(totalCommittedSavingsMinor),
      },
      net: {
        actualRemaining: fromMinorUnits(actualRemainingMinor),
        projectedRemaining: fromMinorUnits(projectedRemainingMinor),
        savingsRatePct,
      },
      categories,
      earmarks: {
        items: earmarkDtos,
        totalLockedInChecking: fromMinorUnits(totalLockedInCheckingMinor),
        totalContributionsThisMonth: fromMinorUnits(
          totalEarmarkContribThisMonthMinor,
        ),
        totalSpentFromEarmarksThisMonth: fromMinorUnits(
          totalSpentFromEarmarksThisMonthMinor,
        ),
      },
      openInstallments: {
        items: installmentCandidates,
        totalRemainingAhead: Number(openInstallmentsTotalRemaining.toFixed(2)),
      },
      forwardCash: {
        checkingBalance: fromMinorUnits(checkingBalanceMinor),
        upcomingCardDebitsTotal: fromMinorUnits(upcomingCardDebitsMinor),
        upcomingCardDebitsSource,
        upcomingDebits,
        emergencyFloor: fromMinorUnits(emergencyFloorMinor),
        lockedEarmarks: fromMinorUnits(totalLockedInCheckingMinor),
        freeAboveFloor: fromMinorUnits(freeAboveFloorMinor),
        nextSalaryDate: nextSalaryDateFrom(
          todayIso,
          settingsDto.expectedSalaryDay,
        ),
      },
      excluded: {
        cardSettlementsTotal: fromMinorUnits(cardSettlementsMinor),
        internalTransfersTotal: fromMinorUnits(internalTransfersMinor),
        otherExcludedTotal: fromMinorUnits(otherExcludedMinor),
        count: excludedItems.length,
        items: excludedItems,
      },
      untranslatedCurrencies: [...untranslatedSet].sort(),
    }
  },
)

export const getMonthlyCashFlow = monthlyCashFlowQuery()

export const getOperatingTimeline = defineQuery(
  (ctx, input: { month: string; nowIso: string; replay?: boolean }) => {
    const entries: OperatingEntry[] = []
    const oneOffMerchants = new Set<string>()
    const flow = monthlyCashFlowQuery(entries, input.replay, oneOffMerchants).handler(ctx, input)
    return { entries, flow, oneOffMerchants }
  },
)

export const listCashflowEarmarks = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(cashflowEarmarks)
    .where(eq(cashflowEarmarks.householdId, ctx.householdId))
    .all()

  return rows.map((row) => {
    const rawOverrides = parseEarmarkMonthOverridesJson(row.monthOverridesJson)
    const monthOverrides: Record<string, number> = {}
    for (const [k, minor] of Object.entries(rawOverrides)) {
      monthOverrides[k] = fromMinorUnits(minor)
    }
    return {
      id: row.id,
      name: row.name,
      status: row.status as 'active' | 'paused' | 'completed',
      targetAmount: fromOptionalMinorUnits(row.targetAmountMinor) ?? null,
      targetDate: row.targetDate ?? null,
      monthlyContribution: fromMinorUnits(row.monthlyContributionMinor),
      initialBalance: fromMinorUnits(row.initialBalanceMinor),
      startMonth: row.startMonth,
      monthOverrides,
      notes: row.notes ?? null,
    }
  })
})

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const updateCashflowSettings = defineMutation(
  (ctx, input: UpdateCashflowSettingsInput) => {
    const now = Date.now()
    const existing = ctx.db
      .select()
      .from(cashflowSettings)
      .where(eq(cashflowSettings.householdId, ctx.householdId))
      .get()

    const nextEmergencyFloorMinor =
      input.emergencyFloor !== undefined
        ? Math.max(0, toMinorUnits(input.emergencyFloor))
        : (existing?.emergencyFloorMinor ?? 0)
    const nextExpectedSalaryDay =
      input.expectedSalaryDay !== undefined
        ? Math.max(1, Math.min(31, Math.round(input.expectedSalaryDay)))
        : (existing?.expectedSalaryDay ?? 10)
    const nextExpectedIncomeMinor =
      input.expectedMonthlyIncome !== undefined
        ? input.expectedMonthlyIncome === null
          ? null
          : Math.max(0, toMinorUnits(input.expectedMonthlyIncome))
        : (existing?.expectedMonthlyIncomeMinor ?? null)
    const nextVariableBudgetMinor =
      input.variableBudget !== undefined
        ? input.variableBudget === null
          ? null
          : Math.max(0, toMinorUnits(input.variableBudget))
        : (existing?.variableBudgetMinor ?? null)
    const nextPlannedSavingsMinor =
      input.plannedSavings !== undefined
        ? input.plannedSavings === null
          ? null
          : Math.max(0, toMinorUnits(input.plannedSavings))
        : (existing?.plannedSavingsMinor ?? null)

    if (existing) {
      ctx.db
        .update(cashflowSettings)
        .set({
          emergencyFloorMinor: nextEmergencyFloorMinor,
          expectedSalaryDay: nextExpectedSalaryDay,
          expectedMonthlyIncomeMinor: nextExpectedIncomeMinor,
          variableBudgetMinor: nextVariableBudgetMinor,
          plannedSavingsMinor: nextPlannedSavingsMinor,
          updatedAt: now,
        })
        .where(eq(cashflowSettings.householdId, ctx.householdId))
        .run()
    } else {
      ctx.db
        .insert(cashflowSettings)
        .values({
          householdId: ctx.householdId,
          emergencyFloorMinor: nextEmergencyFloorMinor,
          expectedSalaryDay: nextExpectedSalaryDay,
          expectedMonthlyIncomeMinor: nextExpectedIncomeMinor,
          variableBudgetMinor: nextVariableBudgetMinor,
          plannedSavingsMinor: nextPlannedSavingsMinor,
          categoryTargetsJson: serializeCategoryTargetsJson({}),
          updatedAt: now,
        })
        .run()
    }

    return null
  },
)

export const setCategoryTarget = defineMutation(
  (ctx, input: { category: string; targetAmount: number | null }) => {
    const category = input.category.trim()
    if (!category) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Category name is required',
      })
    }
    const now = Date.now()
    const existing = ctx.db
      .select()
      .from(cashflowSettings)
      .where(eq(cashflowSettings.householdId, ctx.householdId))
      .get()

    const targets = parseCategoryTargetsJson(existing?.categoryTargetsJson)
    if (input.targetAmount === null || input.targetAmount <= 0) {
      delete targets[category]
    } else {
      targets[category] = toMinorUnits(input.targetAmount)
    }
    const nextJson = serializeCategoryTargetsJson(targets)

    if (existing) {
      ctx.db
        .update(cashflowSettings)
        .set({ categoryTargetsJson: nextJson, updatedAt: now })
        .where(eq(cashflowSettings.householdId, ctx.householdId))
        .run()
    } else {
      ctx.db
        .insert(cashflowSettings)
        .values({
          householdId: ctx.householdId,
          emergencyFloorMinor: 0,
          expectedSalaryDay: 10,
          categoryTargetsJson: nextJson,
          updatedAt: now,
        })
        .run()
    }

    return null
  },
)

export const upsertCashflowEarmark = defineMutation(
  (ctx, input: UpsertCashflowEarmarkInput) => {
    const now = Date.now()
    const name = input.name.trim()
    if (!name) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Earmark name is required',
      })
    }

    const targetAmountMinor =
      input.targetAmount != null && input.targetAmount > 0
        ? toMinorUnits(input.targetAmount)
        : null
    const monthlyContributionMinor = Math.max(
      0,
      toMinorUnits(input.monthlyContribution),
    )
    const initialBalanceMinor = Math.max(
      0,
      toMinorUnits(input.initialBalance ?? 0),
    )
    const status = input.status ?? 'active'

    if (input.id) {
      const existing = ctx.db
        .select()
        .from(cashflowEarmarks)
        .where(
          and(
            eq(cashflowEarmarks.id, input.id),
            eq(cashflowEarmarks.householdId, ctx.householdId),
          ),
        )
        .get()
      if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Earmark not found',
      })
    }

      ctx.db
        .update(cashflowEarmarks)
        .set({
          name,
          targetAmountMinor,
          targetDate: input.targetDate?.trim() || null,
          monthlyContributionMinor,
          initialBalanceMinor,
          startMonth: input.startMonth,
          status,
          notes: input.notes?.trim() || null,
          updatedAt: now,
        })
        .where(eq(cashflowEarmarks.id, existing.id))
        .run()

      return { id: existing.id }
    }

    const id = randomUUID()
    ctx.db
      .insert(cashflowEarmarks)
      .values({
        id,
        householdId: ctx.householdId,
        name,
        targetAmountMinor,
        targetDate: input.targetDate?.trim() || null,
        monthlyContributionMinor,
        initialBalanceMinor,
        startMonth: input.startMonth,
        status,
        monthOverridesJson: serializeEarmarkMonthOverridesJson({}),
        notes: input.notes?.trim() || null,
        createdAt: now,
        updatedAt: now,
      })
      .run()

    return { id }
  },
)

export const setEarmarkMonthOverride = defineMutation(
  (
    ctx,
    input: { earmarkId: string; monthKey: string; amount: number | null },
  ) => {
    const existing = ctx.db
      .select()
      .from(cashflowEarmarks)
      .where(
        and(
          eq(cashflowEarmarks.id, input.earmarkId),
          eq(cashflowEarmarks.householdId, ctx.householdId),
        ),
      )
      .get()
    if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Earmark not found',
      })
    }

    const overrides = parseEarmarkMonthOverridesJson(existing.monthOverridesJson)
    if (input.amount === null) {
      delete overrides[input.monthKey]
    } else {
      overrides[input.monthKey] = Math.max(0, toMinorUnits(input.amount))
    }

    ctx.db
      .update(cashflowEarmarks)
      .set({
        monthOverridesJson: serializeEarmarkMonthOverridesJson(overrides),
        updatedAt: Date.now(),
      })
      .where(eq(cashflowEarmarks.id, existing.id))
      .run()

    return null
  },
)

export const deleteCashflowEarmark = defineMutation(
  (ctx, input: { earmarkId: string }) => {
    const existing = ctx.db
      .select()
      .from(cashflowEarmarks)
      .where(
        and(
          eq(cashflowEarmarks.id, input.earmarkId),
          eq(cashflowEarmarks.householdId, ctx.householdId),
        ),
      )
      .get()
    if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Earmark not found',
      })
    }

    // Clear any transaction links pointing to this earmark
    ctx.db
      .update(normalizedTransactions)
      .set({ householdEarmarkId: null, updatedAt: Date.now() })
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          eq(normalizedTransactions.householdEarmarkId, existing.id),
        ),
      )
      .run()

    ctx.db
      .delete(cashflowEarmarks)
      .where(eq(cashflowEarmarks.id, existing.id))
      .run()

    return null
  },
)
