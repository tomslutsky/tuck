import type {
  CardSettlementDiscrepanciesDto,
  MonthlyCashFlowDto,
  RecurringChargeDto,
  RecurringChargesResultDto,
} from '@tuck/backend'
import type { ProviderDescriptor, RawIngestionProvider } from '@tuck/collector'

export const ONBOARDING_ACTIVE_KEY = 'tuck:onboarding-active'
export const ONBOARDING_DISMISSED_KEY = 'tuck:onboarding-dismissed'
export const ONBOARDING_SKIPPED_KEY = 'tuck:onboarding-skipped'
export const ONBOARDING_CHECKLIST_DISMISSED_KEY =
  'tuck:onboarding-checklist-dismissed'

export type OnboardingStep = 1 | 2 | 3

export function parseOnboardingStep(value: unknown): OnboardingStep | undefined {
  if (value === 1 || value === '1') return 1
  if (value === 2 || value === '2') return 2
  if (value === 3 || value === '3') return 3
  return undefined
}

export const PRIMARY_BANK_IDS: ReadonlyArray<RawIngestionProvider> = [
  'hapoalim',
  'leumi',
  'discount',
  'mizrahi',
  'oneZero',
  'yahav',
  'beinleumi',
  'otsarHahayal',
  'mercantile',
  'massad',
  'union',
  'pagi',
]

export const PRIMARY_CARD_IDS: ReadonlyArray<RawIngestionProvider> = [
  'visaCal',
  'max',
  'isracard',
  'amex',
]

const NON_BANK_PROVIDERS = new Set<RawIngestionProvider>([
  ...PRIMARY_CARD_IDS,
  'behatsdaa',
  'beyahadBishvilha',
])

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

export function getOnboardingActiveStep(): OnboardingStep | null {
  return readOnboardingActiveStep()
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

export function isOnboardingSkipped() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(ONBOARDING_SKIPPED_KEY) === '1'
  } catch {
    return false
  }
}

export function setOnboardingSkipped() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ONBOARDING_SKIPPED_KEY, '1')
    window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1')
    window.localStorage.removeItem(ONBOARDING_ACTIVE_KEY)
  } catch {
    // Ignore storage quota/access errors
  }
}

export function markOnboardingCompleted() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ONBOARDING_ACTIVE_KEY)
    window.localStorage.removeItem(ONBOARDING_SKIPPED_KEY)
    window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1')
  } catch {
    // Ignore storage quota/access errors
  }
}

export function isOnboardingChecklistDismissed() {
  if (typeof window === 'undefined') return false
  try {
    return (
      window.localStorage.getItem(ONBOARDING_CHECKLIST_DISMISSED_KEY) === '1'
    )
  } catch {
    return false
  }
}

export function setOnboardingChecklistDismissed() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ONBOARDING_CHECKLIST_DISMISSED_KEY, '1')
  } catch {
    // Ignore storage quota/access errors
  }
}

export function resolveAutoOnboardingRedirect({
  isFirstRun,
  activeStep,
  dismissed,
}: {
  isFirstRun: boolean
  activeStep: OnboardingStep | null
  dismissed: boolean
}): { shouldRedirect: boolean; step?: OnboardingStep } {
  if (activeStep !== null) {
    return { shouldRedirect: true, step: activeStep }
  }
  if (isFirstRun && !dismissed) {
    return { shouldRedirect: true }
  }
  return { shouldRedirect: false }
}

export type MiniOnboardingChecklistItem =
  | {
      id: 'bank' | 'card'
      label: string
      done: boolean
      to: '/onboarding'
      search: { step: 1 | 2 }
    }
  | {
      id: 'assets'
      label: string
      done: boolean
      to: '/sources'
    }

