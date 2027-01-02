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
import {
  exportDatabaseBackup,
  listAutoBackups,
  validateBackupFile,
} from './backup.ts'
import { createFileBlobStore, createInMemoryBlobStore } from './blobStore.ts'
import {
  getCardSettlementDiscrepancies,
  matchBankCardSettlement,
} from './cardReconciliation.ts'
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
  deleteConnectionRow,
  deleteSecretKey,
  ensureLegacyKeychainConnections,
  getConnection,
  isValidConnectionProvider,
  listConnections,
  listSecretAccounts,
  toConnectionDto,
  updateConnection,
  updateConnectionSyncState,
} from './connections.ts'
import {
  TUCK_DB_FILENAME,
  resolveTuckDataDir,
  resolveTuckDbPath,
} from './dataDir.ts'
import { createBackendDb } from './db.ts'
import {
  convertCurrency,
  convertToIls,
  fetchBoiRates,
  fetchYahooSymbolPrices,
  listTrackedSymbols,
  loadFxAndSymbolQuotes,
  storeGlobalBoiRates,
  storeSymbolPrices,
} from './fx.ts'
import { getSetupHealthCheck } from './healthCheck.ts'
import {
  ensureLocalHousehold,
  findLocalHousehold,
  getLocalHousehold,
} from './household.ts'
import { fetchIbkrFlexXml, readSecret, saveSecret } from './ibkr.ts'
import {
  INSIGHTS_DISCLAIMER_HE,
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
  ingestSchwabCollection,
  listIbkrConnectionRecords,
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
  getTransactionsByIds,
  listAccounts,
  listCategoryRules,
  listTransactions,
  listTransactionsPage,
  reclassifyHouseholdTransactions,
  searchTransactionsWithSummary,
  updateTransactionHousehold,
} from './ledger.ts'
import {
  MANUAL_ASSET_KINDS,
  MANUAL_ASSET_SIDES,
  deleteManualAsset,
  inferManualAssetSide,
  listManualAssets,
  manualAssetKindSchema,
  manualAssetSideSchema,
  upsertManualAsset,
  upsertManualAssetInputSchema,
} from './manualAssets.ts'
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
  MAX_PAYSLIP_PDF_BYTES,
  parsePayslipPdf,
  parsePayslipText,
  reverseHebrewPhrases,
  reverseHebrewWords,
} from './payslipParser.ts'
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
import {
  listRecurringCharges,
  restoreDismissedRecurring,
  setRecurringOverride,
} from './recurring.ts'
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
import {
  deleteIngestionBatch,
  listDataSources,
  removeDataSource,
} from './sources.ts'
import { computeSyncPlan } from './syncPlan.ts'
import {
  computeTaxEarnerSummary,
  deleteTaxEarner,
  listTaxEarners,
  upsertTaxEarner,
} from './taxEarners.ts'
import {
  acknowledgeVisitDiff,
  computeVisitDiffChanges,
  getVisitDiff,
  visitBaselineSchema,
  visitScenarioBaselineSchema,
} from './visitDiff.ts'
import {
  DEFAULT_PLANNING_PROFILE,
  getNetWealthBreakdown,
  getPlanningProfile,
  simulateTax,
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
import type {
  AutoBackupEntry,
  BackupValidationSummary,
  ExportDatabaseBackupResult,
  ValidateBackupFileResult,
} from './backup.ts'
import type { BlobStore } from './blobStore.ts'
import type {
  CardIssuerDiscrepancyDto,
  CardIssuerSlug,
  CardSettlementDiscrepanciesDto,
  CardSettlementDiscrepanciesInput,
} from './cardReconciliation.ts'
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
  ConnectionSyncStatus,
  CreateConnectionInput,
  DeleteConnectionInput,
  DeleteConnectionResult,
  ListConnectionsInput,
  ProviderConnectionDto,
  ProviderConnectionRecord,
  UpdateConnectionInput,
  UpdateConnectionSyncStateInput,
} from './connections.ts'
import type { ResolveTuckDataDirOptions } from './dataDir.ts'
import type {
  BackendDatabase,
  BackendDrizzleDb,
  CommitDomain,
  CommitEvent,
  CommitListener,
  CreateBackendDbOptions,
  WriteTransactionOptions,
} from './db.ts'
import type {
  BoiRateQuote,
  FxRateEntry,
  SymbolPriceEntry,
  SymbolPriceQuote,
  SyncBoiRatesResult,
  SyncSymbolPricesResult,
} from './fx.ts'
import type {
  HealthCheckActionPath,
  HealthCheckItemDto,
  HealthCheckSeverity,
  SetupHealthCheckDto,
  SetupHealthCheckInput,
} from './healthCheck.ts'
import type { LocalHousehold } from './household.ts'
import type { FetchIbkrFlexXmlResult, SyncIbkrResult } from './ibkr.ts'
import type {
  DismissInsightInput,
  GetInsightsInput,
  InsightDomain,
  InsightDto,
  InsightKey,
  InsightLinkTo,
  InsightSeverity,
  InsightsResultDto,
  RestoreInsightInput,
} from './insights.ts'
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
  SearchTransactionsSummaryResult,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
  TransactionStatsInput,
  UpdateTransactionHouseholdInput,
} from './ledger.ts'
import type {
  DeleteManualAssetInput,
  ListManualAssetsInput,
  ManualAssetItemDto,
  ManualAssetKind,
  ManualAssetRecordDto,
  ManualAssetSide,
  ManualAssetsListDto,
  ManualAssetsSummaryDto,
  UpsertManualAssetInput,
} from './manualAssets.ts'
import type {
  PensionAccountDto,
  PensionOverviewDto,
  PersistPensionPayloadInput,
  PersistPensionResult,
  UploadMaslekaResult,
} from './pension.ts'
import type {
  ParsedPayslipResult,
  PayslipConfidence,
  PayslipFieldKey,
  PayslipVendor,
} from './payslipParser.ts'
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
import type {
  ListRecurringChargesInput,
  RecurringCadence,
  RecurringChargeDto,
  RecurringChargeEntryDto,
  RecurringChargeKind,
  RecurringChargeStatus,
  RecurringChargesResultDto,
  RecurringChargesSummaryDto,
} from './recurring.ts'
import type { AppRouter, IngestBatchReceipt } from './router.ts'
import type { BackendSecretStore } from './secretStore.ts'
import type {
  ActionCtx,
  ActionDef,
  BackendContext,
  BackendRunner,
  BackendRunnerDeps,
  DefineMutationOptions,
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
import type {
  DataSourceKind,
  DataSourceSummaryDto,
  DeleteIngestionBatchInput,
  DeleteIngestionBatchResult,
  RemoveDataSourceInput,
  RemoveDataSourceResult,
} from './sources.ts'
import type { ComputeSyncPlanInput } from './syncPlan.ts'
import type {
  DeleteTaxEarnerInput,
  TaxEarnerDto,
  TaxEarnerSummaryDto,
  UpsertTaxEarnerInput,
} from './taxEarners.ts'
import type {
  AcknowledgeVisitDiffResult,
  VisitBaseline,
  VisitDiffChangeDto,
  VisitDiffChangeKind,
  VisitDiffDto,
  VisitDiffInput,
  VisitDiffLinkTo,
  VisitScenarioBaseline,
} from './visitDiff.ts'
import type {
  BrokeragePositionTaxDto,
  EquityGrantTaxDto,
  EquityGrantTaxMethod,
  ManualAssetWealthDto,
  NetWealthBreakdownDto,
  NetWealthInput,
  PensionAccountTaxDto,
  PlanningProfileDto,
  SimulateTaxInput,
  UpdatePlanningProfileInput,
} from './wealthTax.ts'

export {
  acknowledgeVisitDiff,
  appendAssistantTurn,
  applyProposal,
  appRouter,
  batchUpdateTransactions,
  bootstrapLegacyKeychainConnections,
  compareScenarios,
  computeDedupKey,
  computeRawPayloadHash,
  computeSyncPlan,
  computeTaxEarnerSummary,
  computeVisitDiffChanges,
  convertCurrency,
  convertToIls,
  createBackendDb,
  createBackendRunner,
  createConnection,
  createFileBlobStore,
  createInMemoryBlobStore,
  defineAction,
  defineMutation,
  defineQuery,
  DEFAULT_PLANNING_PROFILE,
  deleteAssistantThread,
  deleteCategoryRule,
  deleteCashflowEarmark,
  deleteConnection,
  deleteConnectionRow,
  deleteIngestionBatch,
  deleteManualAsset,
  deleteScenario,
  deleteSecretKey,
  deleteTaxEarner,
  endpoint,
  ensureLegacyKeychainConnections,
  ensureLocalHousehold,
  exportDatabaseBackup,
  TUCK_DB_FILENAME,
  fetchBoiRates,
  fetchIbkrFlexXml,
  fetchYahooSymbolPrices,
  finalizeAssistantMessage,
  findLocalHousehold,
  fromMinorUnits,
  fromOptionalMinorUnits,
  getAssistantThread,
  getCardSettlementDiscrepancies,
  getConnection,
  getIbkrConnection,
  getIbkrConnectionRecord,
  getLocalHousehold,
  getMonthlyCashFlow,
  getMonthlySpendingSummary,
  getNetWealthBreakdown,
  getPensionOverview,
  getPlanningProfile,
  getPortfolioOverview,
  getSetupHealthCheck,
  getTransactionStats,
  getTransactionsByIds,
  getVisitDiff,
  INSIGHTS_DISCLAIMER_HE,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  dismissInsight,
  listInsights,
  restoreAllInsights,
  restoreInsight,
  inferManualAssetSide,
  ingestRawBankPayload,
  ingestSchwabCollection,
  InMemoryBackendSecretStore,
  isValidConnectionProvider,
  listAccounts,
  listAssistantThreads,
  listAutoBackups,
  listCashflowEarmarks,
  listCategoryRules,
  listConnections,
  listDataSources,
  listIbkrConnectionRecords,
  listIbkrConnections,
  listManualAssets,
  listRecurringCharges,
  listScenarios,
  listSecretAccounts,
  listTaxEarners,
  listTrackedSymbols,
  listTransactions,
  listTransactionsPage,
  loadFxAndSymbolQuotes,
  MANUAL_ASSET_KINDS,
  MANUAL_ASSET_SIDES,
  MAX_PAYSLIP_PDF_BYTES,
  manualAssetKindSchema,
  manualAssetSideSchema,
  matchBankCardSettlement,
  parsePayslipPdf,
  parsePayslipText,
  parseXlsxTable,
  persistBrokerageBatch,
  persistEquityBatch,
  persistPensionPayload,
  readSecret,
  reclassifyHouseholdTransactions,
  RECONCILER_VERSION,
  removeDataSource,
  renameAssistantThread,
  resolveTuckDataDir,
  resolveTuckDbPath,
  restoreDismissedRecurring,
  reverseHebrewPhrases,
  reverseHebrewWords,
  revisionSubscription,
  router,
  saveIbkrConnectionRow,
  saveSecret,
  scenarioMonthlyAdjustmentSchema,
  scenarioOneOffEventSchema,
  scenarioParamsSchema,
  searchTransactionsWithSummary,
  setCategoryTarget,
  setEarmarkMonthOverride,
  setRecurringOverride,
  simulateTax,
  storeGlobalBoiRates,
  storeSymbolPrices,
  toConnectionDto,
  toMinorUnits,
  toOptionalMinorUnits,
  undoProposal,
  updateCashflowSettings,
  updateConnection,
  updateConnectionSyncState,
  updateIbkrSyncState,
  updatePlanningProfile,
  updateProposalResolution,
  updateTransactionHousehold,
  uploadInvestmentExport,
  uploadMaslekaXmls,
  upsertCashflowEarmark,
  upsertEquityGrant,
  upsertManualAsset,
  upsertManualAssetInputSchema,
  upsertScenario,
  upsertTaxEarner,
  validateBackupFile,
  visitBaselineSchema,
  visitScenarioBaselineSchema,
}

export type {
  AccountSummaryDto,
  AcknowledgeVisitDiffResult,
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
  AutoBackupEntry,
  BackendContext,
  BackendDatabase,
  BackendDrizzleDb,
  BackendRunner,
  BackendRunnerDeps,
  BackendSecretStore,
  BackupValidationSummary,
  BatchTransactionUpdateItemInput,
  BatchUpdateTransactionsInput,
  BatchUpdateTransactionsResult,
  BlobStore,
  BoiRateQuote,
  BrokeragePositionTaxDto,
  CardIssuerDiscrepancyDto,
  CardIssuerSlug,
  CardSettlementDiscrepanciesDto,
  CardSettlementDiscrepanciesInput,
  CashflowCategoryBreakdownDto,
  CashflowEarmarkDto,
  CashflowSettingsDto,
  CashFloorProjectionDto,
  CategoryRuleDto,
  CommitDomain,
  CommitEvent,
  CommitListener,
  CompareScenariosInput,
  ComputeSyncPlanInput,
  ConnectionSyncStatus,
  CreateBackendDbOptions,
  CreateConnectionInput,
  DataSourceKind,
  DataSourceSummaryDto,
  DedupKeyInput,
  DefineMutationOptions,
  DeleteConnectionInput,
  DeleteConnectionResult,
  DeleteIngestionBatchInput,
  DeleteIngestionBatchResult,
  DeleteManualAssetInput,
  DeleteTaxEarnerInput,
  EndpointContext,
  EquityGrantTaxDto,
  EquityGrantTaxMethod,
  ExcludedItemSummaryDto,
  ExportDatabaseBackupResult,
  FetchIbkrFlexXmlResult,
  FinalizeAssistantMessageInput,
  FxRateEntry,
  HealthCheckActionPath,
  HealthCheckItemDto,
  HealthCheckSeverity,
  HouseholdAnnotationDto,
  DismissInsightInput,
  GetInsightsInput,
  InsightDomain,
  InsightDto,
  InsightKey,
  InsightLinkTo,
  InsightSeverity,
  InsightsResultDto,
  RestoreInsightInput,
  IbkrConnectionDto,
  IbkrConnectionRecord,
  IngestBatchReceipt,
  IngestRawBankPayloadInput,
  IngestRawBankResult,
  ListConnectionsInput,
  ListManualAssetsInput,
  ListRecurringChargesInput,
  ListTransactionsInput,
  ListTransactionsPageInput,
  LocalHousehold,
  ManualAssetItemDto,
  ManualAssetKind,
  ManualAssetRecordDto,
  ManualAssetSide,
  ManualAssetsListDto,
  ManualAssetsSummaryDto,
  ManualAssetWealthDto,
  MonthlyCashFlowDto,
  MonthlySpendingCategoryDto,
  MonthlySpendingSummaryDto,
  MutationCtx,
  MutationDef,
  NetWealthBreakdownDto,
  NetWealthInput,
  OpenInstallmentDto,
  ParsedPayslipResult,
  PayslipConfidence,
  PayslipFieldKey,
  PayslipVendor,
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
  ProviderConnectionDto,
  ProviderConnectionRecord,
  QueryCtx,
  QueryDef,
  ReadOnlyDrizzleDb,
  ReconciliationStats,
  RecurringCadence,
  RecurringChargeDto,
  RecurringChargeEntryDto,
  RecurringChargeKind,
  RecurringChargeStatus,
  RecurringChargesResultDto,
  RecurringChargesSummaryDto,
  RemoveDataSourceInput,
  RemoveDataSourceResult,
  ResolveTuckDataDirOptions,
  RunActionFn,
  RunMutationFn,
  RunQueryFn,
  ScenarioComparisonDto,
  ScenarioDto,
  ScenarioParams,
  ScenarioParamsInput,
  ScenarioProjectionResultDto,
  SearchTransactionsSummaryResult,
  SetupHealthCheckDto,
  SetupHealthCheckInput,
  SimulateTaxInput,
  SymbolPriceEntry,
  SymbolPriceQuote,
  SyncBoiRatesResult,
  SyncIbkrResult,
  SyncSymbolPricesResult,
  TaxEarnerDto,
  TaxEarnerSummaryDto,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
  TransactionStatsInput,
  UndoProposalInput,
  UndoProposalResult,
  UpcomingDebitDto,
  UpdateCashflowSettingsInput,
  UpdateConnectionInput,
  UpdateConnectionSyncStateInput,
  UpdatePlanningProfileInput,
  UpdateProposalResolutionInput,
  UpdateTransactionHouseholdInput,
  UploadMaslekaResult,
  UpsertCashflowEarmarkInput,
  UpsertManualAssetInput,
  UpsertScenarioInput,
  UpsertTaxEarnerInput,
  ValidateBackupFileResult,
  VisitBaseline,
  VisitDiffChangeDto,
  VisitDiffChangeKind,
  VisitDiffDto,
  VisitDiffInput,
  VisitDiffLinkTo,
  VisitScenarioBaseline,
  WriteTransactionOptions,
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
