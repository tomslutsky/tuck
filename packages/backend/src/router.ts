import {
  EQUITY_GRANT_TYPES,
  EQUITY_TRANCHE_STATUSES,
  RAW_INGESTION_PROVIDERS,
  rawIngestionPayloadSchema,
} from '@famfin/shared'
import { z } from 'zod'
import {
  action,
  mutation,
  query,
  revisionSubscription,
  router,
} from './server.ts'
import type { BackendContext } from './server.ts'

export type { BackendContext }

const providerSchema = z.enum(RAW_INGESTION_PROVIDERS)
const statusSchema = z.enum(['completed', 'pending'])
const MAX_UPLOAD_PAYLOAD_BYTES = 16 * 1024 * 1024

const monthlySpendingSummaryInput = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
})

const listTransactionsInput = z.object({
  provider: providerSchema.optional(),
  accountNumber: z.string().optional(),
  status: statusSchema.optional(),
  category: z.string().optional(),
  search: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
})

const listTransactionsPageInput = z.object({
  cursor: z
    .object({
      date: z.string(),
      id: z.string(),
    })
    .nullable()
    .optional(),
  limit: z.number().int().min(1).max(200).optional(),
  provider: providerSchema.optional(),
  accountNumber: z.string().optional(),
  status: statusSchema.optional(),
  category: z.string().optional(),
  search: z.string().optional(),
})

const transactionStatsInput = z.object({
  provider: providerSchema.optional(),
  accountNumber: z.string().optional(),
  status: statusSchema.optional(),
})

const equityTrancheInput = z.object({
  grantId: z.string().min(1),
  vestDate: z.string().min(1),
  shares: z.number(),
  status: z.enum(EQUITY_TRANCHE_STATUSES),
  fmvAtVest: z.number().optional(),
  currency: z.string().optional(),
  taxWithheldShares: z.number().optional(),
  taxWithheldAmount: z.number().optional(),
  netSharesDelivered: z.number().optional(),
  section102ReleaseDate: z.string().optional(),
})

