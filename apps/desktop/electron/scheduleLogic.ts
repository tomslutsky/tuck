export interface ScheduleConfig {
  enabled: boolean
  /** Local hour of day (0-23), default 8 */
  hour: number
  /** Local minute of hour (0-59), default 0 */
  minute: number
  /** Launch Companion automatically on login */
  openAtLogin: boolean
}

export interface ScheduleRunError {
  provider: string
  message: string
}

export interface ScheduleRunSummary {
  ranAt: number
  totalProviders: number
  succeeded: number
  failed: number
  missedCatchUp: boolean
  errors: Array<ScheduleRunError>
}

export interface ScheduleState {
  lastAttemptAt: number | null
  lastSuccessAt: number | null
  nextScheduledAt: number | null
  isRunning: boolean
  lastSummary: ScheduleRunSummary | null
}

export interface ScheduleStatus {
  config: ScheduleConfig
  state: ScheduleState
}

export interface IsSyncDueInput {
  config: ScheduleConfig
  lastSuccessAt: number | null
  lastAttemptAt: number | null
  nowMs: number
  retryCooldownMs?: number
}

export interface IsSyncDueResult {
  due: boolean
  missedCatchUp: boolean
}

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  enabled: false,
  hour: 8,
  minute: 0,
  openAtLogin: false,
}

export const DEFAULT_RETRY_COOLDOWN_MS = 30 * 60 * 1000
export const CATCH_UP_GRACE_MS = 15 * 60 * 1000

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const rounded = Math.trunc(value)
  if (rounded < min) return min
  if (rounded > max) return max
  return rounded
}

export function normalizeScheduleConfig(
  input: Partial<ScheduleConfig> | null | undefined,
): ScheduleConfig {
  return {
    enabled:
      typeof input?.enabled === 'boolean'
        ? input.enabled
        : DEFAULT_SCHEDULE_CONFIG.enabled,
    hour: clampInt(input?.hour, 0, 23, DEFAULT_SCHEDULE_CONFIG.hour),
    minute: clampInt(input?.minute, 0, 59, DEFAULT_SCHEDULE_CONFIG.minute),
    openAtLogin:
      typeof input?.openAtLogin === 'boolean'
        ? input.openAtLogin
        : DEFAULT_SCHEDULE_CONFIG.openAtLogin,
  }
}

/**
 * Returns the timestamp (ms) of the next daily `hour:minute` slot strictly
 * after `nowMs` in the machine's local time zone.
 */
export function computeNextScheduledAt(
  config: Pick<ScheduleConfig, 'hour' | 'minute'>,
  nowMs: number,
): number {
  const now = new Date(nowMs)
  const todaySlot = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    config.hour,
    config.minute,
    0,
    0,
  )
  if (todaySlot.getTime() > nowMs) {
    return todaySlot.getTime()
  }
  const tomorrowSlot = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    config.hour,
    config.minute,
    0,
    0,
  )
  return tomorrowSlot.getTime()
}

/**
 * Returns the timestamp (ms) of the most recent daily `hour:minute` slot at or
 * before `nowMs` in the machine's local time zone.
 */
export function computeMostRecentSlotAt(
  config: Pick<ScheduleConfig, 'hour' | 'minute'>,
  nowMs: number,
): number {
  const now = new Date(nowMs)
  const todaySlot = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    config.hour,
    config.minute,
    0,
    0,
  )
  if (todaySlot.getTime() <= nowMs) {
    return todaySlot.getTime()
  }
  const yesterdaySlot = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
    config.hour,
    config.minute,
    0,
    0,
  )
  return yesterdaySlot.getTime()
}

/**
 * Determines whether a scheduled daily sync is due right now, and whether
 * running it represents a catch-up for one or more missed scheduled slots.
 */
export function isSyncDue({
  config,
  lastSuccessAt,
  lastAttemptAt,
  nowMs,
  retryCooldownMs = DEFAULT_RETRY_COOLDOWN_MS,
}: IsSyncDueInput): IsSyncDueResult {
  if (!config.enabled) {
    return { due: false, missedCatchUp: false }
  }

  const mostRecentSlotMs = computeMostRecentSlotAt(config, nowMs)

  if (lastSuccessAt !== null && lastSuccessAt >= mostRecentSlotMs) {
    return { due: false, missedCatchUp: false }
  }

  if (
    lastAttemptAt !== null &&
    nowMs >= lastAttemptAt &&
    nowMs - lastAttemptAt < retryCooldownMs
  ) {
    return { due: false, missedCatchUp: false }
  }

  if (lastSuccessAt === null) {
    return { due: true, missedCatchUp: false }
  }

  const mostRecentSlotDate = new Date(mostRecentSlotMs)
  const previousSlotMs = new Date(
    mostRecentSlotDate.getFullYear(),
    mostRecentSlotDate.getMonth(),
    mostRecentSlotDate.getDate() - 1,
    config.hour,
    config.minute,
    0,
    0,
  ).getTime()

  const latePastCurrentSlot = nowMs - mostRecentSlotMs > CATCH_UP_GRACE_MS
  const missedAtLeastOneDay = lastSuccessAt < previousSlotMs

  return {
    due: true,
    missedCatchUp: latePastCurrentSlot || missedAtLeastOneDay,
  }
}
