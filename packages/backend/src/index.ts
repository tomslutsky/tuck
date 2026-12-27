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
import { LiveQueryRegistry } from './liveQuery.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import {
  RECONCILER_VERSION,
  computeDedupKey,
  createReconciliationService,
} from './reconciliationService.ts'
import { appRouter } from './router.ts'
import { InMemoryBackendSecretStore } from './secretStore.ts'
import { createSyncPlanService } from './syncPlanService.ts'
import type { BackendSecretStore } from './secretStore.ts'
import type { AppRouter, BackendContext } from './router.ts'
import type {
  IngestRawBankResult,
  ReconciliationService,
  ReconciliationStats,
} from './reconciliationService.ts'
import type { LiveQueryMetrics, LiveQuerySnapshot } from './liveQuery.ts'
import type {
  AccountSummaryDto,
  CategoryRuleDto,
  HouseholdAnnotationDto,
  LedgerService,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
} from './ledgerService.ts'
import type {
  IbkrConnectionDto,
  InvestmentsService,
  PersistInvestmentResult,
  PortfolioOverviewDto,
} from './investmentsService.ts'
import type { IbkrFlexService, SyncIbkrResult } from './ibkrFlexService.ts'
import type { HouseholdService, LocalHousehold } from './householdService.ts'
import type { FxRatesService, SyncBoiRatesResult } from './fxRatesService.ts'
import type { BackendDatabase, CreateBackendDbOptions } from './db.ts'
import type { BlobStore } from './blobStore.ts'
import type { SyncPlanService } from './syncPlanService.ts'

export {
  appRouter,
  computeDedupKey,
  createBackendDb,
  createFileBlobStore,
  createInMemoryBlobStore,
  fromMinorUnits,
  fromOptionalMinorUnits,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  InMemoryBackendSecretStore,
  LiveQueryRegistry,
  RECONCILER_VERSION,
  toMinorUnits,
  toOptionalMinorUnits,
}
export type {
  AccountSummaryDto,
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
  LiveQueryMetrics,
  LiveQuerySnapshot,
  LocalHousehold,
  PersistInvestmentResult,
  PortfolioOverviewDto,
  ReconciliationService,
  ReconciliationStats,
  SyncBoiRatesResult,
  SyncIbkrResult,
  SyncPlanService,
  TransactionItemDto,
  TransactionPageCursor,
  TransactionPageResult,
}

export interface LocalBackend {
  readonly backendDb: BackendDatabase
  readonly liveQueries: LiveQueryRegistry
  readonly household: HouseholdService
  readonly ledger: LedgerService
  readonly reconciliation: ReconciliationService
  readonly syncPlan: SyncPlanService
  readonly investments: InvestmentsService
  readonly fxRates: FxRatesService
  readonly ibkrFlex: IbkrFlexService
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
  coalesceMs?: number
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

  const liveQueries = new LiveQueryRegistry({
    getRevision: () => backendDb.getRevision(),
    coalesceMs: options.coalesceMs ?? 0,
  })

  const unsubCommit = backendDb.onCommit((revision) => {
    liveQueries.notifyWriteCommitted(revision)
  })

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
  const fxRates = createFxRatesService(backendDb, options.fetchFn)
  const ibkrFlex = createIbkrFlexService(
    backendDb,
    household,
    investments,
    blobStore,
    secretStore,
    options.fetchFn,
  )

  const context: BackendContext = {
    backendDb,
    liveQueries,
    household,
    ledger,
    reconciliation,
    syncPlan,
    investments,
    fxRates,
    ibkrFlex,
  }

  return {
    backendDb,
    liveQueries,
    household,
    ledger,
    reconciliation,
    syncPlan,
    investments,
    fxRates,
    ibkrFlex,
    router: appRouter,
    createContext: () => context,
    close() {
      unsubCommit()
      liveQueries.dispose()
      backendDb.close()
    },
  }
}
