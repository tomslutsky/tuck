import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  appendAssistantTurn,
  deleteAssistantThread,
  finalizeAssistantMessage,
  getAssistantThread,
  listAssistantThreads,
  renameAssistantThread,
  updateProposalResolution,
} from './assistant.ts'
import { createFileBlobStore, createInMemoryBlobStore } from './blobStore.ts'
import {
  deleteCashflowEarmark,
  getMonthlyCashFlow,
  listCashflowEarmarks,
  setCategoryTarget,
  setEarmarkMonthOverride,
  updateCashflowSettings,
  upsertCashflowEarmark,
} from './cashflow.ts'
import { createBackendDb } from './db.ts'
import {
  fetchBoiRates,
  fetchYahooSymbolPrices,
  listTrackedSymbols,
  storeGlobalBoiRates,
  storeSymbolPrices,
} from './fx.ts'
import {
  ensureLocalHousehold,
  findLocalHousehold,
  getLocalHousehold,
} from './household.ts'
import { fetchIbkrFlexXml, readSecret, saveSecret } from './ibkr.ts'
import {
  IBKR_FLEX_TOKEN_SECRET_KEY,
  getIbkrConnection,
  getIbkrConnectionRecord,
  getPortfolioOverview,
  ingestSchwabCollection,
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
  getTransactionsByIds,
  listAccounts,
  listCategoryRules,
  listTransactions,
  listTransactionsPage,
  reclassifyHouseholdTransactions,
  updateTransactionHousehold,
} from './ledger.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import {
  getPensionOverview,
  persistPensionPayload,
  uploadMaslekaXmls,
} from './pension.ts'
import {
  compareScenarios,
  deleteScenario,
  listScenarios,
  scenarioMonthlyAdjustmentSchema,
  scenarioOneOffEventSchema,
  scenarioParamsSchema,
  upsertScenario,
} from './projections.ts'
import { applyProposal, undoProposal } from './proposals.ts'
import {
  RECONCILER_VERSION,
  computeDedupKey,
  computeRawPayloadHash,
  ingestRawBankPayload,
} from './reconciliation.ts'
import { appRouter } from './router.ts'
import { parseXlsxTable } from './schwabXlsx.ts'
import { InMemoryBackendSecretStore } from './secretStore.ts'
import {
  createBackendRunner,
  defineAction,
  defineMutation,
  defineQuery,
  endpoint,
  revisionSubscription,
  router,
} from './server.ts'
import { computeSyncPlan } from './syncPlan.ts'
import {
  DEFAULT_PLANNING_PROFILE,
  getNetWealthBreakdown,
  getPlanningProfile,
  updatePlanningProfile,
} from './wealthTax.ts'
import type {
  AppendAssistantTurnInput,
  AssistantMessageDto,
  AssistantThreadDetailDto,
  AssistantThreadSummaryDto,
  AssistantTurnPartDto,
  FinalizeAssistantMessageInput,
  UpdateProposalResolutionInput,
} from './assistant.ts'
import type { BlobStore } from './blobStore.ts'
import type {
  CashflowCategoryBreakdownDto,
  CashflowEarmarkDto,
  CashflowSettingsDto,
  ExcludedItemSummaryDto,
  MonthlyCashFlowDto,
  OpenInstallmentDto,
  UpcomingDebitDto,
  UpdateCashflowSettingsInput,
  UpsertCashflowEarmarkInput,
} from './cashflow.ts'
import type {
  BackendDatabase,
  BackendDrizzleDb,
  CreateBackendDbOptions,
} from './db.ts'
import type {
  BoiRateQuote,
  SymbolPriceQuote,
  SyncBoiRatesResult,
  SyncSymbolPricesResult,
} from './fx.ts'
import type { LocalHousehold } from './household.ts'
import type { FetchIbkrFlexXmlResult, SyncIbkrResult } from './ibkr.ts'
import type {
  IbkrConnectionDto,
  IbkrConnectionRecord,
  PersistBrokerageBatchInput,
  PersistEquityBatchInput,
  PersistInvestmentResult,
  PortfolioOverviewDto,
} from './investments.ts'
import type {
  AccountSummaryDto,
  BatchTransactionUpdateItemInput,
  BatchUpdateTransactionsInput,
  BatchUpdateTransactionsResult,
  CategoryRuleDto,
  HouseholdAnnotationDto,
  ListTransactionsInput,
  ListTransactionsPageInput,
  MonthlySpendingCategoryDto,
  MonthlySpendingSummaryDto,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
  TransactionStatsInput,
  UpdateTransactionHouseholdInput,
} from './ledger.ts'
import type {
  PensionAccountDto,
  PensionOverviewDto,
  PersistPensionPayloadInput,
  PersistPensionResult,
  UploadMaslekaResult,
} from './pension.ts'
import type {
  CashFloorProjectionDto,
  CompareScenariosInput,
  ProjectionMonthPointDto,
  ScenarioComparisonDto,
  ScenarioDto,
  ScenarioParams,
  ScenarioParamsInput,
  ScenarioProjectionResultDto,
  UpsertScenarioInput,
} from './projections.ts'
import type {
  ApplyProposalInput,
  ApplyProposalResult,
  UndoProposalInput,
  UndoProposalResult,
} from './proposals.ts'
import type {
  DedupKeyInput,
  IngestRawBankPayloadInput,
  IngestRawBankResult,
  ReconciliationStats,
} from './reconciliation.ts'
import type { AppRouter, IngestBatchReceipt } from './router.ts'
import type { BackendSecretStore } from './secretStore.ts'
import type {
  ActionCtx,
  ActionDef,
  BackendContext,
  BackendRunner,
  BackendRunnerDeps,
  EndpointContext,
  MutationCtx,
  MutationDef,
  QueryCtx,
  QueryDef,
  ReadOnlyDrizzleDb,
  RunActionFn,
  RunMutationFn,
  RunQueryFn,
} from './server.ts'
import type { ComputeSyncPlanInput } from './syncPlan.ts'
import type {
  BrokeragePositionTaxDto,
  EquityGrantTaxDto,
  EquityGrantTaxMethod,
  NetWealthBreakdownDto,
  NetWealthInput,
  PensionAccountTaxDto,
  PlanningProfileDto,
  UpdatePlanningProfileInput,
} from './wealthTax.ts'

