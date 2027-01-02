import { contextBridge, ipcRenderer } from 'electron'
import { TRPC_IPC_CHANNELS } from './trpcIpc.ts'
import { IPC_CHANNELS } from './ipc.ts'
import type { IpcRendererEvent } from 'electron'
import type {
  TrpcRequestPayload,
  TrpcSubscribePayload,
  TrpcSubscriptionEvent,
} from './trpcIpc.ts'
import type {
  RawIngestionProvider,
  SyncProgressEvent,
} from '@tuck/collector'
import type {
  AgentProvider,
  AppUpdateProgress,
  AssistantSendInput,
  AssistantStatusOptions,
  AssistantStreamEvent,
  TuckBridge,
  NativeThemeMode,
  RelayDeployInput,
  RelayDeployStep,
  RelaySaveConfigInput,
  RendererRunSyncOptions,
  ScheduleConfig,
  ScheduleStatus,
} from './ipc.ts'

const tuckBridge: TuckBridge = {
  listProviders: () => ipcRenderer.invoke(IPC_CHANNELS.listProviders),
  getConfigStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getConfigStatus),
  saveProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
    connectionId?: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.saveProviderCredentials,
      provider,
      credentials,
      connectionId,
    ),
  testProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.testProviderCredentials,
      provider,
      credentials,
    ),
  deleteProviderCredentials: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.deleteProviderCredentials,
      provider,
      connectionId,
    ),
  deleteConnection: (connectionId: string, deleteData?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteConnection, connectionId, deleteData),
  getBrowserSessionStatus: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.getBrowserSessionStatus,
      provider,
      connectionId,
    ),
  resetBrowserSession: (
    provider: RawIngestionProvider,
    connectionId?: string,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.resetBrowserSession,
      provider,
      connectionId,
    ),
  getBrowserStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getBrowserStatus),
  pickBrowserExecutable: () =>
    ipcRenderer.invoke(IPC_CHANNELS.pickBrowserExecutable),
  resetBrowserExecutable: () =>
    ipcRenderer.invoke(IPC_CHANNELS.resetBrowserExecutable),
  fetchSyncPlan: (provider?: RawIngestionProvider, connectionId?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.fetchSyncPlan, provider, connectionId),
  runSync: (options: RendererRunSyncOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.runSync, options),
  onSyncProgress: (cb: (event: SyncProgressEvent) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      progressEvent: SyncProgressEvent,
    ) => {
      cb(progressEvent)
    }
    ipcRenderer.on(IPC_CHANNELS.syncProgress, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.syncProgress, listener)
    }
  },
  getScheduleStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.getScheduleStatus),
  updateScheduleConfig: (patch: Partial<ScheduleConfig>) =>
    ipcRenderer.invoke(IPC_CHANNELS.updateScheduleConfig, patch),
  runScheduledSyncNow: () =>
    ipcRenderer.invoke(IPC_CHANNELS.runScheduledSyncNow),
  onScheduleUpdated: (cb: (status: ScheduleStatus) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      status: ScheduleStatus,
    ) => {
      cb(status)
    }
    ipcRenderer.on(IPC_CHANNELS.scheduleUpdated, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.scheduleUpdated, listener)
    }
  },
  setNativeTheme: (theme: NativeThemeMode) =>
    ipcRenderer.invoke(IPC_CHANNELS.setNativeTheme, theme),
  getWindowChromeState: () =>
    ipcRenderer.invoke(IPC_CHANNELS.getWindowChromeState),
  onFullScreenChanged: (cb: (isFullScreen: boolean) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      isFullScreen: boolean,
    ) => {
      cb(isFullScreen)
    }
    ipcRenderer.on(IPC_CHANNELS.fullScreenChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.fullScreenChanged, listener)
    }
  },
  assistantGetStatus: (options?: AssistantStatusOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantGetStatus, options),
  assistantPickBinary: (provider: AgentProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantPickBinary, provider),
  assistantResetBinary: (provider: AgentProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantResetBinary, provider),
  assistantRunLogin: (provider: AgentProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantRunLogin, provider),
  assistantOpenInstallTerminal: (provider: AgentProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantOpenInstallTerminal, provider),
  assistantSendMessage: (input: AssistantSendInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantSendMessage, input),
  assistantAbort: (runId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantAbort, runId),
  assistantDeleteSession: (sessionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.assistantDeleteSession, sessionId),
  onAssistantEvent: (cb: (event: AssistantStreamEvent) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      assistantEvent: AssistantStreamEvent,
    ) => {
      cb(assistantEvent)
    }
    ipcRenderer.on(IPC_CHANNELS.assistantEvent, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.assistantEvent, listener)
    }
  },
  mobileSync: (command) => ipcRenderer.invoke(IPC_CHANNELS.mobileSync, command),
  relayGetStatus: () => ipcRenderer.invoke(IPC_CHANNELS.relayGetStatus),
  relaySaveConfig: (input: RelaySaveConfigInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.relaySaveConfig, input),
  relayClearConfig: () => ipcRenderer.invoke(IPC_CHANNELS.relayClearConfig),
  relayPublishNow: () => ipcRenderer.invoke(IPC_CHANNELS.relayPublishNow),
  relayCheckHealth: () => ipcRenderer.invoke(IPC_CHANNELS.relayCheckHealth),
  relayDeployCloudflare: (input?: RelayDeployInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.relayDeployCloudflare, input),
  onRelayDeployProgress: (cb: (step: RelayDeployStep) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      step: RelayDeployStep,
    ) => {
      cb(step)
    }
    ipcRenderer.on(IPC_CHANNELS.relayDeployProgress, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.relayDeployProgress, listener)
    }
  },
  backupGetInfo: () => ipcRenderer.invoke(IPC_CHANNELS.backupGetInfo),
  backupExport: () => ipcRenderer.invoke(IPC_CHANNELS.backupExport),
  backupRestore: () => ipcRenderer.invoke(IPC_CHANNELS.backupRestore),
  openLogsFolder: () => ipcRenderer.invoke(IPC_CHANNELS.openLogsFolder),
  appCheckForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.appCheckForUpdates),
  appOpenUpdateUrl: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.appOpenUpdateUrl, url),
  appInstallUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.appInstallUpdate),
  onAppUpdateProgress: (cb: (progress: AppUpdateProgress) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      progress: AppUpdateProgress,
    ) => {
      cb(progress)
    }
    ipcRenderer.on(IPC_CHANNELS.appUpdateProgress, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.appUpdateProgress, listener)
    }
  },
}

contextBridge.exposeInMainWorld('tuck', tuckBridge)
contextBridge.exposeInMainWorld('tuckTrpc', {
  request: (payload: TrpcRequestPayload) =>
    ipcRenderer.invoke(TRPC_IPC_CHANNELS.request, payload),
  subscribe: (payload: TrpcSubscribePayload) => {
    ipcRenderer.send(TRPC_IPC_CHANNELS.subscribe, payload)
  },
  unsubscribe: (id: string) => {
    ipcRenderer.send(TRPC_IPC_CHANNELS.unsubscribe, id)
  },
  onSubscriptionEvent: (cb: (event: TrpcSubscriptionEvent) => void) => {
    const listener = (
      _ipcEvent: IpcRendererEvent,
      payload: TrpcSubscriptionEvent,
    ) => {
      cb(payload)
    }
    ipcRenderer.on(TRPC_IPC_CHANNELS.subscriptionEvent, listener)
    return () => {
      ipcRenderer.removeListener(TRPC_IPC_CHANNELS.subscriptionEvent, listener)
    }
  },
})
