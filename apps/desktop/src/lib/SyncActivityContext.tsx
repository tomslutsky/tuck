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
import type { ReactNode } from 'react'
import type {
  RawIngestionProvider,
  RunSyncResult,
  SyncProgressEvent,
} from '@famfin/collector'
import type { RendererRunSyncOptions } from '~/types/famfin.d.ts'

export type SyncMode = NonNullable<RendererRunSyncOptions['mode']>

export interface ActivityLogEntry {
  id: string
  timestamp: number
  event: SyncProgressEvent
}

export interface ActiveSync {
  provider: RawIngestionProvider
  mode: SyncMode
  startedAt: number
  stage: SyncProgressEvent['stage'] | null
}

export type SyncOutcome =
  | {
      kind: 'success'
      provider: RawIngestionProvider
      mode: SyncMode
      result: RunSyncResult
      finishedAt: number
    }
  | {
      kind: 'error'
      provider: RawIngestionProvider
      mode: SyncMode
      message: string
      finishedAt: number
    }

const MANUAL_LOGIN_STORAGE_KEY = 'famfin.companion.manualLogin'

function loadManualLoginMap(): Partial<Record<RawIngestionProvider, boolean>> {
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
  triggerSync: (options: RendererRunSyncOptions) => void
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
      setActive((prev) =>
        prev && prev.provider === event.provider
          ? { ...prev, stage: event.stage }
          : prev,
      )
    })
    return unsubscribe
  }, [])

  const syncMutation = useMutation({
    mutationFn: async (options: RendererRunSyncOptions) => {
      return await getBridge().runSync(options)
    },
    onMutate: (variables) => {
      setOutcome(null)
      setActive({
        provider: variables.provider,
        mode: variables.mode ?? 'auto',
        startedAt: Date.now(),
        stage: null,
      })
    },
    onSuccess: (result, variables) => {
      setOutcome({
        kind: 'success',
        provider: result.provider,
        mode: variables.mode ?? 'auto',
        result,
        finishedAt: Date.now(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.browserSession(result.provider),
      })
    },
    onError: (error, variables) => {
      setOutcome({
        kind: 'error',
        provider: variables.provider,
        mode: variables.mode ?? 'auto',
        message:
          error instanceof Error
            ? stripIpcErrorPrefix(error.message)
            : 'אירעה שגיאה לא צפויה.',
        finishedAt: Date.now(),
      })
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
    (options: RendererRunSyncOptions) => {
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

  const value = useMemo<SyncActivityContextValue>(
    () => ({
      logs,
      active,
      outcome,
      isRunning: isPending,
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
      getManualLogin,
      isPending,
      logs,
      outcome,
      setManualLogin,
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
