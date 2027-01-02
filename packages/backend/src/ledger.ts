import { randomUUID } from 'node:crypto'
import {
  CANONICAL_CATEGORIES,
  classifyTransactionHeuristic,
  normalizeMerchantKey,
  normalizeProviderCurrency,
} from '@tuck/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm'
import { toIsraelDateKey } from './cashflow.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
} from './money.ts'
import {
  cashflowEarmarks,
  categoryRules,
  normalizedAccounts,
  normalizedTransactions,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import type {
  AutoClassificationResult,
  NormalizedAccountKind,
  RawIngestionProvider,
  TransactionHouseholdOverlaySnapshot,
} from '@tuck/shared'
import type { SQL } from 'drizzle-orm'

export interface AccountSummaryDto {
  id: string
  provider: RawIngestionProvider
  accountNumber: string
  currency?: string
  balance?: number
  balanceDate?: string
  cardFrame?: number
  cardType?: 'bankIssued' | 'companyIssued'
  accountKind?: NormalizedAccountKind
  savingsAccount?: boolean
  earliestCoveredDate?: string
  latestCoveredDate?: string
  lastSuccessfulSyncAt: number
}

export interface HouseholdAnnotationDto {
  spendingKind?: 'fixed' | 'variable'
  category?: string
  notes?: string
  excluded?: boolean
  oneOff?: boolean
  earmarkId?: string
}

export interface TransactionItemDto {
  id: string
  provider: RawIngestionProvider
  accountNumber: string
  type: 'normal' | 'installments'
  date: string
  processedDate: string
  originalAmount: number
  originalCurrency: string
  chargedAmount: number
  chargedCurrency?: string
  description: string
  memo?: string
  status: 'completed' | 'pending'
  installments?: { number: number; total: number }
  providerCategory?: string
  merchantKey?: string
  autoCategory?: string
  autoCategorySource?: 'rule' | 'heuristic' | 'provider'
  autoExcluded?: boolean
  household?: HouseholdAnnotationDto
}

export interface CategoryRuleDto {
  id: string
  matchKey: string
  sampleDescription: string
  category: string
  excluded?: boolean
  createdAt: number
  updatedAt: number
}

export interface TransactionPageCursor {
  date: string
  id: string
}

export interface TransactionPageResult {
  page: Array<TransactionItemDto>
  isDone: boolean
  nextCursor: TransactionPageCursor | null
}

export interface MonthlySpendingCategoryDto {
  category: string
  amount: number
  count: number
}

export interface MonthlySpendingSummaryDto {
  monthLabel: string
  monthKey: string
  totalSpent: number
  uncategorizedSpent: number
  topCategories: Array<MonthlySpendingCategoryDto>
}

export interface ListTransactionsInput {
  provider?: RawIngestionProvider
  accountNumber?: string
  status?: 'completed' | 'pending'
  category?: string
  categoryMatch?: 'exact' | 'contains'
  search?: string
  startDate?: string
  endDate?: string
  excluded?: boolean
  oneOff?: boolean
  minAmount?: number
  maxAmount?: number
  limit?: number
}

export interface SearchTransactionsSummaryResult {
  matchedCount: number
  totalsByCurrency: Record<
    string,
    {
      net: number
      outflows: number
      inflows: number
    }
  >
  transactions: Array<TransactionItemDto>
}

export interface ListTransactionsPageInput {
  month?: string
  cursor?: TransactionPageCursor | null
  limit?: number
  provider?: RawIngestionProvider
  accountNumber?: string
  status?: 'completed' | 'pending'
  category?: string
  search?: string
}

export interface TransactionStatsInput {
  provider?: RawIngestionProvider
  accountNumber?: string
  status?: 'completed' | 'pending'
}

export interface UpdateTransactionHouseholdInput {
  spendingKind?: 'fixed' | 'variable' | null
  transactionId: string
  category?: string
  notes?: string
  excluded?: boolean
  oneOff?: boolean
  earmarkId?: string | null
  applyToSimilar?: boolean
}

export interface BatchTransactionUpdateItemInput {
  transactionId: string
  category?: string | null
  notes?: string | null
  excluded?: boolean | null
  oneOff?: boolean | null
  earmarkId?: string | null
}

export interface BatchUpdateTransactionsInput {
  updates: Array<BatchTransactionUpdateItemInput>
}

export interface BatchUpdateTransactionsResult {
  updatedCount: number
  previousStates: Array<TransactionHouseholdOverlaySnapshot>
}

const NON_SPENDING_CATEGORIES = new Set<string>(
  CANONICAL_CATEGORIES.filter((c) => c.isTransfer || c.id === 'income').map(
    (c) => c.label,
  ),
)

function mapTransactionRow(
  row: typeof normalizedTransactions.$inferSelect,
) {
  const hasHousehold =
    row.householdCategory !== null ||
    row.householdNotes !== null ||
    row.householdExcluded !== null ||
    row.householdSpendingKind != null ||
    row.householdOneOff !== null ||
    row.householdEarmarkId !== null

  return {
    id: row.id,
    provider: row.provider as RawIngestionProvider,
    accountNumber: row.accountNumber,
    type: row.type as 'normal' | 'installments',
    date: row.date,
    processedDate: row.processedDate,
    originalAmount: fromMinorUnits(row.originalAmountMinor),
    originalCurrency: row.originalCurrency,
    chargedAmount: fromMinorUnits(row.chargedAmountMinor),
    chargedCurrency: row.chargedCurrency ?? undefined,
    description: row.description,
    memo: row.memo ?? undefined,
    status: row.status as 'completed' | 'pending',
    installments:
      row.installmentNumber !== null && row.installmentTotal !== null
        ? { number: row.installmentNumber, total: row.installmentTotal }
        : undefined,
    providerCategory: row.providerCategory ?? undefined,
    merchantKey: row.merchantKey ?? undefined,
    autoCategory: row.autoCategory ?? undefined,
    autoCategorySource:
      (row.autoCategorySource as 'rule' | 'heuristic' | 'provider' | null) ??
      undefined,
    autoExcluded: row.autoExcluded ?? undefined,
    household: hasHousehold
      ? {
          ...(row.householdCategory !== null
            ? { category: row.householdCategory }
            : {}),
          ...(row.householdNotes !== null
            ? { notes: row.householdNotes }
            : {}),
          ...(row.householdExcluded !== null
            ? { excluded: row.householdExcluded }
            : {}),
          ...(row.householdSpendingKind && !row.householdOneOff
            ? { spendingKind: row.householdSpendingKind }
            : {}),
          ...(row.householdOneOff !== null
            ? { oneOff: row.householdOneOff }
            : {}),
          ...(row.householdEarmarkId !== null
            ? { earmarkId: row.householdEarmarkId }
            : {}),
        }
      : undefined,
  }
}

function matchesClientFilters(
  row: typeof normalizedTransactions.$inferSelect,
  filters: { category?: string; search?: string },
) {
  if (filters.category !== undefined) {
    const resolved =
      row.householdCategory ?? row.autoCategory ?? row.providerCategory
    if (filters.category === '__uncategorized__') {
      if (resolved) return false
    } else if (resolved !== filters.category) {
      return false
    }
  }

  const normalizedSearch = filters.search?.trim().toLowerCase() ?? ''
  if (normalizedSearch) {
    const haystack = [
      row.description,
      row.memo ?? '',
      row.providerCategory ?? '',
      row.autoCategory ?? '',
      row.householdCategory ?? '',
      row.householdNotes ?? '',
    ]
      .join(' ')
      .toLowerCase()
    if (!haystack.includes(normalizedSearch)) return false
  }
  return true
}

export const listAccounts = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(normalizedAccounts)
    .where(eq(normalizedAccounts.householdId, ctx.householdId))
    .all()

  return rows
    .map((account) => ({
      id: account.id,
      provider: account.provider as RawIngestionProvider,
      accountNumber: account.accountNumber,
      currency: account.currency ?? undefined,
      balance: fromOptionalMinorUnits(account.balanceMinor),
      balanceDate: account.balanceDate ?? undefined,
      cardFrame: fromOptionalMinorUnits(account.cardFrameMinor),
      cardType:
        (account.cardType as 'bankIssued' | 'companyIssued' | null) ??
        undefined,
      accountKind:
        (account.accountKind as NormalizedAccountKind | null) ?? undefined,
      savingsAccount: account.savingsAccount ?? undefined,
      earliestCoveredDate: account.earliestCoveredDate ?? undefined,
      latestCoveredDate: account.latestCoveredDate ?? undefined,
      lastSuccessfulSyncAt: account.lastSuccessfulSyncAt,
    }))
    .sort((a, b) =>
      `${a.provider}:${a.accountNumber}`.localeCompare(
        `${b.provider}:${b.accountNumber}`,
      ),
    )
})

