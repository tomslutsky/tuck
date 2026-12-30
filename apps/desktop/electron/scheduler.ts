import fs from 'node:fs/promises'
import path from 'node:path'
import { Notification, app, powerMonitor } from 'electron'
import {
  DEFAULT_SCHEDULE_CONFIG,
  computeNextScheduledAt,
  isSyncDue,
  normalizeScheduleConfig,
} from './scheduleLogic.ts'
import type {
  CollectorApi,
  RawIngestionProvider,
  SyncProgressEvent,
} from '@famfin/collector'
import type {
  ScheduleConfig,
  ScheduleRunError,
  ScheduleRunSummary,
  ScheduleStatus,
} from './scheduleLogic.ts'

const SCHEDULE_STATE_FILENAME = 'schedule-state.json'
const STARTUP_CHECK_DELAY_MS = 5_000
const WAKE_CHECK_DELAY_MS = 10_000
const UNLOCK_CHECK_DELAY_MS = 5_000
const PERIODIC_CHECK_INTERVAL_MS = 10 * 60 * 1000

interface PersistedScheduleData {
  config: ScheduleConfig
  lastAttemptAt: number | null
  lastSuccessAt: number | null
  lastSummary: ScheduleRunSummary | null
}

export interface ScheduledConnectionTarget {
  connectionId: string
  provider: RawIngestionProvider
  secretKey: string
  sessionProfileKey?: string
  label?: string
}

export interface CompanionSchedulerOptions {
  getCollector: () => CollectorApi
  getConnectionsToSync?: () => Promise<Array<ScheduledConnectionTarget>>
  onConnectionSyncState?: (
    connectionId: string,
    status: 'running' | 'error',
    lastError?: string,
  ) => void
  onPostBankSync?: () => Promise<void>
  onSyncProgress: (event: SyncProgressEvent) => void
  onScheduleUpdated: (status: ScheduleStatus) => void
}

export interface CompanionScheduler {
  start: () => Promise<void>
  stop: () => void
  getStatus: () => ScheduleStatus
  updateConfig: (patch: Partial<ScheduleConfig>) => Promise<ScheduleStatus>
  runNow: () => Promise<ScheduleStatus>
  runWithSyncLock: <T>(fn: () => Promise<T>) => Promise<T>
  isSyncLocked: () => boolean
}

function getStateFilePath() {
  return path.join(app.getPath('userData'), SCHEDULE_STATE_FILENAME)
}

function parsePersistedData(raw: unknown) {
  if (!raw || typeof raw !== 'object') {
    return {
      config: { ...DEFAULT_SCHEDULE_CONFIG },
      lastAttemptAt: null,
      lastSuccessAt: null,
      lastSummary: null,
    }
  }
  const obj = raw as Record<string, unknown>
  const config = normalizeScheduleConfig(
    obj.config as Partial<ScheduleConfig> | undefined,
  )
  const lastAttemptAt =
    typeof obj.lastAttemptAt === 'number' && Number.isFinite(obj.lastAttemptAt)
      ? obj.lastAttemptAt
      : null
  const lastSuccessAt =
    typeof obj.lastSuccessAt === 'number' && Number.isFinite(obj.lastSuccessAt)
      ? obj.lastSuccessAt
      : null

  let lastSummary: ScheduleRunSummary | null = null
  if (obj.lastSummary && typeof obj.lastSummary === 'object') {
    const s = obj.lastSummary as Record<string, unknown>
    if (
      typeof s.ranAt === 'number' &&
      typeof s.totalProviders === 'number' &&
      typeof s.succeeded === 'number' &&
      typeof s.failed === 'number' &&
      typeof s.missedCatchUp === 'boolean' &&
      Array.isArray(s.errors)
    ) {
      const errors: Array<ScheduleRunError> = s.errors
        .filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object',
        )
        .map((item) => ({
          provider: typeof item.provider === 'string' ? item.provider : 'unknown',
          ...(typeof item.label === 'string' && item.label.trim()
            ? { label: item.label.trim() }
            : {}),
          message: typeof item.message === 'string' ? item.message : 'שגיאה לא צפויה',
        }))
      lastSummary = {
        ranAt: s.ranAt,
        totalProviders: s.totalProviders,
        succeeded: s.succeeded,
        failed: s.failed,
        missedCatchUp: s.missedCatchUp,
        errors,
      }
    }
  }

  return { config, lastAttemptAt, lastSuccessAt, lastSummary }
}

function applyLoginItemSetting(openAtLogin: boolean) {
  try {
    app.setLoginItemSettings({ openAtLogin })
  } catch {
    // In dev mode or unsupported environments, login item registration may fail.
  }
}

