import type { MobileCommand, MobileStatus } from './mobileTypes.ts'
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
} from '@tuck/collector'
import type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AppUpdateInfo,
  AppUpdateProgress,
  AssistantEffort,
  AssistantModelOption,
  AssistantSendInput,
  AssistantStatus,
  AssistantStatusOptions,
  AssistantStreamEvent,
  AssistantViewContext,
  BackupAutoEntry,
  BackupExportResult,
  BackupInfo,
  BackupRestoreResult,
  BackupRestoreSummary,
  BrowserStatus,
  RelayDeployInput,
  RelayDeployResult,
  RelayDeployStep,
  RelayHealthResult,
  RelaySaveConfigInput,
  RelayStatus,
} from './agentTypes.ts'
import type {
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
} from './scheduleLogic.ts'

export type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AppUpdateInfo,
  AppUpdateProgress,
  AssistantEffort,
  AssistantModelOption,
  AssistantSendInput,
  AssistantStatus,
  AssistantStatusOptions,
  AssistantStreamEvent,
  AssistantViewContext,
  BackupAutoEntry,
  BackupExportResult,
  BackupInfo,
  BackupRestoreResult,
  BackupRestoreSummary,
  BrowserStatus,
  RelayDeployInput,
  RelayDeployResult,
  RelayDeployStep,
  RelayHealthResult,
  RelaySaveConfigInput,
  RelayStatus,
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
  getBrowserStatus: 'collector:getBrowserStatus',
  pickBrowserExecutable: 'collector:pickBrowserExecutable',
  resetBrowserExecutable: 'collector:resetBrowserExecutable',
  fetchSyncPlan: 'collector:fetchSyncPlan',
  runSync: 'collector:runSync',
  deleteConnection: 'collector:deleteConnection',
  syncProgress: 'collector:syncProgress',
  getScheduleStatus: 'collector:getScheduleStatus',
  updateScheduleConfig: 'collector:updateScheduleConfig',
  runScheduledSyncNow: 'collector:runScheduledSyncNow',
  scheduleUpdated: 'collector:scheduleUpdated',
  setNativeTheme: 'window:setNativeTheme',
  getWindowChromeState: 'window:getChromeState',
  fullScreenChanged: 'window:fullScreenChanged',
  assistantGetStatus: 'assistant:getStatus',
  assistantPickBinary: 'assistant:pickBinary',
  assistantResetBinary: 'assistant:resetBinary',
  assistantRunLogin: 'assistant:runLogin',
  assistantOpenInstallTerminal: 'assistant:openInstallTerminal',
  assistantSendMessage: 'assistant:sendMessage',
  assistantAbort: 'assistant:abort',
  assistantDeleteSession: 'assistant:deleteSession',
  assistantEvent: 'assistant:event',
  mobileSync: 'mobile:sync',
  relayGetStatus: 'relay:getStatus',
  relaySaveConfig: 'relay:saveConfig',
  relayClearConfig: 'relay:clearConfig',
  relayPublishNow: 'relay:publishNow',
  relayCheckHealth: 'relay:checkHealth',
  relayDeployCloudflare: 'relay:deployCloudflare',
  relayDeployProgress: 'relay:deployProgress',
  backupGetInfo: 'backup:getInfo',
  backupExport: 'backup:export',
  backupRestore: 'backup:restore',
  openLogsFolder: 'app:openLogsFolder',
  appCheckForUpdates: 'app:checkForUpdates',
  appOpenUpdateUrl: 'app:openUpdateUrl',
  appInstallUpdate: 'app:installUpdate',
  appUpdateProgress: 'app:updateProgress',
} as const

export type NativeThemeMode = 'system' | 'light' | 'dark'

export interface WindowChromeState {
  platform: NodeJS.Platform
  isFullScreen: boolean
}

export type RendererRunSyncOptions = Omit<
  RunSyncOptions,
  'onProgress' | 'secretKey' | 'sessionProfileKey'
>

export interface TuckBridge {
  listProviders: () => Promise<Array<ProviderDescriptor>>
  getConfigStatus: () => Promise<KeychainConfigStatus>
  saveProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
    connectionId?: string,
  ) => Promise<void>
  testProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) => Promise<TestCredentialsResult>
  deleteProviderCredentials: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) => Promise<void>
  deleteConnection: (
    connectionId: string,
    deleteData?: boolean,
  ) => Promise<{
    deleted: true
    connectionId: string
    provider: string
    deletedAccounts: number
    deletedTransactions: number
    deletedBatches: number
  }>
  getBrowserSessionStatus: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) => Promise<BrowserSessionStatus>
  resetBrowserSession: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) => Promise<void>
  getBrowserStatus: () => Promise<BrowserStatus>
  pickBrowserExecutable: () => Promise<BrowserStatus>
  resetBrowserExecutable: () => Promise<BrowserStatus>
  fetchSyncPlan: (
    provider?: RawIngestionProvider,
    connectionId?: string,
  ) => Promise<SyncPlanResponse>
  runSync: (options: RendererRunSyncOptions) => Promise<RunSyncResult>
  onSyncProgress: (cb: (event: SyncProgressEvent) => void) => () => void
  getScheduleStatus: () => Promise<ScheduleStatus>
  updateScheduleConfig: (
    patch: Partial<ScheduleConfig>,
  ) => Promise<ScheduleStatus>
  runScheduledSyncNow: () => Promise<ScheduleStatus>
  onScheduleUpdated: (cb: (status: ScheduleStatus) => void) => () => void
  setNativeTheme: (theme: NativeThemeMode) => Promise<void>
  getWindowChromeState: () => Promise<WindowChromeState>
  onFullScreenChanged: (cb: (isFullScreen: boolean) => void) => () => void
  assistantGetStatus: (
    options?: AssistantStatusOptions,
  ) => Promise<AssistantStatus>
  assistantPickBinary: (provider: AgentProvider) => Promise<AssistantStatus>
  assistantResetBinary: (provider: AgentProvider) => Promise<AssistantStatus>
  assistantRunLogin: (provider: AgentProvider) => Promise<AssistantStatus>
  assistantOpenInstallTerminal: (provider: AgentProvider) => Promise<void>
  assistantSendMessage: (input: AssistantSendInput) => Promise<void>
  assistantAbort: (runId: string) => Promise<void>
  assistantDeleteSession: (sessionId: string) => Promise<void>
  onAssistantEvent: (cb: (event: AssistantStreamEvent) => void) => () => void
  mobileSync: (command: MobileCommand) => Promise<MobileStatus>
  relayGetStatus: () => Promise<RelayStatus>
  relaySaveConfig: (input: RelaySaveConfigInput) => Promise<RelayStatus>
  relayClearConfig: () => Promise<RelayStatus>
  relayPublishNow: () => Promise<RelayStatus>
  relayCheckHealth: () => Promise<RelayHealthResult>
  relayDeployCloudflare: (
    input?: RelayDeployInput,
  ) => Promise<RelayDeployResult>
  onRelayDeployProgress: (cb: (step: RelayDeployStep) => void) => () => void
  backupGetInfo: () => Promise<BackupInfo>
  backupExport: () => Promise<BackupExportResult>
  backupRestore: () => Promise<BackupRestoreResult>
  openLogsFolder: () => Promise<void>
  appCheckForUpdates: () => Promise<AppUpdateInfo>
  appOpenUpdateUrl: (url: string) => Promise<void>
  appInstallUpdate: () => Promise<void>
  onAppUpdateProgress: (cb: (progress: AppUpdateProgress) => void) => () => void
}
