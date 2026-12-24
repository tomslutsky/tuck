import type {
  BrowserSessionStatus,
  KeychainConfigStatus,
  ProviderDescriptor,
  RawIngestionProvider,
  RunSyncOptions,
  RunSyncResult,
  SyncPlanResponse,
  SyncProgressEvent,
} from '@famfin/collector'

export const IPC_CHANNELS = {
  listProviders: 'collector:listProviders',
  getConfigStatus: 'collector:getConfigStatus',
  saveIngestConfig: 'collector:saveIngestConfig',
  deleteIngestConfig: 'collector:deleteIngestConfig',
  saveProviderCredentials: 'collector:saveProviderCredentials',
  deleteProviderCredentials: 'collector:deleteProviderCredentials',
  getBrowserSessionStatus: 'collector:getBrowserSessionStatus',
  resetBrowserSession: 'collector:resetBrowserSession',
  fetchSyncPlan: 'collector:fetchSyncPlan',
  runSync: 'collector:runSync',
  syncProgress: 'collector:syncProgress',
} as const

export type RendererRunSyncOptions = Omit<RunSyncOptions, 'onProgress'>

export interface FamFinBridge {
  listProviders(): Promise<ProviderDescriptor[]>
  getConfigStatus(): Promise<KeychainConfigStatus>
  saveIngestConfig(config: { token: string; url: string }): Promise<void>
  deleteIngestConfig(): Promise<void>
  saveProviderCredentials(
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ): Promise<void>
  deleteProviderCredentials(provider: RawIngestionProvider): Promise<void>
  getBrowserSessionStatus(
    provider: RawIngestionProvider,
  ): Promise<BrowserSessionStatus>
  resetBrowserSession(provider: RawIngestionProvider): Promise<void>
  fetchSyncPlan(provider?: RawIngestionProvider): Promise<SyncPlanResponse>
  runSync(options: RendererRunSyncOptions): Promise<RunSyncResult>
  onSyncProgress(cb: (event: SyncProgressEvent) => void): () => void
}