export {
  appendAssistantTurn,
  applyProposal,
  appRouter,
  batchUpdateTransactions,
  compareScenarios,
  computeDedupKey,
  computeRawPayloadHash,
  computeSyncPlan,
  createBackendDb,
  createBackendRunner,
  createFileBlobStore,
  createInMemoryBlobStore,
  defineAction,
  defineMutation,
  defineQuery,
  DEFAULT_PLANNING_PROFILE,
  deleteAssistantThread,
  deleteCategoryRule,
  deleteCashflowEarmark,
  deleteScenario,
  endpoint,
  ensureLocalHousehold,
  fetchBoiRates,
  fetchIbkrFlexXml,
  fetchYahooSymbolPrices,
  finalizeAssistantMessage,
  findLocalHousehold,
  fromMinorUnits,
  fromOptionalMinorUnits,
  getAssistantThread,
  getIbkrConnection,
  getIbkrConnectionRecord,
  getLocalHousehold,
  getMonthlyCashFlow,
  getMonthlySpendingSummary,
  getNetWealthBreakdown,
  getPensionOverview,
  getPlanningProfile,
  getPortfolioOverview,
  getTransactionStats,
  getTransactionsByIds,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  ingestRawBankPayload,
  ingestSchwabCollection,
  InMemoryBackendSecretStore,
  listAccounts,
  listAssistantThreads,
  listCashflowEarmarks,
  listCategoryRules,
  listScenarios,
  listTrackedSymbols,
  listTransactions,
  listTransactionsPage,
  parseXlsxTable,
  persistBrokerageBatch,
  persistEquityBatch,
  persistPensionPayload,
  readSecret,
  reclassifyHouseholdTransactions,
  RECONCILER_VERSION,
  renameAssistantThread,
  revisionSubscription,
  router,
  saveIbkrConnectionRow,
  saveSecret,
  scenarioMonthlyAdjustmentSchema,
  scenarioOneOffEventSchema,
  scenarioParamsSchema,
  setCategoryTarget,
  setEarmarkMonthOverride,
  storeGlobalBoiRates,
  storeSymbolPrices,
  toMinorUnits,
  toOptionalMinorUnits,
  undoProposal,
  updateCashflowSettings,
  updateIbkrSyncState,
  updatePlanningProfile,
  updateProposalResolution,
  updateTransactionHousehold,
  uploadInvestmentExport,
  uploadMaslekaXmls,
  upsertCashflowEarmark,
  upsertEquityGrant,
  upsertScenario,
}

