import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  companionKeys,
  getBridge,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'
import { stripIpcErrorPrefix } from '~/lib/format'
import { backendKeys } from '~/lib/trpc'
import type { ReactNode } from 'react'
import type {
  RawIngestionProvider,
  RunSyncResult,
  SyncProgressEvent,
} from '@tuck/collector'
import type { RendererRunSyncOptions } from '~/types/tuck.d.ts'

export type SyncMode = NonNullable<RendererRunSyncOptions['mode']>

export interface TriggerSyncOptions extends RendererRunSyncOptions {
  /** Optional display label for status banners (e.g. "כאל · בת זוג"). */
  displayLabel?: string
}

export interface ActivityLogEntry {
  id: string
  timestamp: number
  event: SyncProgressEvent
}

export interface ActiveSync {
  provider: RawIngestionProvider
  connectionId?: string
  displayLabel?: string
  mode: SyncMode
  startedAt: number
  stage: SyncProgressEvent['stage'] | null
}

export type SyncOutcome =
  | {
      kind: 'success'
      provider: RawIngestionProvider
      connectionId?: string
      displayLabel?: string
      mode: SyncMode
      result: RunSyncResult
      finishedAt: number
    }
  | {
      kind: 'error'
      provider: RawIngestionProvider
      connectionId?: string
      displayLabel?: string
      mode: SyncMode
      message: string
      finishedAt: number
    }

const MANUAL_LOGIN_STORAGE_KEY = 'tuck.companion.manualLogin'

