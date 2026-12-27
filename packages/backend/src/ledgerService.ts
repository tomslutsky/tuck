import { randomUUID } from 'node:crypto'
import {
  CANONICAL_CATEGORIES,
  classifyTransactionHeuristic,
  normalizeMerchantKey,
} from '@famfin/shared'
import { and, desc, eq, gte, lt, or, sql } from 'drizzle-orm'
import { fromMinorUnits, fromOptionalMinorUnits } from './money.ts'
import {
  categoryRules,
  normalizedAccounts,
  normalizedTransactions,
} from './schema.ts'
import type {
  AutoClassificationResult,
  RawIngestionProvider,
} from '@famfin/shared'
import type { SQL } from 'drizzle-orm'
import type { BackendDatabase } from './db.ts'
import type { HouseholdService } from './householdService.ts'

export interface AccountSummaryDto {
  id: string
  provider: RawIngestionProvider
  accountNumber: string
  currency?: string
  balance?: number
  balanceDate?: string
  cardFrame?: number
  cardType?: 'bankIssued' | 'companyIssued'
  savingsAccount?: boolean
  earliestCoveredDate?: string
  latestCoveredDate?: string
  lastSuccessfulSyncAt: number
}

export interface HouseholdAnnotationDto {
  category?: string
  notes?: string
  excluded?: boolean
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

const NON_SPENDING_CATEGORIES = new Set<string>(
  CANONICAL_CATEGORIES.filter((c) => c.isTransfer || c.id === 'income').map(
    (c) => c.label,
  ),
)

function mapTransactionRow(
  row: typeof normalizedTransactions.$inferSelect,
): TransactionItemDto {
  const hasHousehold =
    row.householdCategory !== null ||
    row.householdNotes !== null ||
    row.householdExcluded !== null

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
        }
      : undefined,
  }
}