export type {
  AccountSummaryDto,
  ActionCtx,
  ActionDef,
  AppendAssistantTurnInput,
  ApplyProposalInput,
  ApplyProposalResult,
  AppRouter,
  AssistantMessageDto,
  AssistantThreadDetailDto,
  AssistantThreadSummaryDto,
  AssistantTurnPartDto,
  BackendContext,
  BackendDatabase,
  BackendDrizzleDb,
  BackendRunner,
  BackendRunnerDeps,
  BackendSecretStore,
  BatchTransactionUpdateItemInput,
  BatchUpdateTransactionsInput,
  BatchUpdateTransactionsResult,
  BlobStore,
  BoiRateQuote,
  BrokeragePositionTaxDto,
  CashflowCategoryBreakdownDto,
  CashflowEarmarkDto,
  CashflowSettingsDto,
  CashFloorProjectionDto,
  CategoryRuleDto,
  CompareScenariosInput,
  ComputeSyncPlanInput,
  CreateBackendDbOptions,
  DedupKeyInput,
  EndpointContext,
  EquityGrantTaxDto,
  EquityGrantTaxMethod,
  ExcludedItemSummaryDto,
  FetchIbkrFlexXmlResult,
  FinalizeAssistantMessageInput,
  HouseholdAnnotationDto,
  IbkrConnectionDto,
  IbkrConnectionRecord,
  IngestBatchReceipt,
  IngestRawBankPayloadInput,
  IngestRawBankResult,
  ListTransactionsInput,
  ListTransactionsPageInput,
  LocalHousehold,
  MonthlyCashFlowDto,
  MonthlySpendingCategoryDto,
  MonthlySpendingSummaryDto,
  MutationCtx,
  MutationDef,
  NetWealthBreakdownDto,
  NetWealthInput,
  OpenInstallmentDto,
  PensionAccountDto,
  PensionAccountTaxDto,
  PensionOverviewDto,
  PersistBrokerageBatchInput,
  PersistEquityBatchInput,
  PersistInvestmentResult,
  PersistPensionPayloadInput,
  PersistPensionResult,
  PlanningProfileDto,
  PortfolioOverviewDto,
  ProjectionMonthPointDto,
  QueryCtx,
  QueryDef,
  ReadOnlyDrizzleDb,
  ReconciliationStats,
  RunActionFn,
  RunMutationFn,
  RunQueryFn,
  ScenarioComparisonDto,
  ScenarioDto,
  ScenarioParams,
  ScenarioParamsInput,
  ScenarioProjectionResultDto,
  SymbolPriceQuote,
  SyncBoiRatesResult,
  SyncIbkrResult,
  SyncSymbolPricesResult,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
  TransactionStatsInput,
  UndoProposalInput,
  UndoProposalResult,
  UpcomingDebitDto,
  UpdateCashflowSettingsInput,
  UpdatePlanningProfileInput,
  UpdateProposalResolutionInput,
  UpdateTransactionHouseholdInput,
  UploadMaslekaResult,
  UpsertCashflowEarmarkInput,
  UpsertScenarioInput,
}

export type AppRouterCaller = ReturnType<AppRouter['createCaller']>

