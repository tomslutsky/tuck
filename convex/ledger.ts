import { getAuthUserId } from '@convex-dev/auth/server'
import { paginationOptsValidator } from 'convex/server'
import { ConvexError, v } from 'convex/values'
import {
  classifyTransactionHeuristic,
  normalizeMerchantKey,
} from '../packages/shared/src/categories'
import { mutation, query } from './_generated/server'
import { transactionsAggregate } from './aggregates'
import { ensureHouseholdForUser, getHouseholdIdForUser } from './households'
import {
  autoCategorySourceValidator,
  householdAnnotationValidator,
  providerValidator,
} from './rawIngestionSchema'
import type { AutoClassificationResult } from '../packages/shared/src/categories'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'

async function requireAuthenticatedUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx)
  if (!userId) {
    throw new ConvexError('Unauthorized')
  }
  return userId
}

async function requireHouseholdIdForQuery(
  ctx: QueryCtx,
): Promise<Id<'households'> | null> {
  const userId = await requireAuthenticatedUser(ctx)
  return await getHouseholdIdForUser(ctx, userId)
}

const accountSummaryValidator = v.object({
  _id: v.id('normalizedAccounts'),
  provider: providerValidator,
  accountNumber: v.string(),
  currency: v.optional(v.string()),
  balance: v.optional(v.number()),
  balanceDate: v.optional(v.string()),
  cardFrame: v.optional(v.number()),
  cardType: v.optional(
    v.union(v.literal('bankIssued'), v.literal('companyIssued')),
  ),
  savingsAccount: v.optional(v.boolean()),
  earliestCoveredDate: v.optional(v.string()),
  latestCoveredDate: v.optional(v.string()),
  lastSuccessfulSyncAt: v.number(),
})

const transactionItemValidator = v.object({
  _id: v.id('normalizedTransactions'),
  provider: providerValidator,
  accountNumber: v.string(),
  type: v.union(v.literal('normal'), v.literal('installments')),
  date: v.string(),
  processedDate: v.string(),
  originalAmount: v.number(),
  originalCurrency: v.string(),
  chargedAmount: v.number(),
  chargedCurrency: v.optional(v.string()),
  description: v.string(),
  memo: v.optional(v.string()),
  status: v.union(v.literal('completed'), v.literal('pending')),
  installments: v.optional(
    v.object({
      number: v.number(),
      total: v.number(),
    }),
  ),
  providerCategory: v.optional(v.string()),
  merchantKey: v.optional(v.string()),
  autoCategory: v.optional(v.string()),
  autoCategorySource: v.optional(autoCategorySourceValidator),
  autoExcluded: v.optional(v.boolean()),
  household: v.optional(householdAnnotationValidator),
})

const categoryRuleItemValidator = v.object({
  _id: v.id('categoryRules'),
  matchKey: v.string(),
  sampleDescription: v.string(),
  category: v.string(),
  excluded: v.optional(v.boolean()),
  createdAt: v.number(),
  updatedAt: v.number(),
})

export const listAccounts = query({
  args: {},
  returns: v.array(accountSummaryValidator),
  handler: async (ctx) => {
    const householdId = await requireHouseholdIdForQuery(ctx)
    if (!householdId) return []

    const accounts = await ctx.db
      .query('normalizedAccounts')
      .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
      .take(100)

    return accounts
      .map((account) => ({
        _id: account._id,
        provider: account.provider,
        accountNumber: account.accountNumber,
        currency: account.currency,
        balance: account.balance,
        balanceDate: account.balanceDate,
        cardFrame: account.cardFrame,
        cardType: account.cardType,
        savingsAccount: account.savingsAccount,
        earliestCoveredDate: account.earliestCoveredDate,
        latestCoveredDate: account.latestCoveredDate,
        lastSuccessfulSyncAt: account.lastSuccessfulSyncAt,
      }))
      .sort((a, b) =>
        `${a.provider}:${a.accountNumber}`.localeCompare(
          `${b.provider}:${b.accountNumber}`,
        ),
      )
  },
})

