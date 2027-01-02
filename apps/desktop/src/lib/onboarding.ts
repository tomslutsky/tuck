import type { CardSettlementDiscrepanciesDto } from '@tuck/backend'
import type { ProviderDescriptor, RawIngestionProvider } from '@tuck/collector'

export const ONBOARDING_ACTIVE_KEY = 'tuck:onboarding-active'
export const ONBOARDING_DISMISSED_KEY = 'tuck:onboarding-dismissed'

export type OnboardingStep = 1 | 2 | 3

export const PRIMARY_BANK_IDS: ReadonlyArray<RawIngestionProvider> = [
  'hapoalim',
  'leumi',
  'discount',
  'mizrahi',
  'oneZero',
  'yahav',
  'beinleumi',
]

export const PRIMARY_CARD_IDS: ReadonlyArray<RawIngestionProvider> = [
  'visaCal',
  'max',
  'isracard',
  'amex',
]

const SUPPORTED_CARD_ISSUERS = new Set<RawIngestionProvider>(PRIMARY_CARD_IDS)

export function readOnboardingActiveStep(): OnboardingStep | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(ONBOARDING_ACTIVE_KEY)
    if (raw === '1' || raw === 'true') return 1
    if (raw === '2') return 2
    if (raw === '3') return 3
    return null
  } catch {
    return null
  }
}

export function setOnboardingActiveStep(step: OnboardingStep) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ONBOARDING_ACTIVE_KEY, String(step))
    window.localStorage.removeItem(ONBOARDING_DISMISSED_KEY)
  } catch {
    // Ignore storage quota/access errors
  }
}

export function clearOnboardingActive() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ONBOARDING_ACTIVE_KEY)
  } catch {
    // Ignore storage quota/access errors
  }
}

export function isOnboardingDismissed() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export function setOnboardingDismissed() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1')
    window.localStorage.removeItem(ONBOARDING_ACTIVE_KEY)
  } catch {
    // Ignore storage quota/access errors
  }
}

export function clearOnboardingDismissed() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ONBOARDING_DISMISSED_KEY)
  } catch {
    // Ignore storage quota/access errors
  }
}

export function selectOrderedProviders(
  providers: ReadonlyArray<ProviderDescriptor>,
  orderedIds: ReadonlyArray<RawIngestionProvider>,
) {
  const byId = new Map(providers.map((p) => [p.id, p] as const))
  const selected: Array<ProviderDescriptor> = []
  for (const id of orderedIds) {
    const descriptor = byId.get(id)
    if (descriptor) selected.push(descriptor)
  }
  return selected
}

export function getOnboardingProviderHint(providerId: RawIngestionProvider) {
  switch (providerId) {
    case 'hapoalim':
      return 'בפעם הראשונה ייפתח חלון דפדפן לאימות SMS חד-פעמי'
    case 'oneZero':
      return 'בסנכרון הראשון יידרש קוד אימות חד-פעמי מאפליקציית וואן זירו'
    default:
      return null
  }
}

export interface DetectedCardSuggestion {
  provider: ProviderDescriptor
  issuerLabel: string
  detectedAmountIls: number
  gapIls: number
  isConnected: boolean
}

export interface OptionalCardOption {
  provider: ProviderDescriptor
  isConnected: boolean
}

/**
 * Splits supported Israeli card providers into:
 * - `detected`: issuers spotted in bank-statement card settlements (sorted by charge amount desc)
 * - `optional`: remaining primary card issuers not yet detected in the bank statement
 */
export function extractCardOnboardingSuggestions({
  discrepancies,
  providers,
  connectedCardProviders,
}: {
  discrepancies: CardSettlementDiscrepanciesDto | undefined
  providers: ReadonlyArray<ProviderDescriptor>
  connectedCardProviders: ReadonlySet<RawIngestionProvider>
}): {
  detected: Array<DetectedCardSuggestion>
  optional: Array<OptionalCardOption>
} {
  const providerById = new Map(providers.map((p) => [p.id, p] as const))
  const detected: Array<DetectedCardSuggestion> = []
  const seen = new Set<RawIngestionProvider>()

  for (const item of discrepancies?.missingIssuers ?? []) {
    if (item.issuer === 'unknown') continue
    const providerId = item.issuer as RawIngestionProvider
    if (!SUPPORTED_CARD_ISSUERS.has(providerId)) continue
    if (seen.has(providerId)) continue
    const descriptor = providerById.get(providerId)
    if (!descriptor) continue
    const detectedAmountIls =
      item.bankDebitsIls > 0 ? item.bankDebitsIls : item.gapIls
    if (detectedAmountIls <= 0) continue

    seen.add(providerId)
    detected.push({
      provider: descriptor,
      issuerLabel: item.issuerLabel,
      detectedAmountIls,
      gapIls: item.gapIls,
      isConnected:
        item.connectedCardAccountCount > 0 ||
        connectedCardProviders.has(providerId),
    })
  }

  detected.sort((a, b) => b.detectedAmountIls - a.detectedAmountIls)

  const optional: Array<OptionalCardOption> = []
  for (const id of PRIMARY_CARD_IDS) {
    if (seen.has(id)) continue
    const descriptor = providerById.get(id)
    if (!descriptor) continue
    optional.push({
      provider: descriptor,
      isConnected: connectedCardProviders.has(id),
    })
  }

  return { detected, optional }
}
