import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type {
  RawIngestionProvider,
  SyncProgressEvent,
} from '@famfin/collector'
import { IPC_CHANNELS } from './ipc.ts'
import type { FamFinBridge, RendererRunSyncOptions } from './ipc.ts'

const famfinBridge: FamFinBridge = {
  listProviders: () => ipcRenderer.invoke(IPC_CHANNELS.listProviders),
  getConfigStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getConfigStatus),
  saveIngestConfig: (config: { token: string; url: string }) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveIngestConfig, config),
  deleteIngestConfig: () =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteIngestConfig),
  saveProviderCredentials: (
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.saveProviderCredentials,
      provider,
      credentials,
    ),
  deleteProviderCredentials: (provider: RawIngestionProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteProviderCredentials, provider),
  getBrowserSessionStatus: (provider: RawIngestionProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.getBrowserSessionStatus, provider),
  resetBrowserSession: (provider: RawIngestionProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.resetBrowserSession, provider),
  fetchSyncPlan: (provider?: RawIngestionProvider) =>
    ipcRenderer.invoke(IPC_CHANNELS.fetchSyncPlan, provider),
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
}

contextBridge.exposeInMainWorld('famfin', famfinBridge)