export const listTransactions = query({
  args: {
    provider: v.optional(providerValidator),
    accountNumber: v.optional(v.string()),
    status: v.optional(v.union(v.literal('completed'), v.literal('pending'))),
    category: v.optional(v.string()),
    search: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(transactionItemValidator),
  handler: async (ctx, args) => {
    const householdId = await requireHouseholdIdForQuery(ctx)
    if (!householdId) return []

    const limit = Math.max(1, Math.min(args.limit ?? 200, 500))
    const rows =
      args.provider && args.accountNumber
        ? await ctx.db
            .query('normalizedTransactions')
            .withIndex('by_householdId_provider_accountNumber_date', (q) =>
              q
                .eq('householdId', householdId)
                .eq('provider', args.provider!)
                .eq('accountNumber', args.accountNumber!),
            )
            .order('desc')
            .take(500)
        : await ctx.db
            .query('normalizedTransactions')
            .withIndex('by_householdId_date', (q) =>
              q.eq('householdId', householdId),
            )
            .order('desc')
            .take(500)

    const normalizedSearch = args.search?.trim().toLowerCase() ?? ''

    const filtered = rows.filter((row) => {
      if (args.provider && row.provider !== args.provider) return false
      if (args.accountNumber && row.accountNumber !== args.accountNumber) {
        return false
      }
      if (args.status && row.status !== args.status) return false
      if (args.category !== undefined) {
        const resolvedCategory =
          row.household?.category ?? row.autoCategory ?? row.providerCategory
        if (args.category === '__uncategorized__') {
          if (resolvedCategory) return false
        } else if (resolvedCategory !== args.category) {
          return false
        }
      }
      if (normalizedSearch) {
        const haystack = [
          row.description,
          row.memo ?? '',
          row.providerCategory ?? '',
          row.autoCategory ?? '',
          row.household?.category ?? '',
          row.household?.notes ?? '',
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(normalizedSearch)) return false
      }
      return true
    })

    return filtered.slice(0, limit).map((row) => ({
      _id: row._id,
      provider: row.provider,
      accountNumber: row.accountNumber,
      type: row.type,
      date: row.date,
      processedDate: row.processedDate,
      originalAmount: row.originalAmount,
      originalCurrency: row.originalCurrency,
      chargedAmount: row.chargedAmount,
      chargedCurrency: row.chargedCurrency,
      description: row.description,
      memo: row.memo,
      status: row.status,
      installments: row.installments,
      providerCategory: row.providerCategory,
      merchantKey: row.merchantKey,
      autoCategory: row.autoCategory,
      autoCategorySource: row.autoCategorySource,
      autoExcluded: row.autoExcluded,
      household: row.household,
    }))
  },
})

export const listTransactionsPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    provider: v.optional(providerValidator),
    accountNumber: v.optional(v.string()),
    status: v.optional(v.union(v.literal('completed'), v.literal('pending'))),
    category: v.optional(v.string()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const householdId = await requireHouseholdIdForQuery(ctx)
    if (!householdId) {
      return {
        page: [],
        isDone: true,
        continueCursor: '',
      }
    }

    const baseQuery =
      args.provider && args.accountNumber
        ? ctx.db
            .query('normalizedTransactions')
            .withIndex('by_householdId_provider_accountNumber_date', (q) =>
              q
                .eq('householdId', householdId)
                .eq('provider', args.provider!)
                .eq('accountNumber', args.accountNumber!),
            )
            .order('desc')
        : ctx.db
            .query('normalizedTransactions')
            .withIndex('by_householdId_date', (q) =>
              q.eq('householdId', householdId),
            )
            .order('desc')

    const filteredQuery = args.status
      ? baseQuery.filter((q) => q.eq(q.field('status'), args.status!))
      : baseQuery

    const paginated = await filteredQuery.paginate(args.paginationOpts)
    const normalizedSearch = args.search?.trim().toLowerCase() ?? ''

    const page = paginated.page
      .filter((row) => {
        if (args.provider && row.provider !== args.provider) return false
        if (args.accountNumber && row.accountNumber !== args.accountNumber) {
          return false
        }
        if (args.category !== undefined) {
          const resolvedCategory =
            row.household?.category ?? row.autoCategory ?? row.providerCategory
          if (args.category === '__uncategorized__') {
            if (resolvedCategory) return false
          } else if (resolvedCategory !== args.category) {
            return false
          }
        }
        if (normalizedSearch) {
          const haystack = [
            row.description,
            row.memo ?? '',
            row.providerCategory ?? '',
            row.autoCategory ?? '',
            row.household?.category ?? '',
            row.household?.notes ?? '',
          ]
            .join(' ')
            .toLowerCase()
          if (!haystack.includes(normalizedSearch)) return false
        }
        return true
      })
      .map((row) => ({
        _id: row._id,
        provider: row.provider,
        accountNumber: row.accountNumber,
        type: row.type,
        date: row.date,
        processedDate: row.processedDate,
        originalAmount: row.originalAmount,
        originalCurrency: row.originalCurrency,
        chargedAmount: row.chargedAmount,
        chargedCurrency: row.chargedCurrency,
        description: row.description,
        memo: row.memo,
        status: row.status,
        installments: row.installments,
        providerCategory: row.providerCategory,
        merchantKey: row.merchantKey,
        autoCategory: row.autoCategory,
        autoCategorySource: row.autoCategorySource,
        autoExcluded: row.autoExcluded,
        household: row.household,
      }))

    return {
      ...paginated,
      page,
    }
  },
})

