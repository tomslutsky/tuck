import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type {
  RawIngestionProvider,
  RunSyncResult,
  SyncProgressEvent,
} from '@famfin/collector'
import {
  companionKeys,
  getBridge,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'
import type { RendererRunSyncOptions } from '~/types/famfin.d.ts'

export interface ActivityLogEntry {
  id: string
  timestamp: number
  event: SyncProgressEvent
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
  logs: ActivityLogEntry[]
  latestReceipt: RunSyncResult | null
  activeProvider: RawIngestionProvider | null
  activeMode: RendererRunSyncOptions['mode'] | null
  lastError: string | null
  isRunning: boolean
  triggerSync: (options: RendererRunSyncOptions) => void
  clearLogs: () => void
  getManualLogin: (provider: RawIngestionProvider) => boolean
  setManualLogin: (provider: RawIngestionProvider, enabled: boolean) => void
}

const SyncActivityContext = createContext<SyncActivityContextValue | null>(null)

export function SyncActivityProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [logs, setLogs] = useState<ActivityLogEntry[]>([])
  const [latestReceipt, setLatestReceipt] = useState<RunSyncResult | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [activeRequest, setActiveRequest] = useState<{
    provider: RawIngestionProvider
    mode: RendererRunSyncOptions['mode']
  } | null>(null)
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
        ...prev.slice(0, 49),
      ])
    })
    return unsubscribe
  }, [])

  const syncMutation = useMutation({
    mutationFn: async (options: RendererRunSyncOptions) => {
      return await getBridge().runSync(options)
    },
    onMutate: (variables) => {
      setLastError(null)
      setActiveRequest({
        provider: variables.provider,
        mode: variables.mode ?? 'auto',
      })
    },
    onSuccess: (result) => {
      setLatestReceipt(result)
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.browserSession(result.provider),
      })
    },
    onError: (error) => {
      setLastError(
        error instanceof Error ? error.message : 'אירעה שגיאה בעת הרצת הסנכרון.',
      )
    },
    onSettled: () => {
      setActiveRequest(null)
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

  const triggerSync = useCallback(
    (options: RendererRunSyncOptions) => {
      const manualLogin =
        options.manualLogin ??
        (options.mode === 'fixture' ? false : Boolean(manualLoginMap[options.provider]))
      syncMutation.mutate({ ...options, manualLogin })
    },
    [manualLoginMap, syncMutation],
  )

  const clearLogs = useCallback(() => {
    setLogs([])
    setLastError(null)
  }, [])

  const value = useMemo<SyncActivityContextValue>(
    () => ({
      logs,
      latestReceipt,
      activeProvider: activeRequest?.provider ?? null,
      activeMode: activeRequest?.mode ?? null,
      lastError,
      isRunning: syncMutation.isPending,
      triggerSync,
      clearLogs,
      getManualLogin,
      setManualLogin,
    }),
    [
      activeRequest,
      clearLogs,
      getManualLogin,
      lastError,
      latestReceipt,
      logs,
      setManualLogin,
      syncMutation.isPending,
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
