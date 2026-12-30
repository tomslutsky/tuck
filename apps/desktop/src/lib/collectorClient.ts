import { queryOptions } from '@tanstack/react-query'
import type { RawIngestionProvider } from '@famfin/collector'

export function isElectronBridgeAvailable() {
  return typeof window !== 'undefined' && typeof window.famfin !== 'undefined'
}

export function getBridge() {
  if (!isElectronBridgeAvailable() || !window.famfin) {
    throw new Error(
      'גשר ה־Electron אינו זמין. יש להפעיל את אפליקציית Tuck השולחנית.',
    )
  }
  return window.famfin
}

export const LAST_BACKUP_EXPORT_KEY = 'tuck:lastBackupExportAt'

export const companionKeys = {
  all: ['companion'] as const,
  providers: () => [...companionKeys.all, 'providers'] as const,
  configStatus: () => [...companionKeys.all, 'configStatus'] as const,
  syncPlan: (provider?: RawIngestionProvider) =>
    [...companionKeys.all, 'syncPlan', provider ?? 'all'] as const,
  browserSession: (provider: RawIngestionProvider) =>
    [...companionKeys.all, 'browserSession', provider] as const,
  scheduleStatus: () => [...companionKeys.all, 'scheduleStatus'] as const,
  relayStatus: () => [...companionKeys.all, 'relayStatus'] as const,
  relayHealth: () => [...companionKeys.all, 'relayHealth'] as const,
  backupInfo: () => [...companionKeys.all, 'backupInfo'] as const,
  appUpdate: () => [...companionKeys.all, 'appUpdate'] as const,
}

export function providersQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.providers(),
    queryFn: () => getBridge().listProviders(),
    staleTime: Infinity,
  })
}

export function configStatusQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.configStatus(),
    queryFn: () => getBridge().getConfigStatus(),
  })
}

export function syncPlanQueryOptions(
  provider?: RawIngestionProvider,
  enabled = true,
) {
  return queryOptions({
    queryKey: companionKeys.syncPlan(provider),
    queryFn: () => getBridge().fetchSyncPlan(provider),
    enabled,
    retry: false,
  })
}

export function browserSessionQueryOptions(
  provider: RawIngestionProvider,
  enabled = true,
) {
  return queryOptions({
    queryKey: companionKeys.browserSession(provider),
    queryFn: () => getBridge().getBrowserSessionStatus(provider),
    enabled,
  })
}

export function scheduleStatusQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.scheduleStatus(),
    queryFn: () => getBridge().getScheduleStatus(),
  })
}

export function relayStatusQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.relayStatus(),
    queryFn: () => getBridge().relayGetStatus(),
    staleTime: 1000 * 60 * 5,
    retry: false,
  })
}

export function relayHealthQueryOptions(enabled: boolean) {
  return queryOptions({
    queryKey: companionKeys.relayHealth(),
    queryFn: () => getBridge().relayCheckHealth(),
    enabled,
    staleTime: 1000 * 60 * 5,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function backupInfoQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.backupInfo(),
    queryFn: () => getBridge().backupGetInfo(),
    staleTime: 1000 * 60 * 5,
    retry: false,
  })
}

export function appUpdateQueryOptions() {
  return queryOptions({
    queryKey: companionKeys.appUpdate(),
    queryFn: () => getBridge().appCheckForUpdates(),
    staleTime: 1000 * 60 * 30,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
