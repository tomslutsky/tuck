import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFileBlobStore, createInMemoryBlobStore } from './blobStore.ts'
import { createBackendDb } from './db.ts'
import { createFxRatesService } from './fxRatesService.ts'
import { createHouseholdService } from './householdService.ts'
import { createIbkrFlexService } from './ibkrFlexService.ts'
import {
  IBKR_FLEX_TOKEN_SECRET_KEY,
  createInvestmentsService,
} from './investmentsService.ts'
import { createLedgerService } from './ledgerService.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import { createPensionService } from './pensionService.ts'
import {
  RECONCILER_VERSION,
  computeDedupKey,
  createReconciliationService,
} from './reconciliationService.ts'
import { appRouter } from './router.ts'
import { InMemoryBackendSecretStore } from './secretStore.ts'
import {
  action,
  mutation,
  query,
  revisionSubscription,
  router,
} from './server.ts'
import { createSyncPlanService } from './syncPlanService.ts'
import type { BlobStore } from './blobStore.ts'
import type { BackendDatabase, CreateBackendDbOptions } from './db.ts'
import type { FxRatesService, SyncBoiRatesResult } from './fxRatesService.ts'
import type { HouseholdService, LocalHousehold } from './householdService.ts'
import type { IbkrFlexService, SyncIbkrResult } from './ibkrFlexService.ts'
import type {
  IbkrConnectionDto,
  InvestmentsService,
  PersistInvestmentResult,
  PortfolioOverviewDto,
} from './investmentsService.ts'
import type {
  AccountSummaryDto,
  CategoryRuleDto,
  HouseholdAnnotationDto,
  LedgerService,
  MonthlySpendingCategoryDto,
  MonthlySpendingSummaryDto,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
} from './ledgerService.ts'
import type {
  PensionAccountDto,
  PensionOverviewDto,
  PensionService,
  UploadMaslekaResult,
} from './pensionService.ts'
import type {
  IngestRawBankResult,
  ReconciliationService,
  ReconciliationStats,
} from './reconciliationService.ts'
import type { AppRouter } from './router.ts'
import type { BackendSecretStore } from './secretStore.ts'
import type {
  ActionCtx,
  BackendContext,
  MutationCtx,
  QueryCtx,
  ReadOnlyDrizzleDb,
} from './server.ts'
import type { SyncPlanService } from './syncPlanService.ts'

export {
  action,
  appRouter,
  computeDedupKey,
  createBackendDb,
  createFileBlobStore,
  createInMemoryBlobStore,
  fromMinorUnits,
  fromOptionalMinorUnits,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  InMemoryBackendSecretStore,
  mutation,
  query,
  RECONCILER_VERSION,
  revisionSubscription,
  router,
  toMinorUnits,
  toOptionalMinorUnits,
}
export type {
  AccountSummaryDto,
  ActionCtx,
  AppRouter,
  BackendContext,
  BackendDatabase,
  BackendSecretStore,
  BlobStore,
  CategoryRuleDto,
  CreateBackendDbOptions,
  FxRatesService,
  HouseholdAnnotationDto,
  HouseholdService,
  IbkrConnectionDto,
  IbkrFlexService,
  IngestRawBankResult,
  InvestmentsService,
  LedgerService,
  LocalHousehold,
  MonthlySpendingCategoryDto,
  MonthlySpendingSummaryDto,
  MutationCtx,
  PensionAccountDto,
  PensionOverviewDto,
  PensionService,
  PersistInvestmentResult,
  PortfolioOverviewDto,
  QueryCtx,
  ReadOnlyDrizzleDb,
  ReconciliationService,
  ReconciliationStats,
  SyncBoiRatesResult,
  SyncIbkrResult,
  SyncPlanService,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
  UploadMaslekaResult,
}

export interface LocalBackend {
  readonly backendDb: BackendDatabase
  readonly household: HouseholdService
  readonly ledger: LedgerService
  readonly reconciliation: ReconciliationService
  readonly syncPlan: SyncPlanService
  readonly investments: InvestmentsService
  readonly fxRates: FxRatesService
  readonly ibkrFlex: IbkrFlexService
  readonly pension: PensionService
  readonly router: AppRouter
  createContext: () => BackendContext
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

export function createLocalBackend(
  options: CreateLocalBackendOptions,
): LocalBackend {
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

  const household = createHouseholdService(backendDb)
  // Ensure the local household exists immediately on boot.
  household.ensureLocalHousehold()

  const ledger = createLedgerService(backendDb, household)
  const reconciliation = createReconciliationService(
    backendDb,
    household,
    blobStore,
  )
  const syncPlan = createSyncPlanService(backendDb, household)
  const investments = createInvestmentsService(
    backendDb,
    household,
    blobStore,
    secretStore,
  )
  const fxRates = createFxRatesService(backendDb, fetchFn)
  const ibkrFlex = createIbkrFlexService(
    backendDb,
    household,
    investments,
    blobStore,
    secretStore,
    fetchFn,
  )
  const pension = createPensionService(backendDb, household, blobStore)

  const context: BackendContext = {
    backendDb,
    blobs: blobStore,
    secrets: secretStore,
    fetch: fetchFn,
    household,
    ledger,
    reconciliation,
    syncPlan,
    investments,
    fxRates,
    ibkrFlex,
    pension,
  }

  return {
    backendDb,
    household,
    ledger,
    reconciliation,
    syncPlan,
    investments,
    fxRates,
    ibkrFlex,
    pension,
    router: appRouter,
    createContext: () => context,
    close() {
      backendDb.close()
    },
  }
}