function buildTransactionFilterConditions(
  householdId: string,
  opts: ListTransactionsInput,
) {
  const conditions: Array<SQL> = [
    eq(normalizedTransactions.householdId, householdId),
  ]
  if (opts.provider) {
    conditions.push(eq(normalizedTransactions.provider, opts.provider))
  }
  if (opts.accountNumber) {
    conditions.push(
      eq(normalizedTransactions.accountNumber, opts.accountNumber),
    )
  }
  if (opts.status) {
    conditions.push(eq(normalizedTransactions.status, opts.status))
  }
  if (opts.startDate) {
    conditions.push(gte(normalizedTransactions.date, opts.startDate))
  }
  if (opts.endDate) {
    conditions.push(lt(normalizedTransactions.date, `${opts.endDate}\uffff`))
  }
  if (opts.excluded === false) {
    conditions.push(
      sql`COALESCE(${normalizedTransactions.householdExcluded}, ${normalizedTransactions.autoExcluded}, 0) = 0`,
    )
  } else if (opts.excluded === true) {
    conditions.push(
      sql`COALESCE(${normalizedTransactions.householdExcluded}, ${normalizedTransactions.autoExcluded}, 0) = 1`,
    )
  }
  if (opts.oneOff === false) {
    conditions.push(
      sql`COALESCE(${normalizedTransactions.householdOneOff}, 0) = 0`,
    )
  } else if (opts.oneOff === true) {
    conditions.push(
      sql`COALESCE(${normalizedTransactions.householdOneOff}, 0) = 1`,
    )
  }
  if (opts.minAmount !== undefined) {
    conditions.push(
      sql`ABS(${normalizedTransactions.chargedAmountMinor}) >= ${toMinorUnits(opts.minAmount)}`,
    )
  }
  if (opts.maxAmount !== undefined) {
    conditions.push(
      sql`ABS(${normalizedTransactions.chargedAmountMinor}) <= ${toMinorUnits(opts.maxAmount)}`,
    )
  }
  if (opts.category !== undefined) {
    if (opts.category === '__uncategorized__') {
      conditions.push(
        sql`COALESCE(${normalizedTransactions.householdCategory}, ${normalizedTransactions.autoCategory}, ${normalizedTransactions.providerCategory}) IS NULL`,
      )
    } else if (opts.categoryMatch === 'contains') {
      const needle = opts.category.trim().toLowerCase()
      if (needle) {
        conditions.push(
          sql`INSTR(LOWER(COALESCE(NULLIF(${normalizedTransactions.householdCategory}, ''), NULLIF(${normalizedTransactions.autoCategory}, ''), NULLIF(${normalizedTransactions.providerCategory}, ''), 'לא מסווג')), ${needle}) > 0`,
        )
      }
    } else if (opts.category.trim()) {
      conditions.push(
        sql`COALESCE(${normalizedTransactions.householdCategory}, ${normalizedTransactions.autoCategory}, ${normalizedTransactions.providerCategory}) = ${opts.category}`,
      )
    }
  }
  const normalizedSearch = opts.search?.trim().toLowerCase()
  if (normalizedSearch) {
    conditions.push(
      sql`INSTR(LOWER(
        COALESCE(${normalizedTransactions.description}, '') || ' ' ||
        COALESCE(${normalizedTransactions.memo}, '') || ' ' ||
        COALESCE(${normalizedTransactions.providerCategory}, '') || ' ' ||
        COALESCE(${normalizedTransactions.autoCategory}, '') || ' ' ||
        COALESCE(${normalizedTransactions.householdCategory}, '') || ' ' ||
        COALESCE(${normalizedTransactions.householdNotes}, '')
      ), ${normalizedSearch}) > 0`,
    )
  }
  return conditions
}

