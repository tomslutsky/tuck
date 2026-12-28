import type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AssistantStatus,
  BrowserStatus,
  FamFinBridge,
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
  AssistantStatus,
  BrowserStatus,
  FamFinBridge,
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
