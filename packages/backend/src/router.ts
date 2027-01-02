import {
  EQUITY_GRANT_TYPES,
  EQUITY_TRANCHE_STATUSES,
  RAW_INGESTION_PROVIDERS,
  assistantProposalSchema,
  tuckBatchSchema,
  getTuckBatchJsonSchema,
  israeliCreditPointsProfileSchema,
  proposalResolutionSchema,
  rawIngestionPayloadSchema,
  rawIngestionProviderSchema,
} from '@tuck/shared'
import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import {
  appendAssistantTurn,
  assistantTurnPartSchema,
  deleteAssistantThread,
  finalizeAssistantMessage,
  getAssistantThread,
  listAssistantThreads,
  renameAssistantThread,
  updateProposalResolution,
} from './assistant.ts'
import { canonicalSerialize, sha256HexSync } from './blobStore.ts'
import { getCardSettlementDiscrepancies } from './cardReconciliation.ts'
import {
  deleteCashflowEarmark,
  getMonthlyCashFlow,
  listCashflowEarmarks,
  setCategoryTarget,
  setEarmarkMonthOverride,
  updateCashflowSettings,
  upsertCashflowEarmark,
} from './cashflow.ts'
import {
  bootstrapLegacyKeychainConnections,
  createConnection,
  deleteConnection,
  getConnection,
  listConnections,
  listSecretAccounts,
  toConnectionDto,
  updateConnection,
} from './connections.ts'
import {
  fetchBoiRates,
  fetchYahooSymbolPrices,
  listTrackedSymbols,
  storeGlobalBoiRates,
  storeSymbolPrices,
} from './fx.ts'
import { getSetupHealthCheck } from './healthCheck.ts'
import { getLocalHousehold } from './household.ts'
import { fetchIbkrFlexXml, readSecret, saveSecret } from './ibkr.ts'
import {
  dismissInsight,
  listInsights,
  restoreAllInsights,
  restoreInsight,
} from './insights.ts'
import {
  IBKR_FLEX_TOKEN_SECRET_KEY,
  getIbkrConnection,
  getIbkrConnectionRecord,
  getPortfolioOverview,
  listIbkrConnections,
  persistBrokerageBatch,
  persistEquityBatch,
  saveIbkrConnectionRow,
  updateIbkrSyncState,
  uploadInvestmentExport,
  upsertEquityGrant,
} from './investments.ts'
import {
  batchUpdateTransactions,
  deleteCategoryRule,
  getMonthlySpendingSummary,
  getTransactionStats,
  listAccounts,
  listCategoryRules,
  listTransactions,
  listTransactionsPage,
  reclassifyHouseholdTransactions,
  updateTransactionHousehold,
} from './ledger.ts'
import {
  deleteManualAsset,
  listManualAssets,
  upsertManualAsset,
  upsertManualAssetInputSchema,
} from './manualAssets.ts'
import {
  getPensionOverview,
  persistPensionPayload,
  uploadMaslekaXmls,
} from './pension.ts'
import { parsePayslipPdf } from './payslipParser.ts'
import {
  compareScenarios,
  deleteScenario,
  listScenarios,
  scenarioParamsSchema,
  upsertScenario,
} from './projections.ts'
import { applyProposal, undoProposal } from './proposals.ts'
import { ingestRawBankPayload } from './reconciliation.ts'
import {
  listRecurringCharges,
  restoreDismissedRecurring,
  setRecurringOverride,
} from './recurring.ts'
import { parseXlsxTable } from './schwabXlsx.ts'
import { endpoint, revisionSubscription, router } from './server.ts'
import {
  deleteIngestionBatch,
  listDataSources,
  removeDataSource,
} from './sources.ts'
import { computeSyncPlan } from './syncPlan.ts'
import {
  deleteTaxEarner,
  listTaxEarners,
  upsertTaxEarner,
} from './taxEarners.ts'
import {
  acknowledgeVisitDiff,
  getVisitDiff,
} from './visitDiff.ts'
import {
  getNetWealthBreakdown,
  getPlanningProfile,
  simulateTax,
  updatePlanningProfile,
} from './wealthTax.ts'
import type { TuckBatchKind } from '@tuck/shared'
import type { BackendContext, EndpointContext } from './server.ts'

export type { BackendContext, EndpointContext }