export const listTransactions = defineQuery(
  (ctx, input?: ListTransactionsInput) => {
    const opts = input ?? {}
    const limit = Math.max(1, Math.min(opts.limit ?? 200, 500))
    const conditions = buildTransactionFilterConditions(ctx.householdId, opts)

    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(and(...conditions))
      .orderBy(desc(normalizedTransactions.date), desc(normalizedTransactions.id))
      .limit(limit)
      .all()

    return rows.map(mapTransactionRow)
  },
)

export const searchTransactionsWithSummary = defineQuery(
  (ctx, input?: ListTransactionsInput): SearchTransactionsSummaryResult => {
    const opts = input ?? {}
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 500))
    const conditions = buildTransactionFilterConditions(ctx.householdId, opts)
    const whereClause = and(...conditions)

    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(whereClause)
      .orderBy(desc(normalizedTransactions.date), desc(normalizedTransactions.id))
      .limit(limit)
      .all()

    const currencyExpr = sql<string>`COALESCE(${normalizedTransactions.chargedCurrency}, ${normalizedTransactions.originalCurrency}, 'ILS')`
    const summaryRows = ctx.db
      .select({
        currency: currencyExpr,
        count: sql<number>`COUNT(*)`,
        netMinor: sql<number>`COALESCE(SUM(${normalizedTransactions.chargedAmountMinor}), 0)`,
        outflowsMinor: sql<number>`COALESCE(SUM(CASE WHEN ${normalizedTransactions.chargedAmountMinor} < 0 THEN -${normalizedTransactions.chargedAmountMinor} ELSE 0 END), 0)`,
        inflowsMinor: sql<number>`COALESCE(SUM(CASE WHEN ${normalizedTransactions.chargedAmountMinor} > 0 THEN ${normalizedTransactions.chargedAmountMinor} ELSE 0 END), 0)`,
      })
      .from(normalizedTransactions)
      .where(whereClause)
      .groupBy(currencyExpr)
      .all()

    let matchedCount = 0
    const minorBuckets = new Map<
      string,
      { netMinor: number; outflowsMinor: number; inflowsMinor: number }
    >()
    for (const row of summaryRows) {
      matchedCount += Number(row.count)
      const ccy = normalizeProviderCurrency(row.currency)
      const existing = minorBuckets.get(ccy)
      if (existing) {
        existing.netMinor += Number(row.netMinor)
        existing.outflowsMinor += Number(row.outflowsMinor)
        existing.inflowsMinor += Number(row.inflowsMinor)
      } else {
        minorBuckets.set(ccy, {
          netMinor: Number(row.netMinor),
          outflowsMinor: Number(row.outflowsMinor),
          inflowsMinor: Number(row.inflowsMinor),
        })
      }
    }

    const totalsByCurrency: SearchTransactionsSummaryResult['totalsByCurrency'] =
      {}
    for (const [ccy, bucket] of minorBuckets) {
      totalsByCurrency[ccy] = {
        net: fromMinorUnits(bucket.netMinor),
        outflows: fromMinorUnits(bucket.outflowsMinor),
        inflows: fromMinorUnits(bucket.inflowsMinor),
      }
    }

    return {
      matchedCount,
      totalsByCurrency,
      transactions: rows.map(mapTransactionRow),
    }
  },
)