function showSummaryNotification(summary: ScheduleRunSummary) {
  if (!Notification.isSupported()) return
  try {
    if (summary.failed > 0) {
      const body =
        summary.succeeded > 0
          ? `${summary.succeeded} מתוך ${summary.totalProviders} ספקים סונכרנו. ${summary.failed} ספקים דורשים בדיקה או אימות.`
          : `הסנכרון היומי לא הושלם (${summary.failed} ספקים). ייתכן שנדרש אימות SMS או חיבור לאינטרנט.`
      new Notification({
        title: 'Tuck · נדרשת תשומת לב בסנכרון',
        body,
      }).show()
      return
    }

    if (summary.missedCatchUp && summary.succeeded > 0) {
      new Notification({
        title: 'Tuck · הושלמו ימים חסרים',
        body: `הסנכרון האוטומטי השלים בהצלחה ${summary.succeeded} ספקים.`,
        silent: true,
      }).show()
    }
  } catch {
    // Notifications are best-effort.
  }
}

export function createCompanionScheduler(
  options: CompanionSchedulerOptions,
) {
  let config: ScheduleConfig = { ...DEFAULT_SCHEDULE_CONFIG }
  let lastAttemptAt: number | null = null
  let lastSuccessAt: number | null = null
  let lastSummary: ScheduleRunSummary | null = null
  let isScheduledRunning = false
  let syncLockActive = false

  let startupTimer: ReturnType<typeof setTimeout> | null = null
  let wakeTimer: ReturnType<typeof setTimeout> | null = null
  let periodicTimer: ReturnType<typeof setInterval> | null = null
  let started = false

  function buildState(nowMs = Date.now()) {
    return {
      lastAttemptAt,
      lastSuccessAt,
      nextScheduledAt: config.enabled
        ? computeNextScheduledAt(config, nowMs)
        : null,
      isRunning: isScheduledRunning,
      lastSummary,
    }
  }

  function getStatus() {
    return {
      config: { ...config },
      state: buildState(),
    }
  }

  function emitUpdated() {
    options.onScheduleUpdated(getStatus())
  }

  async function loadPersisted() {
    try {
      const raw = await fs.readFile(getStateFilePath(), 'utf8')
      const parsed = parsePersistedData(JSON.parse(raw))
      config = parsed.config
      lastAttemptAt = parsed.lastAttemptAt
      lastSuccessAt = parsed.lastSuccessAt
      lastSummary = parsed.lastSummary
    } catch {
      // Missing or unreadable file -> keep defaults.
    }
  }

  async function savePersisted() {
    const payload: PersistedScheduleData = {
      config,
      lastAttemptAt,
      lastSuccessAt,
      lastSummary,
    }
    const targetPath = getStateFilePath()
    const tempPath = `${targetPath}.tmp`
    try {
      await fs.mkdir(path.dirname(targetPath), { recursive: true })
      await fs.writeFile(tempPath, JSON.stringify(payload, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      })
      await fs.rename(tempPath, targetPath)
    } catch {
      // Best-effort persistence.
    }
  }

  async function runWithSyncLock<T>(fn: () => Promise<T>) {
    if (syncLockActive) {
      throw new Error('סנכרון אחר כבר פועל ברקע. המתינו לסיומו ונסו שוב.')
    }
    syncLockActive = true
    try {
      return await fn()
    } finally {
      syncLockActive = false
    }
  }

  async function executeAllProvidersRun(params: {
    missedCatchUp: boolean
    manualTrigger: boolean
  }) {
    return await runWithSyncLock(async () => {
      const collector = options.getCollector()
      const connectionTargets = options.getConnectionsToSync
        ? await options.getConnectionsToSync()
        : null
      const legacyProviders =
        connectionTargets === null
          ? (await collector.getConfigStatus()).configuredProviders
          : []

      const totalTargets =
        connectionTargets !== null
          ? connectionTargets.length
          : legacyProviders.length
      const hasBankProviders = totalTargets > 0

      if (!hasBankProviders && !options.onPostBankSync) {
        if (params.manualTrigger) {
          throw new Error('אין ספקים מוגדרים לסנכרון.')
        }
        return getStatus()
      }

      isScheduledRunning = true
      lastAttemptAt = Date.now()
      await savePersisted()
      emitUpdated()

      let succeeded = 0
      let failed = 0
      const errors: Array<ScheduleRunError> = []

      try {
        if (connectionTargets !== null) {
          for (const target of connectionTargets) {
            options.onConnectionSyncState?.(target.connectionId, 'running')
            try {
              await collector.runSync({
                provider: target.provider,
                connectionId: target.connectionId,
                secretKey: target.secretKey,
                sessionProfileKey: target.sessionProfileKey,
                mode: 'auto',
                manualLogin: false,
                onProgress: (event) => {
                  options.onSyncProgress(event)
                },
              })
              succeeded += 1
            } catch (err) {
              failed += 1
              const message =
                err instanceof Error
                  ? err.message
                  : 'אירעה שגיאה לא צפויה בסנכרון.'
              options.onConnectionSyncState?.(
                target.connectionId,
                'error',
                message,
              )
              errors.push({
                provider: target.provider,
                ...(target.label ? { label: target.label } : {}),
                message,
              })
            }
          }
        } else if (hasBankProviders) {
          for (const provider of legacyProviders) {
            try {
              await collector.runSync({
                provider,
                mode: 'auto',
                manualLogin: false,
                onProgress: (event) => {
                  options.onSyncProgress(event)
                },
              })
              succeeded += 1
            } catch (err) {
              failed += 1
              errors.push({
                provider,
                message:
                  err instanceof Error
                    ? err.message
                    : 'אירעה שגיאה לא צפויה בסנכרון.',
              })
            }
          }
        }

        if (options.onPostBankSync) {
          await options.onPostBankSync().catch(() => {
            // Post-sync FX / IBKR refreshes are best-effort.
          })
        }

        const ranAt = Date.now()
        lastSummary = {
          ranAt,
          totalProviders: totalTargets,
          succeeded,
          failed,
          missedCatchUp: params.missedCatchUp,
          errors,
        }

        if (failed === 0 && (succeeded > 0 || Boolean(options.onPostBankSync))) {
          lastSuccessAt = ranAt
        }

        showSummaryNotification(lastSummary)
      } finally {
        isScheduledRunning = false
        await savePersisted()
        emitUpdated()
      }

      return getStatus()
    })
  }

  async function checkAndRunIfDue() {
    if (syncLockActive) return
    const check = isSyncDue({
      config,
      lastSuccessAt,
      lastAttemptAt,
      nowMs: Date.now(),
    })
    if (!check.due) return
    try {
      await executeAllProvidersRun({
        missedCatchUp: check.missedCatchUp,
        manualTrigger: false,
      })
    } catch {
      // Lock contention or transient error; already handled/recorded.
    }
  }

  function scheduleWakeCheck(delayMs: number) {
    if (wakeTimer) clearTimeout(wakeTimer)
    wakeTimer = setTimeout(() => {
      wakeTimer = null
      void checkAndRunIfDue()
    }, delayMs)
  }

  const handleResume = () => {
    scheduleWakeCheck(WAKE_CHECK_DELAY_MS)
  }

  const handleUnlockScreen = () => {
    scheduleWakeCheck(UNLOCK_CHECK_DELAY_MS)
  }

  async function start() {
    if (started) return
    started = true
    await loadPersisted()
    applyLoginItemSetting(config.openAtLogin)
    emitUpdated()

    startupTimer = setTimeout(() => {
      startupTimer = null
      void checkAndRunIfDue()
    }, STARTUP_CHECK_DELAY_MS)

    periodicTimer = setInterval(() => {
      void checkAndRunIfDue()
    }, PERIODIC_CHECK_INTERVAL_MS)

    powerMonitor.on('resume', handleResume)
    powerMonitor.on('unlock-screen', handleUnlockScreen)
  }

  function stop() {
    if (!started) return
    started = false
    if (startupTimer) {
      clearTimeout(startupTimer)
      startupTimer = null
    }
    if (wakeTimer) {
      clearTimeout(wakeTimer)
      wakeTimer = null
    }
    if (periodicTimer) {
      clearInterval(periodicTimer)
      periodicTimer = null
    }
    powerMonitor.removeListener('resume', handleResume)
    powerMonitor.removeListener('unlock-screen', handleUnlockScreen)
  }

  async function updateConfig(
    patch: Partial<ScheduleConfig>,
  ) {
    const prevOpenAtLogin = config.openAtLogin
    config = normalizeScheduleConfig({
      ...config,
      ...patch,
    })

    if (config.openAtLogin !== prevOpenAtLogin) {
      applyLoginItemSetting(config.openAtLogin)
    }

    await savePersisted()
    emitUpdated()

    if (config.enabled) {
      void checkAndRunIfDue()
    }

    return getStatus()
  }

  async function runNow() {
    return await executeAllProvidersRun({
      missedCatchUp: false,
      manualTrigger: true,
    })
  }

  return {
    start,
    stop,
    getStatus,
    updateConfig,
    runNow,
    runWithSyncLock,
    isSyncLocked: () => syncLockActive,
  }
}
