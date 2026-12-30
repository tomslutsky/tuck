import { getProviderDisplayName } from '~/lib/format'
import type { ProviderConnectionDto } from '@famfin/backend'
import type {
  KeychainConfigStatus,
  ProviderDescriptor,
  RawIngestionProvider,
  SyncPlanConnectionStatus,
  SyncPlanProviderStatus,
} from '@famfin/collector'

export type ProviderKind = 'bank' | 'card' | 'club'

const CARD_PROVIDERS = new Set<RawIngestionProvider>([
  'isracard',
  'amex',
  'visaCal',
  'max',
])

const CLUB_PROVIDERS = new Set<RawIngestionProvider>([
  'behatsdaa',
  'beyahadBishvilha',
])

export const FEATURED_PROVIDER: RawIngestionProvider = 'hapoalim'

export function getProviderKind(provider: RawIngestionProvider) {
  if (CARD_PROVIDERS.has(provider)) return 'card' as const
  if (CLUB_PROVIDERS.has(provider)) return 'club' as const
  return 'bank' as const
}

export const PROVIDER_KIND_LABELS: Record<ProviderKind, string> = {
  bank: 'בנקים',
  card: 'כרטיסי אשראי',
  club: 'מועדונים והטבות',
}

export function hasSyncHistory(plan: SyncPlanProviderStatus | undefined) {
  return Boolean(plan && (plan.lastSuccessfulSyncAt || plan.batchCount > 0))
}

export interface ProviderState {
  provider: ProviderDescriptor
  displayName: string
  kind: ProviderKind
  plan: SyncPlanProviderStatus | undefined
  hasCredentials: boolean
  manualLogin: boolean
  /** Saved credentials, manual login enabled, or prior sync history. */
  isActive: boolean
  /** Can a real (non-fixture) sync be launched right now. */
  canSync: boolean
}

export interface ConnectionState {
  connection: ProviderConnectionDto
  provider: ProviderDescriptor
  /** Disambiguated display name (e.g. "כאל · בת זוג" when label is set or >1 login). */
  displayName: string
  baseProviderName: string
  kind: ProviderKind
  plan: SyncPlanConnectionStatus | undefined
  hasCredentials: boolean
  manualLogin: boolean
  enabled: boolean
  /** Can a real (non-fixture) sync be launched right now. */
  canSync: boolean
}

export function formatConnectionDisplayName(
  providerId: RawIngestionProvider,
  providerName: string | undefined,
  label: string,
  indexForProvider: number,
  totalForProvider: number,
) {
  const base = getProviderDisplayName(providerId, providerName)
  const trimmed = label.trim()
  if (trimmed) {
    return `${base} · ${trimmed}`
  }
  if (totalForProvider > 1) {
    return `${base} #${indexForProvider + 1}`
  }
  return base
}

export function buildConnectionStates({
  connections,
  providers,
  connectionPlans,
}: {
  connections: Array<ProviderConnectionDto>
  providers: Array<ProviderDescriptor>
  connectionPlans: Array<SyncPlanConnectionStatus> | undefined
}): Array<ConnectionState> {
  const descriptorById = new Map(providers.map((p) => [p.id, p] as const))
  const planByConnId = new Map(
    (connectionPlans ?? []).map((p) => [p.connectionId, p] as const),
  )

  const bankConns = connections.filter((c) => c.provider !== 'ibkr')
  const countByProvider = new Map<string, number>()
  for (const conn of bankConns) {
    countByProvider.set(
      conn.provider,
      (countByProvider.get(conn.provider) ?? 0) + 1,
    )
  }

  const seenByProvider = new Map<string, number>()
  const result: Array<ConnectionState> = []
  for (const conn of bankConns) {
    const providerId = conn.provider as RawIngestionProvider
    const descriptor = descriptorById.get(providerId)
    if (!descriptor) continue
    const idx = seenByProvider.get(conn.provider) ?? 0
    seenByProvider.set(conn.provider, idx + 1)
    const total = countByProvider.get(conn.provider) ?? 1

    const manualLogin = descriptor.supportsManualLogin
      ? conn.manualLogin
      : false

    result.push({
      connection: conn,
      provider: descriptor,
      baseProviderName: getProviderDisplayName(providerId, descriptor.name),
      displayName: formatConnectionDisplayName(
        providerId,
        descriptor.name,
        conn.label,
        idx,
        total,
      ),
      kind: getProviderKind(providerId),
      plan: planByConnId.get(conn.id),
      hasCredentials: conn.hasCredentials,
      manualLogin,
      enabled: conn.enabled,
      canSync: conn.enabled && (conn.hasCredentials || manualLogin),
    })
  }
  return result
}

export function buildProviderStates({
  providers,
  config,
  plans,
  getManualLogin,
}: {
  providers: Array<ProviderDescriptor>
  config: KeychainConfigStatus | undefined
  plans: Array<SyncPlanProviderStatus> | undefined
  getManualLogin: (provider: RawIngestionProvider) => boolean
}) {
  const configured = new Set(config?.configuredProviders ?? [])
  const planByProvider = new Map(
    (plans ?? []).map((plan) => [plan.provider, plan] as const),
  )

  return providers.map((provider) => {
    const plan = planByProvider.get(provider.id)
    const hasCredentials = configured.has(provider.id)
    const manualLogin = provider.supportsManualLogin
      ? getManualLogin(provider.id)
      : false
    return {
      provider,
      displayName: getProviderDisplayName(provider.id, provider.name),
      kind: getProviderKind(provider.id),
      plan,
      hasCredentials,
      manualLogin,
      isActive: hasCredentials || manualLogin || hasSyncHistory(plan),
      canSync: hasCredentials || manualLogin,
    }
  })
}