export const getTransactionsByIds = defineQuery(
  (ctx, input: { transactionIds: Array<string> }) => {
    const uniqueIds = Array.from(
      new Set(input.transactionIds.map((id) => id.trim()).filter(Boolean)),
    )
    if (uniqueIds.length === 0) return []
    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          inArray(normalizedTransactions.id, uniqueIds),
        ),
      )
      .all()
    return rows.map(mapTransactionRow)
  },
)

export const listTransactionsPage = defineQuery(
  (ctx, input?: ListTransactionsPageInput) => {
    const opts = input ?? {}
    const pageSize = Math.max(1, Math.min(opts.limit ?? 50, 200))

    const conditions: Array<SQL> = [
      eq(normalizedTransactions.householdId, ctx.householdId),
    ]
    if (opts.provider) {
      conditions.push(eq(normalizedTransactions.provider, opts.provider))
    }
    if (opts.accountNumber) {
      conditions.push(
        eq(normalizedTransactions.accountNumber, opts.accountNumber),
      )
    }
    if (opts.status) {
      conditions.push(eq(normalizedTransactions.status, opts.status))
    }
    if (opts.month) {
      // Bound the scan before applying Jerusalem calendar days to mixed date/timestamp rows.
      const start = new Date(opts.month + '-01T00:00:00Z')
      const end = new Date(start)
      end.setUTCMonth(end.getUTCMonth() + 1)
      end.setUTCDate(2)
      start.setUTCDate(0)
      conditions.push(
        gte(normalizedTransactions.date, start.toISOString().slice(0, 10)),
        lt(normalizedTransactions.date, end.toISOString().slice(0, 10)),
      )
    }
    if (opts.cursor) {
      const cursorCond = or(
        lt(normalizedTransactions.date, opts.cursor.date),
        and(
          eq(normalizedTransactions.date, opts.cursor.date),
          lt(normalizedTransactions.id, opts.cursor.id),
        ),
      )
      if (cursorCond) conditions.push(cursorCond)
    }

    const hasPostFilter = Boolean(
      opts.month || opts.category !== undefined || opts.search?.trim(),
    )

    if (!hasPostFilter) {
      const rows = ctx.db
        .select()
        .from(normalizedTransactions)
        .where(and(...conditions))
        .orderBy(
          desc(normalizedTransactions.date),
          desc(normalizedTransactions.id),
        )
        .limit(pageSize + 1)
        .all()

      const hasMore = rows.length > pageSize
      const slice = hasMore ? rows.slice(0, pageSize) : rows
      const last = slice[slice.length - 1]
      return {
        page: slice.map(mapTransactionRow),
        isDone: !hasMore,
        nextCursor: hasMore && last ? { date: last.date, id: last.id } : null,
      }
    }

    // When searching/category-filtering, scan in batches until we fill pageSize or exhaust.
    const matched: Array<typeof normalizedTransactions.$inferSelect> = []
    let scanCursor = opts.cursor ?? null
    let exhausted = false

    while (matched.length <= pageSize && !exhausted) {
      const scanConditions = [...conditions]
      if (scanCursor && scanCursor !== opts.cursor) {
        const nextCond = or(
          lt(normalizedTransactions.date, scanCursor.date),
          and(
            eq(normalizedTransactions.date, scanCursor.date),
            lt(normalizedTransactions.id, scanCursor.id),
          ),
        )
        if (nextCond) scanConditions.push(nextCond)
      }

      const batchSize = 200
      const batch = ctx.db
        .select()
        .from(normalizedTransactions)
        .where(and(...scanConditions))
        .orderBy(
          desc(normalizedTransactions.date),
          desc(normalizedTransactions.id),
        )
        .limit(batchSize)
        .all()

      if (batch.length < batchSize) {
        exhausted = true
      }

      for (const row of batch) {
        scanCursor = { date: row.date, id: row.id }
        if (opts.month && toIsraelDateKey(row.date).slice(0, 7) !== opts.month) {
          continue
        }
        if (
          matchesClientFilters(row, {
            category: opts.category,
            search: opts.search,
          })
        ) {
          matched.push(row)
          if (matched.length > pageSize) break
        }
      }
    }

    const hasMore = matched.length > pageSize
    const slice = hasMore ? matched.slice(0, pageSize) : matched
    const last = slice[slice.length - 1]
    return {
      page: slice.map(mapTransactionRow),
      isDone: !hasMore,
      nextCursor: hasMore && last ? { date: last.date, id: last.id } : null,
    }
  },
)

