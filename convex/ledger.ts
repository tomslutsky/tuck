import { getAuthUserId } from '@convex-dev/auth/server'
import { ConvexError, v } from 'convex/values'
import { mutation, query } from './_generated/server'
import {
  householdAnnotationValidator,
  providerValidator,
} from './rawIngestionSchema'
import type { MutationCtx, QueryCtx } from './_generated/server'

async function requireAuthenticatedUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx)
  if (!userId) {
    throw new ConvexError('Unauthorized')
  }
  return userId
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
  household: v.optional(householdAnnotationValidator),
})

export const listAccounts = query({
  args: {},
  returns: v.array(accountSummaryValidator),
  handler: async (ctx) => {
    await requireAuthenticatedUser(ctx)

    const accounts = await ctx.db.query('normalizedAccounts').take(100)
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
    search: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(transactionItemValidator),
  handler: async (ctx, args) => {
    await requireAuthenticatedUser(ctx)

    const limit = Math.max(1, Math.min(args.limit ?? 200, 500))
    const rows =
      args.provider && args.accountNumber
        ? await ctx.db
            .query('normalizedTransactions')
            .withIndex('by_provider_accountNumber_date', (q) =>
              q
                .eq('provider', args.provider!)
                .eq('accountNumber', args.accountNumber!),
            )
            .order('desc')
            .take(500)
        : await ctx.db
            .query('normalizedTransactions')
            .withIndex('by_date')
            .order('desc')
            .take(500)

    const normalizedSearch = args.search?.trim().toLowerCase() ?? ''

    const filtered = rows.filter((row) => {
      if (args.provider && row.provider !== args.provider) return false
      if (args.accountNumber && row.accountNumber !== args.accountNumber) {
        return false
      }
      if (args.status && row.status !== args.status) return false
      if (normalizedSearch) {
        const haystack = [
          row.description,
          row.memo ?? '',
          row.providerCategory ?? '',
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
      household: row.household,
    }))
  },
})

export const updateTransactionHousehold = mutation({
  args: {
    transactionId: v.id('normalizedTransactions'),
    category: v.optional(v.string()),
    notes: v.optional(v.string()),
    excluded: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuthenticatedUser(ctx)

    const existing = await ctx.db.get(
      'normalizedTransactions',
      args.transactionId,
    )
    if (!existing) {
      throw new ConvexError('Transaction not found')
    }

    const trimmedCategory = args.category?.trim()
    const trimmedNotes = args.notes?.trim()
    const nextHousehold = {
      ...(trimmedCategory ? { category: trimmedCategory } : {}),
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      ...(args.excluded !== undefined ? { excluded: args.excluded } : {}),
    }

    await ctx.db.patch('normalizedTransactions', args.transactionId, {
      household: Object.keys(nextHousehold).length > 0 ? nextHousehold : undefined,
      updatedAt: Date.now(),
    })

    return null
  },
})
