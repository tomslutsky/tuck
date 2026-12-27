import type {
  ConnectViaBrowserOptions,
  FamFinBridge,
  RendererRunSyncOptions,
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
} from '../../electron/ipc.ts'

export type {
  ConnectViaBrowserOptions,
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
