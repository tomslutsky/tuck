import type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AppUpdateInfo,
  AssistantStatus,
  BackupAutoEntry,
  BackupExportResult,
  BackupInfo,
  BackupRestoreResult,
  BackupRestoreSummary,
  BrowserStatus,
  FamFinBridge,
  RelayDeployInput,
  RelayDeployResult,
  RelayDeployStep,
  RelayHealthResult,
  RelaySaveConfigInput,
  RelayStatus,
  RendererRunSyncOptions,
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
} from '../../electron/ipc.ts'

export type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AppUpdateInfo,
  AssistantStatus,
  BackupAutoEntry,
  BackupExportResult,
  BackupInfo,
  BackupRestoreResult,
  BackupRestoreSummary,
  BrowserStatus,
  FamFinBridge,
  RelayDeployInput,
  RelayDeployResult,
  RelayDeployStep,
  RelayHealthResult,
  RelaySaveConfigInput,
  RelayStatus,
  RendererRunSyncOptions,
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
}

declare global {
  interface Window {
    famfin?: FamFinBridge
  }
}