function matchesClientFilters(
  row: typeof normalizedTransactions.$inferSelect,
  filters: { category?: string; search?: string },
): boolean {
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

export function createLedgerService(
  backendDb: BackendDatabase,
  householdService: HouseholdService,
) {
  function listAccounts(): Array<AccountSummaryDto> {
    const householdId = householdService.getHouseholdId()
    const rows = backendDb.db
      .select()
      .from(normalizedAccounts)
      .where(eq(normalizedAccounts.householdId, householdId))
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
  }

  function listTransactions(input: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
    category?: string
    search?: string
    limit?: number
  }): Array<TransactionItemDto> {
    const householdId = householdService.getHouseholdId()
    const limit = Math.max(1, Math.min(input.limit ?? 200, 500))

    const conditions: Array<SQL> = [
      eq(normalizedTransactions.householdId, householdId),
    ]
    if (input.provider) {
      conditions.push(eq(normalizedTransactions.provider, input.provider))
    }
    if (input.accountNumber) {
      conditions.push(
        eq(normalizedTransactions.accountNumber, input.accountNumber),
      )
    }
    if (input.status) {
      conditions.push(eq(normalizedTransactions.status, input.status))
    }

    const fetchLimit =
      input.category !== undefined || input.search?.trim()
        ? Math.max(limit * 4, 500)
        : limit

    const rows = backendDb.db
      .select()
      .from(normalizedTransactions)
      .where(and(...conditions))
      .orderBy(desc(normalizedTransactions.date), desc(normalizedTransactions.id))
      .limit(fetchLimit)
      .all()

    return rows
      .filter((row) =>
        matchesClientFilters(row, {
          category: input.category,
          search: input.search,
        }),
      )
      .slice(0, limit)
      .map(mapTransactionRow)
  }

  function listTransactionsPage(input: {
    cursor?: TransactionPageCursor | null
    limit?: number
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
    category?: string
    search?: string
  }): TransactionPageResult {
    const householdId = householdService.getHouseholdId()
    const pageSize = Math.max(1, Math.min(input.limit ?? 50, 200))

    const conditions: Array<SQL> = [
      eq(normalizedTransactions.householdId, householdId),
    ]
    if (input.provider) {
      conditions.push(eq(normalizedTransactions.provider, input.provider))
    }
    if (input.accountNumber) {
      conditions.push(
        eq(normalizedTransactions.accountNumber, input.accountNumber),
      )
    }
    if (input.status) {
      conditions.push(eq(normalizedTransactions.status, input.status))
    }
    if (input.cursor) {
      const cursorCond = or(
        lt(normalizedTransactions.date, input.cursor.date),
        and(
          eq(normalizedTransactions.date, input.cursor.date),
          lt(normalizedTransactions.id, input.cursor.id),
        ),
      )
      if (cursorCond) conditions.push(cursorCond)
    }

    const hasPostFilter = Boolean(
      input.category !== undefined || input.search?.trim(),
    )

    if (!hasPostFilter) {
      const rows = backendDb.db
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
    let scanCursor = input.cursor ?? null
    let exhausted = false

    while (matched.length <= pageSize && !exhausted) {
      const scanConditions = [...conditions]
      if (scanCursor && scanCursor !== input.cursor) {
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
      const batch = backendDb.db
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
        if (
          matchesClientFilters(row, {
            category: input.category,
            search: input.search,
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
  }

  function getTransactionStats(input: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
  }): { totalCount: number } {
    const householdId = householdService.getHouseholdId()
    const conditions: Array<SQL> = [
      eq(normalizedTransactions.householdId, householdId),
    ]
    if (input.provider) {
      conditions.push(eq(normalizedTransactions.provider, input.provider))
    }
    if (input.accountNumber) {
      conditions.push(
        eq(normalizedTransactions.accountNumber, input.accountNumber),
      )
    }
    if (input.status) {
      conditions.push(eq(normalizedTransactions.status, input.status))
    }

    const row = backendDb.db
      .select({ totalCount: sql<number>`count(*)` })
      .from(normalizedTransactions)
      .where(and(...conditions))
      .get()

    return { totalCount: row?.totalCount ?? 0 }
  }

  function getMonthlySpendingSummary(input?: {
    month?: string
  }): MonthlySpendingSummaryDto {
    const householdId = householdService.getHouseholdId()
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
    const rows = backendDb.db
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
          eq(normalizedTransactions.householdId, householdId),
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
  }

  function updateTransactionHousehold(input: {
    transactionId: string
    category?: string
    notes?: string
    excluded?: boolean
    applyToSimilar?: boolean
  }): null {
    const householdId = householdService.getHouseholdId()

    backendDb.writeTransaction((db) => {
      const existing = db
        .select()
        .from(normalizedTransactions)
        .where(
          and(
            eq(normalizedTransactions.id, input.transactionId),
            eq(normalizedTransactions.householdId, householdId),
          ),
        )
        .get()

      if (!existing) {
        throw new Error('Transaction not found')
      }

      const now = Date.now()
      const trimmedCategory = input.category?.trim() || null
      const trimmedNotes = input.notes?.trim() || null
      const nextExcluded =
        input.excluded !== undefined ? input.excluded : null

      db.update(normalizedTransactions)
        .set({
          householdCategory: trimmedCategory,
          householdNotes: trimmedNotes,
          householdExcluded: nextExcluded,
          updatedAt: now,
        })
        .where(eq(normalizedTransactions.id, existing.id))
        .run()

      if (input.applyToSimilar && trimmedCategory) {
        const matchKey =
          existing.merchantKey ?? normalizeMerchantKey(existing.description)

        if (matchKey) {
          const existingRule = db
            .select()
            .from(categoryRules)
            .where(
              and(
                eq(categoryRules.householdId, householdId),
                eq(categoryRules.matchKey, matchKey),
              ),
            )
            .get()

          if (existingRule) {
            db.update(categoryRules)
              .set({
                category: trimmedCategory,
                excluded: input.excluded ?? null,
                sampleDescription: existing.description,
                updatedAt: now,
              })
              .where(eq(categoryRules.id, existingRule.id))
              .run()
          } else {
            db.insert(categoryRules)
              .values({
                id: randomUUID(),
                householdId,
                matchKey,
                sampleDescription: existing.description,
                category: trimmedCategory,
                excluded: input.excluded ?? null,
                createdAt: now,
                updatedAt: now,
              })
              .run()
          }

          const autoExcluded = Boolean(input.excluded)

          // Update indexed matches by merchantKey
          db.update(normalizedTransactions)
            .set({
              merchantKey: matchKey,
              autoCategory: trimmedCategory,
              autoCategorySource: 'rule',
              autoExcluded,
              updatedAt: now,
            })
            .where(
              and(
                eq(normalizedTransactions.householdId, householdId),
                eq(normalizedTransactions.merchantKey, matchKey),
              ),
            )
            .run()

          // Also backfill any rows that had null merchantKey
          const unkeyedRows = db
            .select()
            .from(normalizedTransactions)
            .where(
              and(
                eq(normalizedTransactions.householdId, householdId),
                sql`${normalizedTransactions.merchantKey} IS NULL`,
              ),
            )
            .all()

          for (const row of unkeyedRows) {
            if (normalizeMerchantKey(row.description) === matchKey) {
              db.update(normalizedTransactions)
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
    })

    return null
  }

  function reclassifyHouseholdTransactions(): { updated: number } {
    const householdId = householdService.getHouseholdId()

    return backendDb.writeTransaction((db) => {
      const rows = db
        .select()
        .from(normalizedTransactions)
        .where(eq(normalizedTransactions.householdId, householdId))
        .all()

      const rules = db
        .select()
        .from(categoryRules)
        .where(eq(categoryRules.householdId, householdId))
        .all()

      const rulesByKey = new Map(rules.map((r) => [r.matchKey, r]))
      const now = Date.now()
      let updated = 0

      for (const row of rows) {
        const normalizedKey = normalizeMerchantKey(row.description)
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
          db.update(normalizedTransactions)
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
    })
  }

  function listCategoryRules(): Array<CategoryRuleDto> {
    const householdId = householdService.getHouseholdId()
    const rows = backendDb.db
      .select()
      .from(categoryRules)
      .where(eq(categoryRules.householdId, householdId))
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
  }

  function deleteCategoryRule(ruleId: string): null {
    const householdId = householdService.getHouseholdId()
    backendDb.writeTransaction((db) => {
      const existing = db
        .select()
        .from(categoryRules)
        .where(
          and(
            eq(categoryRules.id, ruleId),
            eq(categoryRules.householdId, householdId),
          ),
        )
        .get()
      if (!existing) {
        throw new Error('Category rule not found')
      }
      db.delete(categoryRules).where(eq(categoryRules.id, ruleId)).run()

      const matchingRows = db
        .select()
        .from(normalizedTransactions)
        .where(
          and(
            eq(normalizedTransactions.householdId, householdId),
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
            db.update(normalizedTransactions)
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
        db.update(normalizedTransactions)
          .set({
            autoCategory: autoClass?.category ?? null,
            autoCategorySource: autoClass?.source ?? null,
            autoExcluded: autoClass?.excluded ?? null,
            updatedAt: now,
          })
          .where(eq(normalizedTransactions.id, row.id))
          .run()
      }
    })
    return null
  }

  return {
    listAccounts,
    listTransactions,
    listTransactionsPage,
    getTransactionStats,
    getMonthlySpendingSummary,
    updateTransactionHousehold,
    reclassifyHouseholdTransactions,
    listCategoryRules,
    deleteCategoryRule,
  }
}

export type LedgerService = ReturnType<typeof createLedgerService>
