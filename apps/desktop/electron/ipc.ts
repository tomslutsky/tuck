import type {
  BrowserSessionStatus,
  KeychainConfigStatus,
  ProviderDescriptor,
  RawIngestionProvider,
  RunSyncOptions,
  RunSyncResult,
  SyncPlanResponse,
  SyncProgressEvent,
  TestCredentialsResult,
} from '@famfin/collector'
import type {
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
} from './scheduleLogic.ts'

export type {
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
}

export const IPC_CHANNELS = {
  listProviders: 'collector:listProviders',
  getConfigStatus: 'collector:getConfigStatus',
  saveProviderCredentials: 'collector:saveProviderCredentials',
  testProviderCredentials: 'collector:testProviderCredentials',
  deleteProviderCredentials: 'collector:deleteProviderCredentials',
  getBrowserSessionStatus: 'collector:getBrowserSessionStatus',
  resetBrowserSession: 'collector:resetBrowserSession',
  fetchSyncPlan: 'collector:fetchSyncPlan',
  runSync: 'collector:runSync',
  syncProgress: 'collector:syncProgress',
  getScheduleStatus: 'collector:getScheduleStatus',
  updateScheduleConfig: 'collector:updateScheduleConfig',
  runScheduledSyncNow: 'collector:runScheduledSyncNow',
  scheduleUpdated: 'collector:scheduleUpdated',
} as const

export type RendererRunSyncOptions = Omit<RunSyncOptions, 'onProgress'>

export interface FamFinBridge {
  listProviders: () => Promise<Array<ProviderDescriptor>>
  getConfigStatus: () => Promise<KeychainConfigStatus>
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
  runSync: (options: RendererRunSyncOptions) => Promise<RunSyncResult>
  onSyncProgress: (cb: (event: SyncProgressEvent) => void) => () => void
  getScheduleStatus: () => Promise<ScheduleStatus>
  updateScheduleConfig: (
    patch: Partial<ScheduleConfig>,
  ) => Promise<ScheduleStatus>
  runScheduledSyncNow: () => Promise<ScheduleStatus>
  onScheduleUpdated: (cb: (status: ScheduleStatus) => void) => () => void
}
