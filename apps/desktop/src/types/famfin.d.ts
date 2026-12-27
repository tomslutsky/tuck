import type {
  FamFinBridge,
  RendererRunSyncOptions,
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleState,
  ScheduleStatus,
} from '../../electron/ipc.ts'

export type {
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
