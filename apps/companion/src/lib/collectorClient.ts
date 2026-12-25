import { queryOptions } from '@tanstack/react-query'
import type { RawIngestionProvider } from '@famfin/collector'
import type { FamFinBridge } from '~/types/famfin.d.ts'

export function isElectronBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.famfin !== 'undefined'
}

export function getBridge(): FamFinBridge {
  if (!isElectronBridgeAvailable() || !window.famfin) {
    throw new Error(
      'גשר ה־Electron אינו זמין. יש להפעיל את האפליקציה דרך Electron Companion.',
    )
  }
  return window.famfin
}

export const companionKeys = {
  all: ['companion'] as const,
  providers: () => [...companionKeys.all, 'providers'] as const,
  configStatus: () => [...companionKeys.all, 'configStatus'] as const,
  syncPlan: (provider?: RawIngestionProvider) =>
    [...companionKeys.all, 'syncPlan', provider ?? 'all'] as const,
  browserSession: (provider: RawIngestionProvider) =>
    [...companionKeys.all, 'browserSession', provider] as const,
  scheduleStatus: () => [...companionKeys.all, 'scheduleStatus'] as const,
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
