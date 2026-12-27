import {
  EQUITY_GRANT_TYPES,
  EQUITY_TRANCHE_STATUSES,
  RAW_INGESTION_PROVIDERS,
  rawIngestionPayloadSchema,
} from '@famfin/shared'
import { initTRPC } from '@trpc/server'
import { z } from 'zod'
import type { BackendDatabase } from './db.ts'
import type { FxRatesService } from './fxRatesService.ts'
import type { HouseholdService } from './householdService.ts'
import type { IbkrFlexService } from './ibkrFlexService.ts'
import type { InvestmentsService } from './investmentsService.ts'
import type { LedgerService } from './ledgerService.ts'
import type { LiveQueryRegistry } from './liveQuery.ts'
import type { ReconciliationService } from './reconciliationService.ts'
import type { SyncPlanService } from './syncPlanService.ts'

export interface BackendContext {
  backendDb: BackendDatabase
  liveQueries: LiveQueryRegistry
  household: HouseholdService
  ledger: LedgerService
  reconciliation: ReconciliationService
  syncPlan: SyncPlanService
  investments: InvestmentsService
  fxRates: FxRatesService
  ibkrFlex: IbkrFlexService
}

const t = initTRPC.context<BackendContext>().create()

const providerSchema = z.enum(RAW_INGESTION_PROVIDERS)
const statusSchema = z.enum(['completed', 'pending'])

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

export const appRouter = t.router({
  household: t.router({
    current: t.procedure.query(({ ctx }) =>
      ctx.household.ensureLocalHousehold(),
    ),
  }),

  ledger: t.router({
    listAccounts: t.procedure.query(({ ctx }) => ctx.ledger.listAccounts()),
    liveAccounts: t.procedure.subscription(async function* ({ ctx, signal }) {
      yield* ctx.liveQueries.observe(
        'ledger.listAccounts',
        null,
        () => ctx.ledger.listAccounts(),
        signal,
      )
    }),

    listTransactions: t.procedure
      .input(listTransactionsInput.optional())
      .query(({ ctx, input }) => ctx.ledger.listTransactions(input ?? {})),
    liveTransactions: t.procedure
      .input(listTransactionsInput.optional())
      .subscription(async function* ({ ctx, input, signal }) {
        const normalized = input ?? {}
        yield* ctx.liveQueries.observe(
          'ledger.listTransactions',
          normalized,
          () => ctx.ledger.listTransactions(normalized),
          signal,
        )
      }),

    listTransactionsPage: t.procedure
      .input(listTransactionsPageInput.optional())
      .query(({ ctx, input }) => ctx.ledger.listTransactionsPage(input ?? {})),

    getTransactionStats: t.procedure
      .input(transactionStatsInput.optional())
      .query(({ ctx, input }) => ctx.ledger.getTransactionStats(input ?? {})),
    liveTransactionStats: t.procedure
      .input(transactionStatsInput.optional())
      .subscription(async function* ({ ctx, input, signal }) {
        const normalized = input ?? {}
        yield* ctx.liveQueries.observe(
          'ledger.getTransactionStats',
          normalized,
          () => ctx.ledger.getTransactionStats(normalized),
          signal,
        )
      }),

    updateTransactionHousehold: t.procedure
      .input(
        z.object({
          transactionId: z.string().min(1),
          category: z.string().optional(),
          notes: z.string().optional(),
          excluded: z.boolean().optional(),
          applyToSimilar: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.ledger.updateTransactionHousehold(input),
      ),

    reclassifyHouseholdTransactions: t.procedure.mutation(({ ctx }) =>
      ctx.ledger.reclassifyHouseholdTransactions(),
    ),

    listCategoryRules: t.procedure.query(({ ctx }) =>
      ctx.ledger.listCategoryRules(),
    ),
    liveCategoryRules: t.procedure.subscription(async function* ({
      ctx,
      signal,
    }) {
      yield* ctx.liveQueries.observe(
        'ledger.listCategoryRules',
        null,
        () => ctx.ledger.listCategoryRules(),
        signal,
      )
    }),

    deleteCategoryRule: t.procedure
      .input(z.object({ ruleId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        ctx.ledger.deleteCategoryRule(input.ruleId),
      ),

    /**
     * Global database revision stream — allows paginated/infinite queries
     * (like LedgerView) to refetch automatically whenever any write commits.
     */
    onRevision: t.procedure.subscription(async function* ({ ctx, signal }) {
      yield* ctx.liveQueries.observe(
        'db.revision',
        null,
        () => ({ revision: ctx.backendDb.getRevision() }),
        signal,
      )
    }),
  }),

  investments: t.router({
    getPortfolioOverview: t.procedure.query(({ ctx }) =>
      ctx.investments.getPortfolioOverview(),
    ),
    livePortfolioOverview: t.procedure.subscription(async function* ({
      ctx,
      signal,
    }) {
      yield* ctx.liveQueries.observe(
        'investments.getPortfolioOverview',
        null,
        () => ctx.investments.getPortfolioOverview(),
        signal,
      )
    }),

    getIbkrConnection: t.procedure.query(({ ctx }) =>
      ctx.investments.getIbkrConnection(),
    ),
    liveIbkrConnection: t.procedure.subscription(async function* ({
      ctx,
      signal,
    }) {
      yield* ctx.liveQueries.observe(
        'investments.getIbkrConnection',
        null,
        () => ctx.investments.getIbkrConnection(),
        signal,
      )
    }),

    saveIbkrConnection: t.procedure
      .input(
        z.object({
          label: z.string().min(1),
          flexQueryId: z.string().min(1),
          flexToken: z.string(),
          enabled: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.investments.saveIbkrConnection(input)),

    triggerIbkrSync: t.procedure.mutation(({ ctx }) =>
      ctx.ibkrFlex.syncIbkrConnection({ force: true }),
    ),

    uploadInvestmentExport: t.procedure
      .input(
        z.object({
          provider: z.enum(['ibkr', 'schwab']),
          format: z.enum(['xml', 'json', 'csv']).optional(),
          content: z.string().min(1),
          batchId: z.string().optional(),
          mode: z.enum(['live', 'fixture']).optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.investments.uploadInvestmentExport(input),
      ),

    upsertEquityGrant: t.procedure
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
      .mutation(({ ctx, input }) => ctx.investments.upsertEquityGrant(input)),
  }),

  fx: t.router({
    syncBoiRates: t.procedure.mutation(({ ctx }) => ctx.fxRates.syncBoiRates()),
  }),

  sync: t.router({
    computePlan: t.procedure
      .input(z.object({ provider: providerSchema.optional() }).optional())
      .query(({ ctx, input }) =>
        ctx.syncPlan.computeSyncPlan(
          input?.provider ? [input.provider] : RAW_INGESTION_PROVIDERS,
        ),
      ),

    ingestBankBatch: t.procedure
      .input(rawIngestionPayloadSchema)
      .mutation(({ ctx, input }) =>
        ctx.reconciliation.ingestRawBankPayload(input, {
          transport: 'local-collector',
        }),
      ),
  }),
})

export type AppRouter = typeof appRouter
