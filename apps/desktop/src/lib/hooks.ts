import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
  providersQueryOptions,
  syncPlanQueryOptions,
} from '~/lib/collectorClient'
import { buildConnectionStates, buildProviderStates } from '~/lib/providers'
import { useProviderConnections } from '~/lib/trpc'

/** Connection status from the Keychain, shared by every screen. */
export function useConnection() {
  const bridgeAvailable = isElectronBridgeAvailable()
  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })
  const isConnected = bridgeAvailable
  return { bridgeAvailable, configQuery, isConnected }
}

/** First-class provider connections merged with descriptors and per-connection sync plans. */
export function useConnectionStates() {
  const { bridgeAvailable, isConnected } = useConnection()
  const providersQuery = useQuery({
    ...providersQueryOptions(),
    enabled: bridgeAvailable,
  })
  const connectionsQuery = useProviderConnections()
  const syncPlanQuery = useQuery(
    syncPlanQueryOptions(undefined, bridgeAvailable && isConnected),
  )

  const connections = useMemo(
    () =>
      buildConnectionStates({
        connections: connectionsQuery.data ?? [],
        providers: providersQuery.data ?? [],
        connectionPlans: syncPlanQuery.data?.connections,
      }),
    [
      connectionsQuery.data,
      providersQuery.data,
      syncPlanQuery.data?.connections,
    ],
  )

  return {
    connections,
    providers: providersQuery.data ?? [],
    providersQuery,
    connectionsQuery,
    syncPlanQuery,
    isConnected,
    isLoading: providersQuery.isLoading || connectionsQuery.isLoading,
  }
}

/** Providers merged with Keychain credentials and the local sync plan. */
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