export function computeMiniOnboardingChecklist({
  skipped,
  checklistDismissed,
  hasBankAccount,
  hasCardAccount,
  hasAssetsOrPension,
}: {
  skipped: boolean
  checklistDismissed: boolean
  hasBankAccount: boolean
  hasCardAccount: boolean
  hasAssetsOrPension: boolean
}) {
  const visible =
    skipped && !checklistDismissed && !(hasBankAccount && hasCardAccount)

  const items: Array<MiniOnboardingChecklistItem> = [
    {
      id: 'bank',
      label: 'חברו בנק ראשון',
      done: hasBankAccount,
      to: '/onboarding',
      search: { step: 1 },
    },
    {
      id: 'card',
      label: 'חברו כרטיס אשראי',
      done: hasCardAccount,
      to: '/onboarding',
      search: { step: 2 },
    },
    {
      id: 'assets',
      label: 'ייבאו מסלקה פנסיונית או הוסיפו נכסים (אופציונלי)',
      done: hasAssetsOrPension,
      to: '/sources',
    },
  ]

  const requiredItems = items.filter((item) => item.id !== 'assets')
  const completedCount = requiredItems.filter((item) => item.done).length

  return {
    visible,
    completedCount,
    totalCount: requiredItems.length,
    items,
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

/**
 * Returns ALL supported bank providers returned by `listProviders()`,
 * ordered with major banks first and any additional banks appended after.
 */
export function selectSupportedBanks(
  providers: ReadonlyArray<ProviderDescriptor>,
) {
  const banks = providers.filter((p) => !NON_BANK_PROVIDERS.has(p.id))
  const ordered = selectOrderedProviders(banks, PRIMARY_BANK_IDS)
  const seen = new Set(ordered.map((p) => p.id))
  for (const bank of banks) {
    if (!seen.has(bank.id)) {
      ordered.push(bank)
      seen.add(bank.id)
    }
  }
  return ordered
}

export function getOnboardingLiveSyncHint(providerId: RawIngestionProvider) {
  switch (providerId) {
    case 'oneZero':
      return 'בפעם הראשונה ייתכן קוד אימות מאפליקציית וואן זירו — ייפתח חלון דפדפן לאימות'
    default:
      return 'בפעם הראשונה ייתכן קוד SMS מהבנק — ייפתח חלון דפדפן לאימות'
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

export type ClientPlatformKind = 'darwin' | 'win32' | 'other'

export function normalizeClientPlatform(
  platform?: string | null,
): ClientPlatformKind {
  if (!platform) return 'other'
  if (platform === 'darwin' || /mac/i.test(platform)) return 'darwin'
  if (platform === 'win32' || /^win/i.test(platform)) return 'win32'
  return 'other'
}

export function detectClientPlatform(): ClientPlatformKind {
  if (typeof window !== 'undefined') {
    const bridgePlatform = (
      window.tuck as { platform?: string } | undefined
    )?.platform
    if (bridgePlatform) return normalizeClientPlatform(bridgePlatform)
  }
  if (typeof navigator !== 'undefined') {
    const navPlatform = navigator.platform || navigator.userAgent
    return normalizeClientPlatform(navPlatform)
  }
  return 'other'
}

export function getOnboardingTrustLine(platform?: string | null) {
  switch (normalizeClientPlatform(platform)) {
    case 'win32':
      return 'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים ב־Windows Credential Manager.'
    case 'darwin':
      return 'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים ב־macOS Keychain.'
    default:
      return 'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים מוצפנים מקומית.'
  }
}

export function formatCardDetectionWindow(windowLabel?: string | null) {
  const trimmed = windowLabel?.trim()
  if (!trimmed || trimmed === '60 ימים אחרונים') {
    return 'ב־60 הימים האחרונים'
  }
  if (trimmed.startsWith('ב')) return trimmed
  return `ב־${trimmed}`
}

export type OnboardingHeadlineInsight =
  | { kind: 'empty' }
  | {
      kind: 'subscriptions'
      count: number
      monthlyTotalIls: number
      annualTotalIls: number
      topCharges: Array<
        Pick<RecurringChargeDto, 'id' | 'displayName' | 'monthlyEquivalentIls'>
      >
      remainingCount: number
    }
  | {
      kind: 'cashflow'
      expensesIls: number
      incomeIls: number
      monthLabel?: string
    }
  | {
      kind: 'accounts'
      accountCount: number
      totalBalanceIls?: number
    }

export function computeOnboardingHeadlineInsight({
  accountCount,
  totalBalanceIls,
  cashflow,
  recurring,
}: {
  accountCount: number
  totalBalanceIls?: number
  cashflow?: MonthlyCashFlowDto
  recurring?: RecurringChargesResultDto
}): OnboardingHeadlineInsight {
  if (accountCount <= 0) {
    return { kind: 'empty' }
  }

  // Strictly filter to active subscriptions — never lump rent/mortgage/fixed bills into "מנויים".
  const activeSubscriptions = (recurring?.items ?? [])
    .filter((item) => item.status === 'active' && item.kind === 'subscription')
    .sort((a, b) => b.monthlyEquivalentIls - a.monthlyEquivalentIls)

  if (activeSubscriptions.length > 0) {
    const count = activeSubscriptions.length
    const summedMonthly = activeSubscriptions.reduce(
      (sum, item) => sum + item.monthlyEquivalentIls,
      0,
    )
    const monthlyTotalIls =
      recurring && recurring.summary.subscriptionsMonthlyIls > 0
        ? recurring.summary.subscriptionsMonthlyIls
        : summedMonthly
    const annualTotalIls = Math.round(monthlyTotalIls * 12)
    return {
      kind: 'subscriptions',
      count,
      monthlyTotalIls,
      annualTotalIls,
      topCharges: activeSubscriptions.slice(0, 3).map((item) => ({
        id: item.id,
        displayName: item.displayName,
        monthlyEquivalentIls: item.monthlyEquivalentIls,
      })),
      remainingCount: Math.max(0, count - 3),
    }
  }

  if (cashflow && cashflow.spending.total > 0) {
    return {
      kind: 'cashflow',
      expensesIls: cashflow.spending.total,
      incomeIls: cashflow.income.actual,
      monthLabel: cashflow.monthLabel,
    }
  }

  return {
    kind: 'accounts',
    accountCount,
    totalBalanceIls,
  }
}