export interface IngestBatchReceipt {
  kind: TuckBatchKind
  provider: string
  status: 'ingested' | 'duplicate' | 'conflict'
  inserted: number
  updated: number
  unchanged: number
}

const providerSchema = rawIngestionProviderSchema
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
  categoryMatch: z.enum(['exact', 'contains']).optional(),
  search: z.string().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  excluded: z.boolean().optional(),
  oneOff: z.boolean().optional(),
  minAmount: z.number().nonnegative().optional(),
  maxAmount: z.number().nonnegative().optional(),
  limit: z.number().int().min(1).max(500).optional(),
})

const listTransactionsPageInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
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
    current: endpoint.query(({ ctx }) => ctx.runQuery(getLocalHousehold)),
  }),

  ledger: router({
    listAccounts: endpoint.query(({ ctx }) => ctx.runQuery(listAccounts)),

    listTransactions: endpoint
      .input(listTransactionsInput.optional())
      .query(({ ctx, input }) => ctx.runQuery(listTransactions, input ?? {})),

    listTransactionsPage: endpoint
      .input(listTransactionsPageInput.optional())
      .query(({ ctx, input }) =>
        ctx.runQuery(listTransactionsPage, input ?? {}),
      ),

    getTransactionStats: endpoint
      .input(transactionStatsInput.optional())
      .query(({ ctx, input }) =>
        ctx.runQuery(getTransactionStats, input ?? {}),
      ),

    getMonthlySpendingSummary: endpoint
      .input(monthlySpendingSummaryInput.optional())
      .query(({ ctx, input }) =>
        ctx.runQuery(getMonthlySpendingSummary, input ?? {}),
      ),

    listRecurring: endpoint
      .input(
        z
          .object({
            asOfDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
            includeDismissed: z.boolean().optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) =>
        ctx.runQuery(listRecurringCharges, input ?? {}),
      ),

    setRecurringOverride: endpoint
      .input(
        z.object({
          merchantKey: z.string().min(1).max(200),
          kindOverride: z.enum(['subscription', 'fixed_bill']).nullable().optional(),
          dismissed: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(setRecurringOverride, input),
      ),

    restoreDismissedRecurring: endpoint.mutation(({ ctx }) =>
      ctx.runMutation(restoreDismissedRecurring),
    ),

    updateTransactionHousehold: endpoint
      .input(
        z.object({
          transactionId: z.string().min(1),
          category: z.string().optional(),
          notes: z.string().optional(),
          excluded: z.boolean().optional(),
          oneOff: z.boolean().optional(),
          earmarkId: z.string().nullable().optional(),
          applyToSimilar: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(updateTransactionHousehold, input),
      ),

    batchUpdateTransactions: endpoint
      .input(
        z.object({
          updates: z
            .array(
              z.object({
                transactionId: z.string().min(1),
                category: z.string().nullable().optional(),
                notes: z.string().nullable().optional(),
                excluded: z.boolean().nullable().optional(),
                oneOff: z.boolean().nullable().optional(),
                earmarkId: z.string().nullable().optional(),
              }),
            )
            .min(1)
            .max(500),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(batchUpdateTransactions, input),
      ),

    reclassifyHouseholdTransactions: endpoint.mutation(({ ctx }) =>
      ctx.runMutation(reclassifyHouseholdTransactions),
    ),

    listCategoryRules: endpoint.query(({ ctx }) =>
      ctx.runQuery(listCategoryRules),
    ),

    deleteCategoryRule: endpoint
      .input(z.object({ ruleId: z.string().min(1) }))
      .mutation(({ ctx, input }) => ctx.runMutation(deleteCategoryRule, input)),

    listManualAssets: endpoint
      .input(
        z
          .object({
            asOfDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(listManualAssets, input ?? {})),

    upsertManualAsset: endpoint
      .input(upsertManualAssetInputSchema)
      .mutation(({ ctx, input }) => ctx.runMutation(upsertManualAsset, input)),

    deleteManualAsset: endpoint
      .input(z.object({ id: z.string().min(1) }))
      .mutation(({ ctx, input }) => ctx.runMutation(deleteManualAsset, input)),
  }),

  cashflow: router({
    getMonthlyCashFlow: endpoint
      .input(
        z
          .object({
            month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) =>
        ctx.runQuery(getMonthlyCashFlow, input ?? {}),
      ),

    getCardDiscrepancies: endpoint
      .input(
        z
          .object({
            month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) =>
        ctx.runQuery(getCardSettlementDiscrepancies, input ?? {}),
      ),

    listEarmarks: endpoint.query(({ ctx }) =>
      ctx.runQuery(listCashflowEarmarks),
    ),

    updateSettings: endpoint
      .input(
        z.object({
          emergencyFloor: z.number().min(0).optional(),
          expectedSalaryDay: z.number().int().min(1).max(31).optional(),
          expectedMonthlyIncome: z.number().min(0).nullable().optional(),
          variableBudget: z.number().min(0).nullable().optional(),
          plannedSavings: z.number().min(0).nullable().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(updateCashflowSettings, input),
      ),

    setCategoryTarget: endpoint
      .input(
        z.object({
          category: z.string().min(1).max(80),
          targetAmount: z.number().min(0).nullable(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(setCategoryTarget, input)),

    upsertEarmark: endpoint
      .input(
        z.object({
          id: z.string().min(1).optional(),
          name: z.string().trim().min(1).max(80),
          targetAmount: z.number().min(0).nullable().optional(),
          targetDate: z.string().max(32).nullable().optional(),
          monthlyContribution: z.number().min(0),
          initialBalance: z.number().min(0).optional(),
          startMonth: z.string().regex(/^\d{4}-\d{2}$/),
          status: z.enum(['active', 'paused', 'completed']).optional(),
          notes: z.string().max(500).nullable().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(upsertCashflowEarmark, input),
      ),

    setEarmarkMonthOverride: endpoint
      .input(
        z.object({
          earmarkId: z.string().min(1),
          monthKey: z.string().regex(/^\d{4}-\d{2}$/),
          amount: z.number().min(0).nullable(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(setEarmarkMonthOverride, input),
      ),

    deleteEarmark: endpoint
      .input(z.object({ earmarkId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        ctx.runMutation(deleteCashflowEarmark, input),
      ),
  }),

  investments: router({
    getPortfolioOverview: endpoint.query(({ ctx }) =>
      ctx.runQuery(getPortfolioOverview),
    ),

    getIbkrConnection: endpoint.query(({ ctx }) =>
      ctx.runQuery(getIbkrConnection),
    ),

    listIbkrConnections: endpoint.query(({ ctx }) =>
      ctx.runQuery(listIbkrConnections),
    ),

    testIbkrConnection: endpoint
      .input(
        z.object({
          connectionId: z.string().min(1).optional(),
          flexQueryId: z.string().trim().min(1).max(64),
          flexToken: z.string().trim().max(256),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const existing = input.connectionId
          ? ctx.runQuery(getIbkrConnectionRecord, {
              connectionId: input.connectionId,
            })
          : ctx.runQuery(getIbkrConnectionRecord)
        const token =
          input.flexToken.trim() ||
          (await ctx.runAction(readSecret, {
            key: existing?.secretKey ?? IBKR_FLEX_TOKEN_SECRET_KEY,
          }))
        if (!token) return { status: 'missing' as const }
        const { status } = await ctx.runAction(fetchIbkrFlexXml, {
          flexQueryId: input.flexQueryId,
          flexToken: token,
        })
        return { status }
      }),

    saveIbkrConnection: endpoint
      .input(
        z.object({
          connectionId: z.string().min(1).optional(),
          label: z.string().min(1),
          flexQueryId: z.string().min(1),
          flexToken: z.string(),
          enabled: z.boolean().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const existing = input.connectionId
          ? ctx.runQuery(getIbkrConnectionRecord, {
              connectionId: input.connectionId,
            })
          : ctx.runQuery(getIbkrConnectionRecord)
        const secretKey =
          existing?.secretKey ??
          (input.connectionId
            ? `conn:${input.connectionId}`
            : IBKR_FLEX_TOKEN_SECRET_KEY)
        const trimmedToken = input.flexToken.trim()
        if (trimmedToken.length > 0) {
          await ctx.runAction(saveSecret, {
            key: secretKey,
            value: trimmedToken,
          })
        }
        return ctx.runMutation(saveIbkrConnectionRow, {
          connectionId: input.connectionId,
          label: input.label,
          flexQueryId: input.flexQueryId,
          secretKey,
          enabled: input.enabled,
        })
      }),

    triggerIbkrSync: endpoint
      .input(
        z
          .object({
            force: z.boolean().optional(),
            connectionId: z.string().min(1).optional(),
          })
          .optional(),
      )
      .mutation(async ({ ctx, input }) => {
        const force = input?.force ?? true
        const conn = ctx.runQuery(getIbkrConnectionRecord, {
          connectionId: input?.connectionId,
        })

        if (!conn) {
          if (force) {
            throw new TRPCError({
              code: 'PRECONDITION_FAILED',
              message: 'No IBKR Flex connection configured',
            })
          }
          return { skipped: true as const }
        }
        if (!conn.enabled && !force) {
          return { skipped: true as const }
        }

        const flexToken = await ctx.runAction(readSecret, {
          key: conn.secretKey,
        })
        if (!flexToken) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'IBKR Flex token not found in OS Keychain',
          })
        }

        ctx.runMutation(updateIbkrSyncState, {
          connectionId: conn.id,
          status: 'running',
        })

        try {
          const report = await ctx.runAction(fetchIbkrFlexXml, {
            flexQueryId: conn.flexQueryId,
            flexToken,
          })
          if (report.status !== 'ok') {
            throw new TRPCError({
              code: 'BAD_GATEWAY',
              message: {
                request:
                  'IBKR Flex request failed. Check your token and query ID.',
                retry: 'IBKR Flex report unavailable. Try again later.',
                report: 'Unable to read IBKR Flex XML report.',
              }[report.status],
            })
          }

          const result = ctx.runMutation(persistBrokerageBatch, {
            rawBlob: { content: report.statementXml, ext: 'xml' },
            batchIdPrefix: `ibkr-flex:${conn.flexQueryId}`,
            transport: 'local-cron',
            connectionId: conn.id,
            source: {
              collector: 'ibkr-flex',
              collectorVersion: '1.0.0',
              provider: 'ibkr',
              mode: 'live',
            },
            scrapedAt: new Date().toISOString(),
            payload: report.parsed,
          })

          ctx.runMutation(updateIbkrSyncState, {
            connectionId: conn.id,
            status: 'ok',
            lastSyncAt: Date.now(),
          })

          return {
            skipped: false as const,
            batchId: result.batchId,
            status: result.status,
          }
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : 'Unknown IBKR Flex sync error'
          ctx.runMutation(updateIbkrSyncState, {
            connectionId: conn.id,
            status: 'error',
            lastError: message,
          })
          throw error
        }
      }),

    uploadInvestmentExport: endpoint
      .input(
        z.object({
          provider: z.enum(['ibkr', 'schwab']),
          format: z.enum(['xml', 'json', 'csv', 'xlsx']).optional(),
          content: z.string().min(1).max(MAX_UPLOAD_PAYLOAD_BYTES),
          batchId: z.string().optional(),
          mode: z.enum(['live', 'fixture']).optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(uploadInvestmentExport, input),
      ),

    upsertEquityGrant: endpoint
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
          grantPrice: z.number().min(0).nullable().optional(),
          grantPriceCurrency: z.string().max(8).nullable().optional(),
          section102LockupDate: z.string().optional(),
          trusteeName: z.string().optional(),
          notes: z.string().optional(),
          tranches: z.array(equityTrancheInput).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(upsertEquityGrant, input)),
  }),

  fx: router({
    syncBoiRates: endpoint.mutation(
      async ({ ctx }) => {
        const rates = await ctx.runAction(fetchBoiRates)
        if (rates.length === 0) {
          return { ratesUpserted: 0, usdIlsRate: null, reportDate: null }
        }
        const stored = ctx.runMutation(storeGlobalBoiRates, rates)
        const usd = rates.find((r) => r.fromCurrency === 'USD')
        return {
          ...stored,
          usdIlsRate: usd?.rate ?? null,
          reportDate: usd?.reportDate ?? null,
        }
      },
    ),

    syncSymbolPrices: endpoint
      .input(z.object({ symbols: z.array(z.string()).optional() }).optional())
      .mutation(async ({ ctx, input }) => {
        const symbols = ctx.runQuery(listTrackedSymbols, {
          explicitSymbols: input?.symbols,
        })
        if (symbols.length === 0) {
          return { symbolsUpdated: 0, quotes: [] }
        }
        const quotes = await ctx.runAction(fetchYahooSymbolPrices, { symbols })
        if (quotes.length === 0) {
          return { symbolsUpdated: 0, quotes: [] }
        }
        const { symbolsUpdated } = ctx.runMutation(storeSymbolPrices, quotes)
        return { symbolsUpdated, quotes }
      }),
  }),

  pension: router({
    getOverview: endpoint.query(({ ctx }) => ctx.runQuery(getPensionOverview)),

    uploadMasleka: endpoint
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
      .mutation(({ ctx, input }) => ctx.runMutation(uploadMaslekaXmls, input)),
  }),

  planning: router({
    getProfile: endpoint.query(({ ctx }) => ctx.runQuery(getPlanningProfile)),

    updateProfile: endpoint
      .input(
        z.object({
          marginalTaxRatePct: z.number().min(0).max(70).optional(),
          includeSurtax: z.boolean().optional(),
          capitalGainsTaxRatePct: z.number().min(0).max(60).optional(),
          gemelEffectiveTaxRatePct: z.number().min(0).max(50).optional(),
          currentMonthlyRent: z.number().min(0).nullable().optional(),
          annualGrossSalaryIls: z.number().min(0).nullable().optional(),
          taxCreditPoints: z.number().min(0).max(30).optional(),
          taxYear: z.number().int().min(2020).max(2100).optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(updatePlanningProfile, input),
      ),

    simulateTax: endpoint
      .input(
        z
          .object({
            taxYear: z.number().int().min(2020).max(2100).optional(),
            baseAnnualGrossIls: z.number().min(0).optional(),
            creditPoints: z.number().min(0).max(30).optional(),
            ordinaryIncomeDeltaIls: z.number().min(0).optional(),
            capitalGainsDeltaIls: z.number().min(0).optional(),
            capitalGainsBaseRatePct: z.number().min(0).max(60).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(simulateTax, input ?? {})),

    listTaxEarners: endpoint.query(({ ctx }) => ctx.runQuery(listTaxEarners)),

    upsertTaxEarner: endpoint
      .input(
        z.object({
          id: z.string().min(1).optional(),
          label: z.string().trim().min(1).max(80),
          isPrimary: z.boolean().optional(),
          annualGrossSalaryIls: z.number().min(0).max(100_000_000),
          taxCreditPoints: z.number().min(0).max(30).optional(),
          creditProfile: israeliCreditPointsProfileSchema.nullable().optional(),
          pensionEmployeePct: z.number().min(0).max(25).optional(),
          pensionEmployerPct: z.number().min(0).max(25).optional(),
          hishtalmutEmployeePct: z.number().min(0).max(15).optional(),
          hishtalmutEmployerPct: z.number().min(0).max(15).optional(),
          ytdGrossIls: z.number().min(0).max(100_000_000).nullable().optional(),
          lastPayslipMonth: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .nullable()
            .optional(),
          taxYear: z.number().int().min(2020).max(2100).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(upsertTaxEarner, input)),

    deleteTaxEarner: endpoint
      .input(z.object({ id: z.string().min(1) }))
      .mutation(({ ctx, input }) => ctx.runMutation(deleteTaxEarner, input)),

    parsePayslipPdf: endpoint
      .input(
        z.object({
          base64Pdf: z.string().min(1).max(14_000_000),
        }),
      )
      .mutation(async ({ input }) => {
        try {
          return await parsePayslipPdf(input.base64Pdf)
        } catch (err) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message:
              err instanceof Error ? err.message : 'שגיאה בפענוח קובץ התלוש.',
          })
        }
      }),

    getNetWealth: endpoint
      .input(
        z
          .object({
            asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            usdIlsShockPct: z.number().min(-90).max(200).optional(),
            employerStockShockPct: z.number().min(-95).max(300).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) =>
        ctx.runQuery(getNetWealthBreakdown, input ?? {}),
      ),

    listScenarios: endpoint.query(({ ctx }) => ctx.runQuery(listScenarios)),

    upsertScenario: endpoint
      .input(
        z.object({
          id: z.string().min(1).optional(),
          name: z.string().trim().min(1).max(100),
          kind: z.enum(['rental', 'custom']).optional(),
          notes: z.string().max(500).nullable().optional(),
          params: scenarioParamsSchema,
          createdBy: z.enum(['user', 'assistant']).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(upsertScenario, input)),

    deleteScenario: endpoint
      .input(
        z.object({
          id: z.string().min(1).optional(),
          name: z.string().trim().min(1).max(100).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(deleteScenario, input)),

    compareScenarios: endpoint
      .input(
        z
          .object({
            asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            horizonMonths: z.number().int().min(12).max(84).optional(),
            annualRealReturnPct: z.number().min(-10).max(20).optional(),
            usdIlsShockPct: z.number().min(-90).max(200).optional(),
            employerStockShockPct: z.number().min(-95).max(300).optional(),
            includeFutureRsuVesting: z.boolean().optional(),
            targetAmountIls: z.number().min(0).optional(),
            adHocScenario: z
              .object({
                name: z.string().min(1).max(100),
                kind: z.enum(['rental', 'custom']).optional(),
                params: scenarioParamsSchema,
              })
              .optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(compareScenarios, input ?? {})),
  }),

  sync: router({
    computePlan: endpoint
      .input(
        z
          .object({
            provider: providerSchema.optional(),
            connectionId: z.string().min(1).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) =>
        ctx.runQuery(computeSyncPlan, {
          providers: input?.provider
            ? [input.provider]
            : RAW_INGESTION_PROVIDERS,
          connectionId: input?.connectionId,
        }),
      ),

    ingestBankBatch: endpoint
      .input(
        z.union([
          rawIngestionPayloadSchema,
          z.object({
            payload: rawIngestionPayloadSchema,
            connectionId: z.string().min(1).optional(),
          }),
        ]),
      )
      .mutation(({ ctx, input }) => {
        const rawPayload = 'payload' in input ? input.payload : input
        const connectionId = 'payload' in input ? input.connectionId : undefined
        return ctx.runMutation(ingestRawBankPayload, {
          rawPayload,
          connectionId,
          transport: 'local-collector',
        })
      }),

    ingestBatch: endpoint
      .input(tuckBatchSchema)
      .mutation(({ ctx, input }) => {
        switch (input.kind) {
          case 'bank/v1': {
            const res = ctx.runMutation(ingestRawBankPayload, {
              rawPayload: input.payload,
              transport: 'batch-import',
            })
            return {
              kind: input.kind,
              provider: input.payload.source.provider,
              status: res.status,
              inserted: res.reconciliationStats?.inserted ?? 0,
              updated: res.reconciliationStats?.updated ?? 0,
              unchanged: res.reconciliationStats?.unchanged ?? 0,
            }
          }
          case 'brokerage/v1': {
            const rawJson = canonicalSerialize(input.payload)
            const res = ctx.runMutation(persistBrokerageBatch, {
              rawBlob: { content: rawJson, ext: 'json' },
              batchIdPrefix: `batch-brokerage:${input.payload.provider}`,
              transport: 'batch-import',
              source: {
                collector: 'tuck-batch',
                collectorVersion: '1',
                provider: input.payload.provider,
                mode: 'live',
              },
              scrapedAt: new Date().toISOString(),
              payload: input.payload,
            })
            return {
              kind: input.kind,
              provider: input.payload.provider,
              status: res.status,
              inserted: res.inserted,
              updated: res.updated,
              unchanged: res.unchanged,
            }
          }
          case 'equity/v1': {
            const rawJson = canonicalSerialize(input.payload)
            const payloadHash = sha256HexSync(rawJson)
            const batchId = `batch-equity:${input.payload.provider}:${payloadHash.slice(0, 16)}`
            const res = ctx.runMutation(persistEquityBatch, {
              batchId,
              payloadHash,
              transport: 'batch-import',
              source: {
                collector: 'tuck-batch',
                collectorVersion: '1',
                provider: input.payload.provider,
                mode: 'live',
              },
              scrapedAt: new Date().toISOString(),
              payload: input.payload,
            })
            return {
              kind: input.kind,
              provider: input.payload.provider,
              status: res.status,
              inserted: res.inserted,
              updated: res.updated,
              unchanged: res.unchanged,
            }
          }
          case 'pension/v1': {
            const res = ctx.runMutation(persistPensionPayload, {
              payload: input.payload,
              transport: 'batch-import',
            })
            return {
              kind: input.kind,
              provider: input.payload.provider,
              status: res.status,
              inserted: res.inserted,
              updated: res.updated,
              unchanged: res.unchanged,
            }
          }
          case 'market/v1': {
            let upserted = 0
            if (input.payload.fxRates.length > 0) {
              const fxRes = ctx.runMutation(
                storeGlobalBoiRates,
                input.payload.fxRates,
              )
              upserted += fxRes.ratesUpserted
            }
            if (input.payload.symbolPrices.length > 0) {
              const symRes = ctx.runMutation(
                storeSymbolPrices,
                input.payload.symbolPrices,
              )
              upserted += symRes.symbolsUpdated
            }
            return {
              kind: input.kind,
              provider: input.payload.provider,
              status: 'ingested',
              inserted: upserted,
              updated: 0,
              unchanged: 0,
            }
          }
        }
      }),

    getBatchJsonSchema: endpoint.query(() => getTuckBatchJsonSchema()),

    parseXlsxTable: endpoint
      .input(
        z.object({
          base64: z.string().min(1).max(MAX_UPLOAD_PAYLOAD_BYTES),
          skipRows: z.number().int().min(0).optional(),
        }),
      )
      .mutation(({ input }) => parseXlsxTable(input.base64, input.skipRows)),

    /**
     * Single lightweight database revision stream powered directly by
     * `backendDb.onCommit(...)`. Pushes the integer revision number whenever
     * a write transaction commits.
     */
    onRevision: revisionSubscription,
  }),

  assistant: router({
    listThreads: endpoint.query(({ ctx }) =>
      ctx.runQuery(listAssistantThreads),
    ),

    getThread: endpoint
      .input(z.object({ threadId: z.string().min(1) }))
      .query(({ ctx, input }) => ctx.runQuery(getAssistantThread, input)),

    appendTurn: endpoint
      .input(
        z.object({
          threadId: z.string().min(1).optional(),
          title: z.string().max(120).optional(),
          provider: z.enum(['codex', 'claude']).optional(),
          userMessageId: z.string().min(1),
          assistantMessageId: z.string().min(1),
          prompt: z.string().min(1),
          model: z.string().optional(),
          effort: z.enum(['low', 'medium', 'high']).optional(),
          viewContextJson: z.string().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(appendAssistantTurn, input),
      ),

    finalizeMessage: endpoint
      .input(
        z.object({
          threadId: z.string().min(1),
          messageId: z.string().min(1),
          status: z.enum(['done', 'error', 'aborted']),
          text: z.string().optional(),
          parts: z.array(assistantTurnPartSchema),
          error: z.string().optional(),
          durationMs: z.number().int().min(0).optional(),
          providerSessionId: z.string().optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(finalizeAssistantMessage, input),
      ),

    renameThread: endpoint
      .input(
        z.object({
          threadId: z.string().min(1),
          title: z.string().trim().min(1).max(120),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(renameAssistantThread, input),
      ),

    deleteThread: endpoint
      .input(z.object({ threadId: z.string().min(1) }))
      .mutation(({ ctx, input }) =>
        ctx.runMutation(deleteAssistantThread, input),
      ),

    updateProposalResolution: endpoint
      .input(
        z.object({
          threadId: z.string().min(1),
          messageId: z.string().min(1),
          proposalId: z.string().min(1),
          resolution: proposalResolutionSchema,
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(updateProposalResolution, input),
      ),
  }),

  proposals: router({
    execute: endpoint
      .input(
        z.object({
          threadId: z.string().min(1).optional(),
          messageId: z.string().min(1).optional(),
          proposal: assistantProposalSchema,
          selectedKeys: z.array(z.string()).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(applyProposal, input)),

    undo: endpoint
      .input(
        z.object({
          threadId: z.string().min(1).optional(),
          messageId: z.string().min(1).optional(),
          proposalId: z.string().min(1),
          resolution: proposalResolutionSchema,
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(undoProposal, input)),
  }),

  visitDiff: router({
    get: endpoint
      .input(
        z
          .object({
            asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(getVisitDiff, input ?? {})),

    acknowledge: endpoint
      .input(
        z
          .object({
            asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          })
          .optional(),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(acknowledgeVisitDiff, input ?? {}),
      ),
  }),

  connections: router({
    list: endpoint
      .input(
        z
          .object({
            provider: z.string().min(1).max(128).optional(),
            enabledOnly: z.boolean().optional(),
          })
          .optional(),
      )
      .query(async ({ ctx, input }) => {
        const rows = ctx.runQuery(listConnections, input)
        const accounts = await ctx.runAction(listSecretAccounts)
        const accountSet = new Set(accounts)
        return rows.map((row) => toConnectionDto(row, accountSet))
      }),

    get: endpoint
      .input(z.object({ connectionId: z.string().min(1) }))
      .query(async ({ ctx, input }) => {
        const row = ctx.runQuery(getConnection, input)
        if (!row) return null
        const accounts = await ctx.runAction(listSecretAccounts)
        return toConnectionDto(row, new Set(accounts))
      }),

    create: endpoint
      .input(
        z.object({
          provider: z.string().min(1).max(128),
          label: z.string().max(80).optional(),
          manualLogin: z.boolean().optional(),
          configJson: z.string().nullable().optional(),
          enabled: z.boolean().optional(),
        }),
      )
      .mutation(({ ctx, input }) => {
        const created = ctx.runMutation(createConnection, input)
        return toConnectionDto(created, new Set())
      }),

    update: endpoint
      .input(
        z.object({
          connectionId: z.string().min(1),
          label: z.string().max(80).optional(),
          manualLogin: z.boolean().optional(),
          enabled: z.boolean().optional(),
          configJson: z.string().nullable().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const updated = ctx.runMutation(updateConnection, input)
        const accounts = await ctx.runAction(listSecretAccounts)
        return toConnectionDto(updated, new Set(accounts))
      }),

    delete: endpoint
      .input(
        z.object({
          connectionId: z.string().min(1),
          deleteData: z.boolean().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => deleteConnection(ctx, input)),

    bootstrapLegacy: endpoint.mutation(async ({ ctx }) =>
      bootstrapLegacyKeychainConnections(ctx),
    ),
  }),

  sources: router({
    list: endpoint.query(({ ctx }) => ctx.runQuery(listDataSources)),

    removeSource: endpoint
      .input(
        z.object({
          provider: z.string().min(1).max(128),
          kind: z.enum(['bank', 'brokerage', 'equity', 'pension']),
          connectionId: z.string().min(1).optional(),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(removeDataSource, input)),

    deleteBatch: endpoint
      .input(
        z.object({
          batchRowId: z.string().min(1),
        }),
      )
      .mutation(({ ctx, input }) =>
        ctx.runMutation(deleteIngestionBatch, input),
      ),
  }),

  healthCheck: router({
    get: endpoint
      .input(
        z
          .object({
            nowIso: z.string().min(1).optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(getSetupHealthCheck, input)),
  }),

  insights: router({
    list: endpoint
      .input(
        z
          .object({
            asOfDate: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
          })
          .optional(),
      )
      .query(({ ctx, input }) => ctx.runQuery(listInsights, input ?? {})),

    dismiss: endpoint
      .input(
        z.object({
          insightKey: z.enum([
            'cashflow.subscription_price_hike',
            'cashflow.open_installments_tail',
            'cashflow.cash_floor_pressure',
            'cashflow.net_runway',
            'pension.management_fees',
            'equity.section_102_and_concentration',
            'wealth.idle_checking_cash',
            'wealth.hidden_tax_and_fx',
          ]),
          fingerprint: z.string().min(1).max(512),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(dismissInsight, input)),

    restore: endpoint
      .input(
        z.object({
          insightKey: z.enum([
            'cashflow.subscription_price_hike',
            'cashflow.open_installments_tail',
            'cashflow.cash_floor_pressure',
            'cashflow.net_runway',
            'pension.management_fees',
            'equity.section_102_and_concentration',
            'wealth.idle_checking_cash',
            'wealth.hidden_tax_and_fx',
          ]),
        }),
      )
      .mutation(({ ctx, input }) => ctx.runMutation(restoreInsight, input)),

    restoreAll: endpoint.mutation(({ ctx }) =>
      ctx.runMutation(restoreAllInsights),
    ),
  }),
})

export type AppRouter = typeof appRouter
