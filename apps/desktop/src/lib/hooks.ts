import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
  providersQueryOptions,
  syncPlanQueryOptions,
} from '~/lib/collectorClient'
import { buildProviderStates } from '~/lib/providers'

/** Connection status from the Keychain, shared by every screen. */
export function useConnection() {
  const bridgeAvailable = isElectronBridgeAvailable()
  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })
  const isConnected = Boolean(
    configQuery.data?.hasIngestToken && configQuery.data?.ingestUrl,
  )
  return { bridgeAvailable, configQuery, isConnected }
}

/** Providers merged with Keychain credentials and the server sync plan. */
export function useProviderStates() {
  const { bridgeAvailable, configQuery, isConnected } = useConnection()
  const { getManualLogin } = useSyncActivity()

  const providersQuery = useQuery({
    ...providersQueryOptions(),
    enabled: bridgeAvailable,
  })
  const syncPlanQuery = useQuery(
    syncPlanQueryOptions(undefined, bridgeAvailable && isConnected),
  )

  const states = useMemo(
    () =>
      buildProviderStates({
        providers: providersQuery.data ?? [],
        config: configQuery.data,
        plans: syncPlanQuery.data?.providers,
        getManualLogin,
      }),
    [
      configQuery.data,
      getManualLogin,
      providersQuery.data,
      syncPlanQuery.data?.providers,
    ],
  )

  return {
    states,
    providersQuery,
    syncPlanQuery,
    configQuery,
    isConnected,
    isLoading: providersQuery.isLoading || configQuery.isLoading,
  }
}
