import type {
  RawIngestionPayload,
  SyncKind,
  SyncPlanProviderStatus,
  SyncPlanResponse,
} from '@famfin/shared'

export type RawIngestionProvider = RawIngestionPayload['source']['provider']

export interface ProviderDescriptor {
  id: RawIngestionProvider
  name: string
  loginFields: ReadonlyArray<string>
  supportsPersistentSession: boolean
  supportsManualLogin: boolean
}

export interface KeychainConfigStatus {
  hasIngestToken: boolean
  ingestUrl: string | null
  configuredProviders: Array<RawIngestionProvider>
}

export interface SyncProgressEvent {
  provider: RawIngestionProvider
  stage:
    | 'planning'
    | 'opening_browser'
    | 'logging_in'
    | 'waiting_for_sms'
    | 'scraping'
    | 'uploading'
    | 'completed'
    | 'failed'
  message: string
}

export interface RunSyncOptions {
  provider: RawIngestionProvider
  mode?: 'auto' | 'backfill' | 'incremental' | 'fixture'
  startDate?: string
  futureMonthsToScrape?: number
  manualLogin?: boolean
  dryRun?: boolean
  batchId?: string
  onProgress?: (event: SyncProgressEvent) => void
}

export interface RunSyncResult {
  status: 'dry-run' | 'ingested' | 'duplicate'
  provider: RawIngestionProvider
  syncKind: SyncKind
  startDate: string
  batchId: string
  accountCount: number
  transactionCount: number
  futureDebitCount: number
  receivedAt?: number
}

export interface BrowserSessionStatus {
  provider: RawIngestionProvider
  profileDir: string
  exists: boolean
}

export interface SignInAndProvisionOptions {
  serverUrl: string
  username: string
  password: string
  deviceLabel?: string
}

export interface SignInAndProvisionResult {
  keyPrefix: string
  householdId: string
  ingestUrl: string
}

export interface ExchangeLinkCodeOptions {
  siteUrl: string
  code: string
  deviceLabel?: string
}

export interface TestCredentialsResult {
  ok: true
  accountCount: number
}

export interface CollectorApi {
  listProviders: () => Array<ProviderDescriptor>
  getConfigStatus: () => Promise<KeychainConfigStatus>
  saveIngestConfig: (config: { token: string; url: string }) => Promise<void>
  signInAndProvisionKey: (
    options: SignInAndProvisionOptions,
  ) => Promise<SignInAndProvisionResult>
  exchangeLinkCodeAndSave: (
    options: ExchangeLinkCodeOptions,
  ) => Promise<SignInAndProvisionResult>
  deleteIngestConfig: () => Promise<void>
  saveProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) => Promise<void>
  testProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) => Promise<TestCredentialsResult>
  deleteProviderCredentials: (provider: RawIngestionProvider) => Promise<void>
  getBrowserSessionStatus: (
    provider: RawIngestionProvider,
  ) => Promise<BrowserSessionStatus>
  resetBrowserSession: (provider: RawIngestionProvider) => Promise<void>
  fetchSyncPlan: (provider?: RawIngestionProvider) => Promise<SyncPlanResponse>
  runSync: (options: RunSyncOptions) => Promise<RunSyncResult>
}

export type { SyncPlanProviderStatus, SyncPlanResponse, SyncKind }

export { resolveBrowserExecutablePath } from './browser.ts'
export { createCollector } from './collector.ts'
export type { CreateCollectorOptions, LocalSyncTarget, ScraperLike } from './collector.ts'

export {
  DEFAULT_KEYCHAIN_SERVICE,
  INGEST_CONFIG_ACCOUNT,
  InMemorySecretStore,
  MacOsKeychainStore,
  deleteIngestConfigFromStore,
  deleteProviderCredentialsFromStore,
  listConfiguredProviders,
  loadIngestConfig,
  loadProviderCredentials,
  providerAccountKey,
  saveIngestConfigToStore,
  saveProviderCredentialsToStore,
} from './keychain.ts'
export type {
  ExecFileFn,
  IngestConfig,
  MacOsKeychainStoreOptions,
  SecretStore,
  SpawnFn,
} from './keychain.ts'

export {
  assertValidProvider,
  ensureProviderProfileDir,
  getBrowserSessionStatus,
  getDefaultProfileBaseDir,
  getProviderProfileDir,
  resetBrowserSession,
} from './session.ts'

export { ManualHapoalim, PersistentHapoalim } from './hapoalim.ts'
export type { PersistentHapoalimOptions } from './hapoalim.ts'

export {
  deriveCompanionAuthUrl,
  deriveSyncPlanUrl,
  exchangeCompanionLinkCode,
  fetchSyncPlan,
  signInCompanion,
  uploadRawIngestion,
  validateIngestEndpointUrl,
} from './client.ts'
export type {
  CompanionAuthResponse,
  FetchSyncPlanOptions,
  IngestionUploadResponse,
  UploadRawIngestionOptions,
} from './client.ts'

export { sanitizeScraperResultToPayload } from './payload.ts'
export type { RawIngestionPayload } from './payload.ts'

export {
  buildFixtureScrapeResult,
  createFictionalScrapeResult,
} from './fixture.ts'