function loadManualLoginMap() {
  try {
    const raw = window.localStorage.getItem(MANUAL_LOGIN_STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Partial<Record<RawIngestionProvider, boolean>>
  } catch {
    return {}
  }
}

interface SyncActivityContextValue {
  /** Technical event log, newest first. Shown only in developer tools. */
  logs: Array<ActivityLogEntry>
  active: ActiveSync | null
  outcome: SyncOutcome | null
  isRunning: boolean
  isBannerSuppressed: boolean
  isOnboardingActive: boolean
  suppressGlobalBanner: () => () => void
  enterOnboardingFocus: () => () => void
  triggerSync: (options: TriggerSyncOptions) => void
  dismissOutcome: () => void
  clearLogs: () => void
  getManualLogin: (provider: RawIngestionProvider) => boolean
  setManualLogin: (provider: RawIngestionProvider, enabled: boolean) => void
}

const SyncActivityContext = createContext<SyncActivityContextValue | null>(null)

export function SyncActivityProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [logs, setLogs] = useState<Array<ActivityLogEntry>>([])
  const [active, setActive] = useState<ActiveSync | null>(null)
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null)
  const [suppressCount, setSuppressCount] = useState(0)
  const [onboardingFocusCount, setOnboardingFocusCount] = useState(0)
  const [manualLoginMap, setManualLoginMap] = useState<
    Partial<Record<RawIngestionProvider, boolean>>
  >(() => loadManualLoginMap())

  useEffect(() => {
    if (!isElectronBridgeAvailable()) return
    const unsubscribe = getBridge().onSyncProgress((event) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: Date.now(),
          event,
        },
        ...prev.slice(0, 99),
      ])
      setActive((prev) => {
        if (!prev) return prev
        const matches = prev.connectionId
          ? event.connectionId === prev.connectionId
          : prev.provider === event.provider
        return matches ? { ...prev, stage: event.stage } : prev
      })
    })
    return unsubscribe
  }, [])

  const syncMutation = useMutation({
    mutationFn: async (options: TriggerSyncOptions) => {
      const { displayLabel: _displayLabel, ...bridgeOptions } = options
      return await getBridge().runSync(bridgeOptions)
    },
    onMutate: (variables) => {
      setOutcome(null)
      setActive({
        provider: variables.provider,
        connectionId: variables.connectionId,
        displayLabel: variables.displayLabel,
        mode: variables.mode ?? 'auto',
        startedAt: Date.now(),
        stage: null,
      })
    },
    onSuccess: (result, variables) => {
      setOutcome({
        kind: 'success',
        provider: result.provider,
        connectionId: result.connectionId ?? variables.connectionId,
        displayLabel: variables.displayLabel,
        mode: variables.mode ?? 'auto',
        result,
        finishedAt: Date.now(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.browserSession(
          result.provider,
          result.connectionId ?? variables.connectionId,
        ),
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connections,
      })
      if (variables.connectionId) {
        void queryClient.invalidateQueries({
          queryKey: backendKeys.connection(variables.connectionId),
        })
      }
    },
    onError: (error, variables) => {
      setOutcome({
        kind: 'error',
        provider: variables.provider,
        connectionId: variables.connectionId,
        displayLabel: variables.displayLabel,
        mode: variables.mode ?? 'auto',
        message:
          error instanceof Error
            ? stripIpcErrorPrefix(error.message)
            : 'אירעה שגיאה לא צפויה.',
        finishedAt: Date.now(),
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connections,
      })
      if (variables.connectionId) {
        void queryClient.invalidateQueries({
          queryKey: backendKeys.connection(variables.connectionId),
        })
      }
    },
    onSettled: () => {
      setActive(null)
    },
  })

  const getManualLogin = useCallback(
    (provider: RawIngestionProvider) => Boolean(manualLoginMap[provider]),
    [manualLoginMap],
  )

  const setManualLogin = useCallback(
    (provider: RawIngestionProvider, enabled: boolean) => {
      setManualLoginMap((prev) => {
        const next = { ...prev, [provider]: enabled }
        try {
          window.localStorage.setItem(
            MANUAL_LOGIN_STORAGE_KEY,
            JSON.stringify(next),
          )
        } catch {
          // Ignore storage quota errors
        }
        return next
      })
    },
    [],
  )

  const { mutate, isPending } = syncMutation

  const triggerSync = useCallback(
    (options: TriggerSyncOptions) => {
      const manualLogin =
        options.manualLogin ??
        (options.mode === 'fixture'
          ? false
          : Boolean(manualLoginMap[options.provider]))
      mutate({ ...options, manualLogin })
    },
    [manualLoginMap, mutate],
  )

  const dismissOutcome = useCallback(() => setOutcome(null), [])
  const clearLogs = useCallback(() => setLogs([]), [])
  const suppressGlobalBanner = useCallback(() => {
    setSuppressCount((count) => count + 1)
    return () => {
      setSuppressCount((count) => Math.max(0, count - 1))
    }
  }, [])
  const enterOnboardingFocus = useCallback(() => {
    setOnboardingFocusCount((count) => count + 1)
    return () => {
      setOnboardingFocusCount((count) => Math.max(0, count - 1))
    }
  }, [])

  const value = useMemo<SyncActivityContextValue>(
    () => ({
      logs,
      active,
      outcome,
      isRunning: isPending,
      isBannerSuppressed: suppressCount > 0 || onboardingFocusCount > 0,
      isOnboardingActive: onboardingFocusCount > 0,
      suppressGlobalBanner,
      enterOnboardingFocus,
      triggerSync,
      dismissOutcome,
      clearLogs,
      getManualLogin,
      setManualLogin,
    }),
    [
      active,
      clearLogs,
      dismissOutcome,
      enterOnboardingFocus,
      getManualLogin,
      isPending,
      logs,
      onboardingFocusCount,
      outcome,
      setManualLogin,
      suppressCount,
      suppressGlobalBanner,
      triggerSync,
    ],
  )

  return (
    <SyncActivityContext.Provider value={value}>
      {children}
    </SyncActivityContext.Provider>
  )
}

export function useSyncActivity() {
  const ctx = useContext(SyncActivityContext)
  if (!ctx) {
    throw new Error('useSyncActivity must be used inside SyncActivityProvider')
  }
  return ctx
}