export interface LocalBackend {
  readonly backendDb: BackendDatabase
  readonly runQuery: RunQueryFn
  readonly runMutation: RunMutationFn
  readonly runAction: RunActionFn
  readonly router: AppRouter
  createContext: () => BackendContext
  createCaller: () => AppRouterCaller
  close: () => void
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_MIGRATIONS_FOLDER = path.resolve(__dirname, '../drizzle')

export interface CreateLocalBackendOptions {
  dbPath: string
  blobsDir?: string
  migrationsFolder?: string
  secretStore?: BackendSecretStore
  fetchFn?: typeof fetch
}

export interface ReadOnlyBackend {
  readonly runQuery: RunQueryFn
  readonly householdId: string | null
  close: () => void
}

export interface ScenarioScopedBackend {
  readonly runQuery: RunQueryFn
  readonly householdId: string
  upsertScenario: (input: UpsertScenarioInput) => ScenarioDto
  deleteScenario: (input: { id?: string; name?: string }) => {
    deleted: boolean
    id?: string
  }
  close: () => void
}

/**
 * Opens the local SQLite database for the embedded desktop assistant MCP server:
 * - Does NOT run migrations (assumes Electron main has already booted & migrated).
 * - Exposes read queries + ONLY `upsertScenario` and `deleteScenario` mutations
 *   (structurally incapable of mutating accounts, transactions, settings, or sync data).
 */
export function createScenarioScopedBackend(options: {
  dbPath: string
}): ScenarioScopedBackend {
  const backendDb = createBackendDb({
    dbPath: options.dbPath,
    readonly: false,
  })

  let householdId = ''
  const runner = createBackendRunner({
    backendDb,
    blobs: createInMemoryBlobStore(),
    secrets: new InMemoryBackendSecretStore(),
    fetch,
    getHouseholdId: () => householdId,
  })

  const localHousehold = runner.runQuery(findLocalHousehold)
  if (!localHousehold) {
    backendDb.close()
    throw new Error('FamFin household not initialized in database')
  }
  householdId = localHousehold.id

  return {
    runQuery: runner.runQuery,
    householdId,
    upsertScenario: (input) =>
      runner.runMutation(upsertScenario, {
        ...input,
        createdBy: input.createdBy ?? 'assistant',
      }),
    deleteScenario: (input) => runner.runMutation(deleteScenario, input),
    close() {
      backendDb.close()
    },
  }
}

export function createReadOnlyBackend(options: { dbPath: string }): ReadOnlyBackend {
  const backendDb = createBackendDb({
    dbPath: options.dbPath,
    readonly: true,
  })

  let householdId = ''

  const runner = createBackendRunner({
    backendDb,
    blobs: createInMemoryBlobStore(),
    secrets: new InMemoryBackendSecretStore(),
    fetch,
    getHouseholdId: () => householdId,
  })

  const localHousehold = runner.runQuery(findLocalHousehold)
  householdId = localHousehold?.id ?? ''

  return {
    runQuery: runner.runQuery,
    householdId: localHousehold?.id ?? null,
    close() {
      backendDb.close()
    },
  }
}

export function createLocalBackend(
  options: CreateLocalBackendOptions,
) {
  const backendDb = createBackendDb({
    dbPath: options.dbPath,
    migrationsFolder: options.migrationsFolder ?? DEFAULT_MIGRATIONS_FOLDER,
  })

  const blobStore = options.blobsDir
    ? createFileBlobStore(options.blobsDir)
    : options.dbPath === ':memory:'
      ? createInMemoryBlobStore()
      : createFileBlobStore(path.join(path.dirname(options.dbPath), 'blobs'))

  const secretStore = options.secretStore ?? new InMemoryBackendSecretStore()
  const fetchFn = options.fetchFn ?? fetch

  let householdId = ''

  const runner = createBackendRunner({
    backendDb,
    blobs: blobStore,
    secrets: secretStore,
    fetch: fetchFn,
    getHouseholdId: () => householdId,
  })

  // Ensure the local household exists immediately on boot.
  const localHousehold =
    runner.runQuery(findLocalHousehold) ??
    runner.runMutation(ensureLocalHousehold)
  householdId = localHousehold.id

  return {
    backendDb,
    runQuery: runner.runQuery,
    runMutation: runner.runMutation,
    runAction: runner.runAction,
    router: appRouter,
    createContext: runner.createContext,
    createCaller: () => appRouter.createCaller(runner.createContext()),
    close() {
      backendDb.close()
    },
  }
}
