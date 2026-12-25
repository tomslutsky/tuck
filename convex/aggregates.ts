import { TableAggregate } from '@convex-dev/aggregate'
import { v } from 'convex/values'
import { components } from './_generated/api'
import { internalMutation } from './_generated/server'
import type { DataModel } from './_generated/dataModel'

export const transactionsAggregate = new TableAggregate<{
  Namespace: string
  Key: [string, string, string, string]
  DataModel: DataModel
  TableName: 'normalizedTransactions'
}>(components.transactionsByHousehold, {
  namespace: (doc) => doc.householdId ?? 'unassigned',
  sortKey: (doc) => [doc.provider, doc.accountNumber, doc.status, doc.date],
  sumValue: (doc) => doc.chargedAmount,
})

export const backfillTransactionsAggregate = internalMutation({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
  },
  returns: v.object({
    processed: v.number(),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query('normalizedTransactions')
      .paginate({
        cursor: args.cursor ?? null,
        numItems: Math.max(1, Math.min(args.batchSize ?? 200, 500)),
      })

    for (const doc of page.page) {
      await transactionsAggregate.insertIfDoesNotExist(ctx, doc)
    }

    return {
      processed: page.page.length,
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    }
  },
})