export const getTransactionStats = defineQuery(
  (ctx, input?: TransactionStatsInput) => {
    const opts = input ?? {}
    const conditions: Array<SQL> = [
      eq(normalizedTransactions.householdId, ctx.householdId),
    ]
    if (opts.provider) {
      conditions.push(eq(normalizedTransactions.provider, opts.provider))
    }
    if (opts.accountNumber) {
      conditions.push(
        eq(normalizedTransactions.accountNumber, opts.accountNumber),
      )
    }
    if (opts.status) {
      conditions.push(eq(normalizedTransactions.status, opts.status))
    }

    const row = ctx.db
      .select({ totalCount: sql<number>`count(*)` })
      .from(normalizedTransactions)
      .where(and(...conditions))
      .get()

    return { totalCount: row?.totalCount ?? 0 }
  },
)

export const getMonthlySpendingSummary = defineQuery(
  (ctx, input?: { month?: string }) => {
    const now = new Date()
    const monthKey =
      input?.month ??
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const [yearStr, monthStr] = monthKey.split('-')
    const year = Number(yearStr)
    const monthNum = Number(monthStr)
    const nextYear = monthNum === 12 ? year + 1 : year
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1
    const monthStart = `${monthKey}-01`
    const nextMonthStart = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-01`

    const labelDate = new Date(Date.UTC(year, monthNum - 1, 1))
    const monthLabel = new Intl.DateTimeFormat('he-IL', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(labelDate)

    const resolvedCategoryExpr = sql<string | null>`COALESCE(${normalizedTransactions.householdCategory}, ${normalizedTransactions.autoCategory}, ${normalizedTransactions.providerCategory})`
    const rows = ctx.db
      .select({
        resolvedCategory: resolvedCategoryExpr,
        netMinor: sql<number>`COALESCE(SUM(${normalizedTransactions.chargedAmountMinor}), 0)`,
        debitMinor: sql<number>`COALESCE(SUM(CASE WHEN ${normalizedTransactions.chargedAmountMinor} < 0 THEN -${normalizedTransactions.chargedAmountMinor} ELSE 0 END), 0)`,
        totalCount: sql<number>`COUNT(*)`,
        debitCount: sql<number>`COALESCE(SUM(CASE WHEN ${normalizedTransactions.chargedAmountMinor} < 0 THEN 1 ELSE 0 END), 0)`,
      })
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          gte(normalizedTransactions.date, monthStart),
          lt(normalizedTransactions.date, nextMonthStart),
          sql`COALESCE(${normalizedTransactions.householdExcluded}, ${normalizedTransactions.autoExcluded}, 0) = 0`,
        ),
      )
      .groupBy(resolvedCategoryExpr)
      .all()

    let totalSpentMinor = 0
    let uncategorizedSpentMinor = 0
    const categories: Array<MonthlySpendingCategoryDto> = []

    for (const row of rows) {
      if (!row.resolvedCategory) {
        const spendMinor = Math.max(0, Number(row.debitMinor))
        if (spendMinor > 0) {
          uncategorizedSpentMinor += spendMinor
          totalSpentMinor += spendMinor
          categories.push({
            category: 'ללא קטגוריה',
            amount: fromMinorUnits(spendMinor),
            count: Number(row.debitCount),
          })
        }
        continue
      }

      if (NON_SPENDING_CATEGORIES.has(row.resolvedCategory)) {
        continue
      }

      const netSpendMinor = Math.max(0, -Number(row.netMinor))
      if (netSpendMinor > 0) {
        totalSpentMinor += netSpendMinor
        categories.push({
          category: row.resolvedCategory,
          amount: fromMinorUnits(netSpendMinor),
          count: Number(row.totalCount),
        })
      }
    }

    categories.sort((a, b) => b.amount - a.amount)

    return {
      monthLabel,
      monthKey,
      totalSpent: fromMinorUnits(totalSpentMinor),
      uncategorizedSpent: fromMinorUnits(uncategorizedSpentMinor),
      topCategories: categories,
    }
  },
)

export const listCategoryRules = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(categoryRules)
    .where(eq(categoryRules.householdId, ctx.householdId))
    .orderBy(desc(categoryRules.updatedAt))
    .all()

  return rows.map((r) => ({
    id: r.id,
    matchKey: r.matchKey,
    sampleDescription: r.sampleDescription,
    category: r.category,
    excluded: r.excluded ?? undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }))
})

export const updateTransactionHousehold = defineMutation(
  (ctx, input: UpdateTransactionHouseholdInput) => {
    const existing = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.id, input.transactionId),
          eq(normalizedTransactions.householdId, ctx.householdId),
        ),
      )
      .get()

    if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Transaction not found',
      })
    }

    const now = Date.now()
    const trimmedCategory =
      input.category !== undefined
        ? input.category.trim() || null
        : existing.householdCategory
    const trimmedNotes =
      input.notes !== undefined
        ? input.notes.trim() || null
        : existing.householdNotes
    const nextExcluded =
      input.excluded !== undefined
        ? input.excluded
        : existing.householdExcluded
    const nextOneOff =
      input.oneOff !== undefined
        ? input.oneOff
          ? true
          : null
        : existing.householdOneOff
    const nextEarmarkId =
      input.earmarkId !== undefined
        ? input.earmarkId?.trim() || null
        : existing.householdEarmarkId

    ctx.db
      .update(normalizedTransactions)
      .set({
        householdCategory: trimmedCategory,
        householdNotes: trimmedNotes,
        householdExcluded: nextExcluded,
        householdOneOff: nextOneOff,
        householdSpendingKind: input.spendingKind,
        householdEarmarkId: nextEarmarkId,
        updatedAt: now,
      })
      .where(eq(normalizedTransactions.id, existing.id))
      .run()

    if (input.applyToSimilar && trimmedCategory) {
      const matchKey = normalizeMerchantKey(
        existing.description,
        existing.memo,
      )

      if (matchKey) {
        const sampleLabel =
          existing.memo && matchKey.includes(' | ')
            ? `${existing.description} (${matchKey.split(' | ')[1]})`
            : existing.description
        const existingRule = ctx.db
          .select()
          .from(categoryRules)
          .where(
            and(
              eq(categoryRules.householdId, ctx.householdId),
              eq(categoryRules.matchKey, matchKey),
            ),
          )
          .get()

        if (existingRule) {
          ctx.db
            .update(categoryRules)
            .set({
              category: trimmedCategory,
              excluded: nextExcluded ?? null,
              sampleDescription: sampleLabel,
              updatedAt: now,
            })
            .where(eq(categoryRules.id, existingRule.id))
            .run()
        } else {
          ctx.db
            .insert(categoryRules)
            .values({
              id: randomUUID(),
              householdId: ctx.householdId,
              matchKey,
              sampleDescription: sampleLabel,
              category: trimmedCategory,
              excluded: nextExcluded ?? null,
              createdAt: now,
              updatedAt: now,
            })
            .run()
        }

        const autoExcluded = Boolean(nextExcluded)

        // Update matching rows (recomputing key with memo so generic bank
        // transfers only match the same counterparty)
        const allHouseholdRows = ctx.db
          .select()
          .from(normalizedTransactions)
          .where(eq(normalizedTransactions.householdId, ctx.householdId))
          .all()

        for (const row of allHouseholdRows) {
          if (normalizeMerchantKey(row.description, row.memo) === matchKey) {
            ctx.db
              .update(normalizedTransactions)
              .set({
                merchantKey: matchKey,
                autoCategory: trimmedCategory,
                autoCategorySource: 'rule',
                autoExcluded,
                updatedAt: now,
              })
              .where(eq(normalizedTransactions.id, row.id))
              .run()
          }
        }
      }
    }

    return null
  },
)

export const batchUpdateTransactions = defineMutation(
  (ctx, input: BatchUpdateTransactionsInput): BatchUpdateTransactionsResult => {
    if (input.updates.length === 0) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'At least one transaction update is required',
      })
    }
    if (input.updates.length > 500) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Cannot batch update more than 500 transactions at once',
      })
    }

    const uniqueIds = Array.from(
      new Set(input.updates.map((u) => u.transactionId.trim()).filter(Boolean)),
    )
    if (uniqueIds.length !== input.updates.length) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Duplicate or empty transactionId in batch update',
      })
    }

    const requestedEarmarkIds = Array.from(
      new Set(
        input.updates
          .map((u) => (typeof u.earmarkId === 'string' ? u.earmarkId.trim() : ''))
          .filter(Boolean),
      ),
    )

    if (requestedEarmarkIds.length > 0) {
      const foundEarmarks = ctx.db
        .select({ id: cashflowEarmarks.id })
        .from(cashflowEarmarks)
        .where(
          and(
            eq(cashflowEarmarks.householdId, ctx.householdId),
            inArray(cashflowEarmarks.id, requestedEarmarkIds),
          ),
        )
        .all()
      const foundEarmarkSet = new Set(foundEarmarks.map((e) => e.id))
      const missingEarmarks = requestedEarmarkIds.filter(
        (id) => !foundEarmarkSet.has(id),
      )
      if (missingEarmarks.length > 0) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: `Earmark not found: ${missingEarmarks.join(', ')}`,
        })
      }
    }

    const existingRows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          inArray(normalizedTransactions.id, uniqueIds),
        ),
      )
      .all()

    const byId = new Map(existingRows.map((row) => [row.id, row]))
    const missingIds = uniqueIds.filter((id) => !byId.has(id))
    if (missingIds.length > 0) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: `Transactions not found: ${missingIds.join(', ')}`,
      })
    }

    const now = Date.now()
    const previousStates: Array<TransactionHouseholdOverlaySnapshot> = []

    for (const item of input.updates) {
      const existing = byId.get(item.transactionId)!
      previousStates.push({
        transactionId: existing.id,
        householdCategory: existing.householdCategory,
        householdNotes: existing.householdNotes,
        householdExcluded: existing.householdExcluded,
        householdOneOff: existing.householdOneOff,
        householdEarmarkId: existing.householdEarmarkId,
      })

      const nextCategory =
        item.category !== undefined
          ? item.category?.trim() || null
          : existing.householdCategory
      const nextNotes =
        item.notes !== undefined
          ? item.notes?.trim() || null
          : existing.householdNotes
      const nextExcluded =
        item.excluded !== undefined ? item.excluded : existing.householdExcluded
      const nextOneOff =
        item.oneOff !== undefined
          ? item.oneOff === true
            ? true
            : null
          : existing.householdOneOff
      const nextEarmarkId =
        item.earmarkId !== undefined
          ? item.earmarkId?.trim() || null
          : existing.householdEarmarkId

      ctx.db
        .update(normalizedTransactions)
        .set({
          householdCategory: nextCategory,
          householdNotes: nextNotes,
          householdExcluded: nextExcluded,
          householdOneOff: nextOneOff,
          householdEarmarkId: nextEarmarkId,
          updatedAt: now,
        })
        .where(eq(normalizedTransactions.id, existing.id))
        .run()
    }

    return {
      updatedCount: input.updates.length,
      previousStates,
    }
  },
)

export const reclassifyHouseholdTransactions = defineMutation(
  (ctx) => {
    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(eq(normalizedTransactions.householdId, ctx.householdId))
      .all()

    const rules = ctx.db
      .select()
      .from(categoryRules)
      .where(eq(categoryRules.householdId, ctx.householdId))
      .all()

    const rulesByKey = new Map(rules.map((r) => [r.matchKey, r]))
    const now = Date.now()
    let updated = 0

    for (const row of rows) {
      const normalizedKey = normalizeMerchantKey(row.description, row.memo)
      const merchantKey = normalizedKey || null

      let autoClass: AutoClassificationResult | null = null
      if (merchantKey) {
        const rule = rulesByKey.get(merchantKey)
        if (rule) {
          autoClass = {
            category: rule.category,
            source: 'rule',
            excluded: Boolean(rule.excluded),
          }
        }
      }

      if (!autoClass) {
        autoClass = classifyTransactionHeuristic({
          provider: row.provider,
          description: row.description,
          memo: row.memo ?? undefined,
          providerCategory: row.providerCategory ?? undefined,
          chargedAmount: fromMinorUnits(row.chargedAmountMinor),
        })
      }

      const nextAutoCategory = autoClass?.category ?? null
      const nextAutoCategorySource = autoClass?.source ?? null
      const nextAutoExcluded = autoClass?.excluded ?? null

      if (
        merchantKey !== row.merchantKey ||
        nextAutoCategory !== row.autoCategory ||
        nextAutoCategorySource !== row.autoCategorySource ||
        nextAutoExcluded !== row.autoExcluded
      ) {
        ctx.db
          .update(normalizedTransactions)
          .set({
            merchantKey,
            autoCategory: nextAutoCategory,
            autoCategorySource: nextAutoCategorySource,
            autoExcluded: nextAutoExcluded,
            updatedAt: now,
          })
          .where(eq(normalizedTransactions.id, row.id))
          .run()
        updated += 1
      }
    }

    return { updated }
  },
)

export const deleteCategoryRule = defineMutation(
  (ctx, input: { ruleId: string }) => {
    const existing = ctx.db
      .select()
      .from(categoryRules)
      .where(
        and(
          eq(categoryRules.id, input.ruleId),
          eq(categoryRules.householdId, ctx.householdId),
        ),
      )
      .get()
    if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Category rule not found',
      })
    }
    ctx.db.delete(categoryRules).where(eq(categoryRules.id, input.ruleId)).run()

    const matchingRows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          eq(normalizedTransactions.merchantKey, existing.matchKey),
        ),
      )
      .all()

    const now = Date.now()
    for (const row of matchingRows) {
      if (row.householdCategory !== null || row.householdExcluded !== null) {
        if (row.autoCategorySource === 'rule') {
          const autoClass = classifyTransactionHeuristic({
            provider: row.provider,
            description: row.description,
            memo: row.memo ?? undefined,
            providerCategory: row.providerCategory ?? undefined,
            chargedAmount: fromMinorUnits(row.chargedAmountMinor),
          })
          ctx.db
            .update(normalizedTransactions)
            .set({
              autoCategory: autoClass?.category ?? null,
              autoCategorySource: autoClass?.source ?? null,
              autoExcluded: autoClass?.excluded ?? null,
              updatedAt: now,
            })
            .where(eq(normalizedTransactions.id, row.id))
            .run()
        }
        continue
      }

      const autoClass = classifyTransactionHeuristic({
        provider: row.provider,
        description: row.description,
        memo: row.memo ?? undefined,
        providerCategory: row.providerCategory ?? undefined,
        chargedAmount: fromMinorUnits(row.chargedAmountMinor),
      })
      ctx.db
        .update(normalizedTransactions)
        .set({
          autoCategory: autoClass?.category ?? null,
          autoCategorySource: autoClass?.source ?? null,
          autoExcluded: autoClass?.excluded ?? null,
          updatedAt: now,
        })
        .where(eq(normalizedTransactions.id, row.id))
        .run()
    }
    return null
  },
)
