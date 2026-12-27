import { getProviderDisplayName } from '~/lib/format'
import type {
  KeychainConfigStatus,
  ProviderDescriptor,
  RawIngestionProvider,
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

export function getProviderKind(provider: RawIngestionProvider): ProviderKind {
  if (CARD_PROVIDERS.has(provider)) return 'card'
  if (CLUB_PROVIDERS.has(provider)) return 'club'
  return 'bank'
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
}): Array<ProviderState> {
  const configured = new Set(config?.configuredProviders ?? [])
  const planByProvider = new Map(
    (plans ?? []).map((plan) => [plan.provider, plan] as const),
  )
  const connected = Boolean(config?.hasIngestToken && config?.ingestUrl)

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
      canSync: connected && (hasCredentials || manualLogin),
    }
  })
}