export const appRouter = router({
  household: router({
    current: query.handler(({ ctx }) => ctx.household.ensureLocalHousehold()),
  }),

  ledger: router({
    listAccounts: query.handler(({ ctx }) => ctx.ledger.listAccounts()),

    listTransactions: query
      .input(listTransactionsInput.optional())
      .handler(({ ctx, input }) => ctx.ledger.listTransactions(input ?? {})),

    listTransactionsPage: query
      .input(listTransactionsPageInput.optional())
      .handler(({ ctx, input }) =>
        ctx.ledger.listTransactionsPage(input ?? {}),
      ),

    getTransactionStats: query
      .input(transactionStatsInput.optional())
      .handler(({ ctx, input }) =>
        ctx.ledger.getTransactionStats(input ?? {}),
      ),

    getMonthlySpendingSummary: query
      .input(monthlySpendingSummaryInput.optional())
      .handler(({ ctx, input }) =>
        ctx.ledger.getMonthlySpendingSummary(input ?? {}),
      ),

    updateTransactionHousehold: mutation
      .input(
        z.object({
          transactionId: z.string().min(1),
          category: z.string().optional(),
          notes: z.string().optional(),
          excluded: z.boolean().optional(),
          applyToSimilar: z.boolean().optional(),
        }),
      )
      .handler(({ ctx, input }) =>
        ctx.ledger.updateTransactionHousehold(input),
      ),

    reclassifyHouseholdTransactions: mutation.handler(({ ctx }) =>
      ctx.ledger.reclassifyHouseholdTransactions(),
    ),

    listCategoryRules: query.handler(({ ctx }) =>
      ctx.ledger.listCategoryRules(),
    ),

    deleteCategoryRule: mutation
      .input(z.object({ ruleId: z.string().min(1) }))
      .handler(({ ctx, input }) => ctx.ledger.deleteCategoryRule(input.ruleId)),
  }),

  investments: router({
    getPortfolioOverview: query.handler(({ ctx }) =>
      ctx.investments.getPortfolioOverview(),
    ),

    getIbkrConnection: query.handler(({ ctx }) =>
      ctx.investments.getIbkrConnection(),
    ),

    testIbkrConnection: action
      .input(
        z.object({
          flexQueryId: z.string().trim().min(1).max(64),
          flexToken: z.string().trim().max(256),
        }),
      )
      .handler(({ ctx, input }) => ctx.ibkrFlex.testIbkrConnection(input)),

    saveIbkrConnection: action
      .input(
        z.object({
          label: z.string().min(1),
          flexQueryId: z.string().min(1),
          flexToken: z.string(),
          enabled: z.boolean().optional(),
        }),
      )
      .handler(({ ctx, input }) => ctx.investments.saveIbkrConnection(input)),

    triggerIbkrSync: action.handler(({ ctx }) =>
      ctx.ibkrFlex.syncIbkrConnection({ force: true }),
    ),

    uploadInvestmentExport: mutation
      .input(
        z.object({
          provider: z.enum(['ibkr', 'schwab']),
          format: z.enum(['xml', 'json', 'csv', 'xlsx']).optional(),
          content: z.string().min(1).max(MAX_UPLOAD_PAYLOAD_BYTES),
          batchId: z.string().optional(),
          mode: z.enum(['live', 'fixture']).optional(),
        }),
      )
      .handler(({ ctx, input }) =>
        ctx.investments.uploadInvestmentExport(input),
      ),

    upsertEquityGrant: mutation
      .input(
        z.object({
          provider: z.enum(['schwab', 'trustee']).optional(),
          grantId: z.string().min(1),
          employerSymbol: z.string().min(1),
          grantType: z.enum(EQUITY_GRANT_TYPES),
          grantDate: z.string().optional(),
          totalShares: z.number(),
          vestedShares: z.number(),
          unvestedShares: z.number(),
          soldShares: z.number(),
          section102LockupDate: z.string().optional(),
          trusteeName: z.string().optional(),
          notes: z.string().optional(),
          tranches: z.array(equityTrancheInput).optional(),
        }),
      )
      .handler(({ ctx, input }) => ctx.investments.upsertEquityGrant(input)),
  }),

  fx: router({
    syncBoiRates: action.handler(({ ctx }) => ctx.fxRates.syncBoiRates()),
    syncSymbolPrices: action
      .input(z.object({ symbols: z.array(z.string()).optional() }).optional())
      .handler(({ ctx, input }) =>
        ctx.fxRates.syncSymbolPrices(input?.symbols),
      ),
  }),

  pension: router({
    getOverview: query.handler(({ ctx }) => ctx.pension.getOverview()),

    uploadMasleka: mutation
      .input(
        z.object({
          files: z
            .array(
              z.object({
                name: z.string().max(256).optional(),
                content: z.string().min(1).max(MAX_UPLOAD_PAYLOAD_BYTES),
              }),
            )
            .min(1)
            .max(50),
        }),
      )
      .handler(({ ctx, input }) => ctx.pension.uploadMaslekaXmls(input)),
  }),

  sync: router({
    computePlan: query
      .input(z.object({ provider: providerSchema.optional() }).optional())
      .handler(({ ctx, input }) =>
        ctx.syncPlan.computeSyncPlan(
          input?.provider ? [input.provider] : RAW_INGESTION_PROVIDERS,
        ),
      ),

    ingestBankBatch: mutation
      .input(rawIngestionPayloadSchema)
      .handler(({ ctx, input }) =>
        ctx.reconciliation.ingestRawBankPayload(input, {
          transport: 'local-collector',
        }),
      ),

    /**
     * Single lightweight database revision stream powered directly by
     * `backendDb.onCommit(...)`. Pushes the integer revision number whenever
     * a write transaction commits.
     */
    onRevision: revisionSubscription,
  }),
})

export type AppRouter = typeof appRouter