export const getTransactionStats = query({
  args: {
    provider: v.optional(providerValidator),
    accountNumber: v.optional(v.string()),
    status: v.optional(v.union(v.literal('completed'), v.literal('pending'))),
  },
  returns: v.object({
    totalCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const householdId = await requireHouseholdIdForQuery(ctx)
    if (!householdId) return { totalCount: 0 }

    if (args.provider && args.accountNumber && args.status) {
      const totalCount = await transactionsAggregate.count(ctx, {
        namespace: householdId,
        bounds: {
          prefix: [args.provider, args.accountNumber, args.status],
        },
      })
      return { totalCount }
    }

    if (args.provider && args.accountNumber) {
      const totalCount = await transactionsAggregate.count(ctx, {
        namespace: householdId,
        bounds: {
          prefix: [args.provider, args.accountNumber],
        },
      })
      return { totalCount }
    }

    if (args.provider) {
      const totalCount = await transactionsAggregate.count(ctx, {
        namespace: householdId,
        bounds: {
          prefix: [args.provider],
        },
      })
      return { totalCount }
    }

    const totalCount = await transactionsAggregate.count(ctx, {
      namespace: householdId,
    })
    return { totalCount }
  },
})

export const updateTransactionHousehold = mutation({
  args: {
    transactionId: v.id('normalizedTransactions'),
    category: v.optional(v.string()),
    notes: v.optional(v.string()),
    excluded: v.optional(v.boolean()),
    applyToSimilar: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuthenticatedUser(ctx)
    const householdId = await ensureHouseholdForUser(ctx, userId)

    const existing = await ctx.db.get(
      'normalizedTransactions',
      args.transactionId,
    )
    if (!existing || existing.householdId !== householdId) {
      throw new ConvexError('Transaction not found')
    }

    const now = Date.now()
    const trimmedCategory = args.category?.trim()
    const trimmedNotes = args.notes?.trim()
    const nextHousehold = {
      ...(trimmedCategory ? { category: trimmedCategory } : {}),
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      ...(args.excluded !== undefined ? { excluded: args.excluded } : {}),
    }

    await ctx.db.patch('normalizedTransactions', args.transactionId, {
      household: Object.keys(nextHousehold).length > 0 ? nextHousehold : undefined,
      updatedAt: now,
    })

    if (args.applyToSimilar && trimmedCategory) {
      const matchKey =
        existing.merchantKey ?? normalizeMerchantKey(existing.description)

      if (matchKey) {
        const existingRule = await ctx.db
          .query('categoryRules')
          .withIndex('by_householdId_matchKey', (q) =>
            q.eq('householdId', householdId).eq('matchKey', matchKey),
          )
          .unique()

        if (existingRule) {
          await ctx.db.patch('categoryRules', existingRule._id, {
            category: trimmedCategory,
            excluded: args.excluded,
            sampleDescription: existing.description,
            updatedAt: now,
          })
        } else {
          await ctx.db.insert('categoryRules', {
            householdId,
            matchKey,
            sampleDescription: existing.description,
            category: trimmedCategory,
            excluded: args.excluded,
            createdAt: now,
            updatedAt: now,
          })
        }

        const autoExcluded = Boolean(args.excluded)
        const updatedIds = new Set<Id<'normalizedTransactions'>>()

        const indexedMatches = await ctx.db
          .query('normalizedTransactions')
          .withIndex('by_householdId_merchantKey', (q) =>
            q.eq('householdId', householdId).eq('merchantKey', matchKey),
          )
          .take(500)

        for (const row of indexedMatches) {
          updatedIds.add(row._id)
          await ctx.db.patch('normalizedTransactions', row._id, {
            merchantKey: matchKey,
            autoCategory: trimmedCategory,
            autoCategorySource: 'rule',
            autoExcluded,
            updatedAt: now,
          })
        }

        const recentRows = await ctx.db
          .query('normalizedTransactions')
          .withIndex('by_householdId_date', (q) =>
            q.eq('householdId', householdId),
          )
          .order('desc')
          .take(500)

        for (const row of recentRows) {
          if (updatedIds.has(row._id) || row.merchantKey !== undefined) {
            continue
          }
          if (normalizeMerchantKey(row.description) === matchKey) {
            updatedIds.add(row._id)
            await ctx.db.patch('normalizedTransactions', row._id, {
              merchantKey: matchKey,
              autoCategory: trimmedCategory,
              autoCategorySource: 'rule',
              autoExcluded,
              updatedAt: now,
            })
          }
        }
      }
    }

    return null
  },
})

export const reclassifyHouseholdTransactions = mutation({
  args: {},
  returns: v.object({
    updated: v.number(),
  }),
  handler: async (ctx) => {
    const userId = await requireAuthenticatedUser(ctx)
    const householdId = await ensureHouseholdForUser(ctx, userId)

    const [rows, rules] = await Promise.all([
      ctx.db
        .query('normalizedTransactions')
        .withIndex('by_householdId_date', (q) =>
          q.eq('householdId', householdId),
        )
        .order('desc')
        .take(500),
      ctx.db
        .query('categoryRules')
        .withIndex('by_householdId_matchKey', (q) =>
          q.eq('householdId', householdId),
        )
        .take(500),
    ])

    const rulesByKey = new Map<string, Doc<'categoryRules'>>()
    for (const rule of rules) {
      rulesByKey.set(rule.matchKey, rule)
    }

    const now = Date.now()
    let updated = 0

    for (const row of rows) {
      const normalizedKey = normalizeMerchantKey(row.description)
      const merchantKey = normalizedKey || undefined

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
          memo: row.memo,
          providerCategory: row.providerCategory,
          chargedAmount: row.chargedAmount,
        })
      }

      const nextAutoCategory = autoClass?.category
      const nextAutoCategorySource = autoClass?.source
      const nextAutoExcluded = autoClass?.excluded

      const changed =
        merchantKey !== row.merchantKey ||
        nextAutoCategory !== row.autoCategory ||
        nextAutoCategorySource !== row.autoCategorySource ||
        nextAutoExcluded !== row.autoExcluded

      if (changed) {
        await ctx.db.patch('normalizedTransactions', row._id, {
          merchantKey,
          autoCategory: nextAutoCategory,
          autoCategorySource: nextAutoCategorySource,
          autoExcluded: nextAutoExcluded,
          updatedAt: now,
        })
        updated += 1
      }
    }

    return { updated }
  },
})

export const listCategoryRules = query({
  args: {},
  returns: v.array(categoryRuleItemValidator),
  handler: async (ctx) => {
    const householdId = await requireHouseholdIdForQuery(ctx)
    if (!householdId) return []

    const rules = await ctx.db
      .query('categoryRules')
      .withIndex('by_householdId_matchKey', (q) =>
        q.eq('householdId', householdId),
      )
      .take(500)

    return rules
      .map((rule) => ({
        _id: rule._id,
        matchKey: rule.matchKey,
        sampleDescription: rule.sampleDescription,
        category: rule.category,
        excluded: rule.excluded,
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  },
})

export const deleteCategoryRule = mutation({
  args: {
    ruleId: v.id('categoryRules'),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireAuthenticatedUser(ctx)
    const householdId = await ensureHouseholdForUser(ctx, userId)

    const existing = await ctx.db.get('categoryRules', args.ruleId)
    if (!existing || existing.householdId !== householdId) {
      throw new ConvexError('Category rule not found')
    }

    await ctx.db.delete('categoryRules', args.ruleId)
    return null
  },
})
