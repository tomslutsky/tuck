import { describe, expect, it } from 'vitest'
import {
  computeMiniOnboardingChecklist,
  computeOnboardingHeadlineInsight,
  extractCardOnboardingSuggestions,
  formatCardDetectionWindow,
  getOnboardingTrustLine,
  parseOnboardingStep,
  resolveAutoOnboardingRedirect,
  selectSupportedBanks,
} from './onboarding.ts'
import type {
  CardSettlementDiscrepanciesDto,
  MonthlyCashFlowDto,
  RecurringChargesResultDto,
} from '@tuck/backend'
import type { ProviderDescriptor, RawIngestionProvider } from '@tuck/collector'

function makeProvider(
  id: RawIngestionProvider,
  name: string,
): ProviderDescriptor {
  return {
    id,
    name,
    loginFields: ['username', 'password'],
    supportsManualLogin: false,
    supportsPersistentSession: false,
  }
}

const ALL_PROVIDERS: Array<ProviderDescriptor> = [
  makeProvider('leumi', 'Bank Leumi'),
  makeProvider('hapoalim', 'Bank Hapoalim'),
  makeProvider('otsarHahayal', 'Otsar Hahayal'),
  makeProvider('mercantile', 'Mercantile'),
  makeProvider('massad', 'Massad'),
  makeProvider('union', 'Union Bank'),
  makeProvider('pagi', 'Pagi'),
  makeProvider('discount', 'Discount Bank'),
  makeProvider('visaCal', 'Visa Cal'),
  makeProvider('max', 'Max'),
  makeProvider('isracard', 'Isracard'),
  makeProvider('amex', 'Amex'),
  makeProvider('behatsdaa', 'Behatsdaa'),
]

describe('onboarding helpers', () => {
  it('returns all supported banks ordered with major banks first and excludes cards and clubs', () => {
    const banks = selectSupportedBanks(ALL_PROVIDERS)
    expect(banks.map((p) => p.id)).toEqual([
      'hapoalim',
      'leumi',
      'discount',
      'otsarHahayal',
      'mercantile',
      'massad',
      'union',
      'pagi',
    ])
  })

  it('extracts detected card issuers sorted by amount and excludes unknown/unsupported issuers', () => {
    const discrepancies: CardSettlementDiscrepanciesDto = {
      hasDiscrepancy: true,
      windowLabel: '60 ימים אחרונים',
      bankCardDebitsIls: 10_620,
      knownCardSpendIls: 0,
      unmatchedGapIls: 10_620,
      bankSettlementCount: 3,
      missingIssuers: [
        {
          issuer: 'max',
          issuerLabel: 'מקס',
          bankDebitsIls: 3_200,
          knownCardSpendIls: 0,
          gapIls: 3_200,
          connectedCardAccountCount: 0,
          debitCount: 1,
        },
        {
          issuer: 'unknown',
          issuerLabel: 'כרטיס אשראי אחר',
          bankDebitsIls: 1_000,
          knownCardSpendIls: 0,
          gapIls: 1_000,
          connectedCardAccountCount: 0,
          debitCount: 1,
        },
        {
          issuer: 'visaCal',
          issuerLabel: 'כאל',
          bankDebitsIls: 6_420,
          knownCardSpendIls: 0,
          gapIls: 6_420,
          connectedCardAccountCount: 0,
          debitCount: 1,
        },
      ],
    }

    const result = extractCardOnboardingSuggestions({
      discrepancies,
      providers: ALL_PROVIDERS,
      connectedCardProviders: new Set(['max']),
    })

    expect(result.detected.map((d) => d.provider.id)).toEqual([
      'visaCal',
      'max',
    ])
    expect(result.detected[0]).toMatchObject({
      detectedAmountIls: 6_420,
      isConnected: false,
    })
    expect(result.detected[1]).toMatchObject({
      detectedAmountIls: 3_200,
      isConnected: true,
    })
    expect(result.optional.map((o) => o.provider.id)).toEqual([
      'isracard',
      'amex',
    ])
  })

  it('returns all 4 primary cards as optional when no discrepancies exist', () => {
    const result = extractCardOnboardingSuggestions({
      discrepancies: undefined,
      providers: ALL_PROVIDERS,
      connectedCardProviders: new Set(),
    })

    expect(result.detected).toEqual([])
    expect(result.optional.map((o) => o.provider.id)).toEqual([
      'visaCal',
      'max',
      'isracard',
      'amex',
    ])
  })

  it('returns OS-aware trust line copy for macOS, Windows, and fallback', () => {
    expect(getOnboardingTrustLine('darwin')).toBe(
      'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים ב־macOS Keychain.',
    )
    expect(getOnboardingTrustLine('win32')).toBe(
      'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים ב־Windows Credential Manager.',
    )
    expect(getOnboardingTrustLine('linux')).toBe(
      'אין ל־Tuck שרתים. הפרטים עוברים רק בין המחשב שלכם לבנק ונשמרים מוצפנים מקומית.',
    )
  })

  it('formats card detection window copy cleanly with Hebrew maqaf', () => {
    expect(formatCardDetectionWindow('60 ימים אחרונים')).toBe(
      'ב־60 הימים האחרונים',
    )
    expect(formatCardDetectionWindow(undefined)).toBe('ב־60 הימים האחרונים')
    expect(formatCardDetectionWindow('דצמבר 2026')).toBe('ב־דצמבר 2026')
  })

  it('filters Step 3 headline insight strictly to subscriptions, excludes fixed bills, and reports remainingCount', () => {
    expect(
      computeOnboardingHeadlineInsight({
        accountCount: 0,
      }),
    ).toEqual({ kind: 'empty' })

    const cashflow = {
      monthLabel: 'ינואר 2027',
      income: { actual: 22_000 },
      spending: { total: 14_500 },
    } as unknown as MonthlyCashFlowDto

    // Mix of 5 active subscriptions + 1 fixed bill (rent) + 1 cancelled subscription
    const mixedRecurring = {
      summary: {
        activeCount: 6,
        subscriptionCount: 5,
        fixedBillCount: 1,
        monthlyTotalIls: 6_350,
        subscriptionsMonthlyIls: 350,
        fixedBillsMonthlyIls: 6_000,
        annualTotalIls: 76_200,
        priceIncreaseCount: 0,
        dismissedCount: 0,
      },
      items: [
        {
          id: 'rent',
          displayName: 'שכר דירה',
          kind: 'fixed_bill',
          monthlyEquivalentIls: 6_000,
          status: 'active',
        },
        {
          id: 's1',
          displayName: 'נטפליקס',
          kind: 'subscription',
          monthlyEquivalentIls: 70,
          status: 'active',
        },
        {
          id: 's2',
          displayName: 'חדר כושר',
          kind: 'subscription',
          monthlyEquivalentIls: 150,
          status: 'active',
        },
        {
          id: 's3',
          displayName: 'ספוטיפיי',
          kind: 'subscription',
          monthlyEquivalentIls: 30,
          status: 'active',
        },
        {
          id: 's4',
          displayName: 'אייקלאוד',
          kind: 'subscription',
          monthlyEquivalentIls: 40,
          status: 'active',
        },
        {
          id: 's5',
          displayName: 'פרטנר',
          kind: 'subscription',
          monthlyEquivalentIls: 60,
          status: 'active',
        },
        {
          id: 's6',
          displayName: 'מנוי שבוטל',
          kind: 'subscription',
          monthlyEquivalentIls: 99,
          status: 'possibly_cancelled',
        },
      ],
    } as unknown as RecurringChargesResultDto

    // Priority 1: subscriptions ONLY (excludes rent & cancelled), top 3 + remainingCount = 2
    const subInsight = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42_000,
      cashflow,
      recurring: mixedRecurring,
    })
    expect(subInsight).toEqual({
      kind: 'subscriptions',
      count: 5,
      monthlyTotalIls: 350,
      annualTotalIls: 4_200,
      topCharges: [
        { id: 's2', displayName: 'חדר כושר', monthlyEquivalentIls: 150 },
        { id: 's1', displayName: 'נטפליקס', monthlyEquivalentIls: 70 },
        { id: 's5', displayName: 'פרטנר', monthlyEquivalentIls: 60 },
      ],
      remainingCount: 2,
    })

    // Fixed bills ONLY (0 subscriptions) -> must fall back to cashflow, NEVER call rent a subscription
    const fixedBillsOnly = {
      summary: {
        activeCount: 1,
        subscriptionCount: 0,
        fixedBillCount: 1,
        monthlyTotalIls: 6_000,
        subscriptionsMonthlyIls: 0,
        fixedBillsMonthlyIls: 6_000,
        annualTotalIls: 72_000,
        priceIncreaseCount: 0,
        dismissedCount: 0,
      },
      items: [
        {
          id: 'rent',
          displayName: 'שכר דירה',
          kind: 'fixed_bill',
          monthlyEquivalentIls: 6_000,
          status: 'active',
        },
      ],
    } as unknown as RecurringChargesResultDto

    const cashflowFallback = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42_000,
      cashflow,
      recurring: fixedBillsOnly,
    })
    expect(cashflowFallback).toEqual({
      kind: 'cashflow',
      expensesIls: 14_500,
      incomeIls: 22_000,
      monthLabel: 'ינואר 2027',
    })

    // Priority 3: accounts balance fallback when no subscriptions and no cashflow spending
    const accountsInsight = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42_000,
      recurring: fixedBillsOnly,
    })
    expect(accountsInsight).toEqual({
      kind: 'accounts',
      accountCount: 2,
      totalBalanceIls: 42_000,
    })
  })

  it('parses valid onboarding step search params and rejects invalid values', () => {
    expect(parseOnboardingStep(1)).toBe(1)
    expect(parseOnboardingStep('2')).toBe(2)
    expect(parseOnboardingStep(3)).toBe(3)
    expect(parseOnboardingStep('3')).toBe(3)
    expect(parseOnboardingStep(0)).toBeUndefined()
    expect(parseOnboardingStep(4)).toBeUndefined()
    expect(parseOnboardingStep('foo')).toBeUndefined()
    expect(parseOnboardingStep(undefined)).toBeUndefined()
  })

  it('resolves first-run and mid-wizard auto-redirect without redirecting existing users', () => {
    // Brand-new user -> redirect to /onboarding
    expect(
      resolveAutoOnboardingRedirect({
        isFirstRun: true,
        activeStep: null,
        dismissed: false,
      }),
    ).toEqual({ shouldRedirect: true })

    // Mid-wizard user (even after bank synced so isFirstRun is false) -> keep on active step
    expect(
      resolveAutoOnboardingRedirect({
        isFirstRun: false,
        activeStep: 2,
        dismissed: false,
      }),
    ).toEqual({ shouldRedirect: true, step: 2 })

    // Skipped / dismissed first-run user -> stay on /
    expect(
      resolveAutoOnboardingRedirect({
        isFirstRun: true,
        activeStep: null,
        dismissed: true,
      }),
    ).toEqual({ shouldRedirect: false })

    // Existing user with data -> never redirect
    expect(
      resolveAutoOnboardingRedirect({
        isFirstRun: false,
        activeStep: null,
        dismissed: false,
      }),
    ).toEqual({ shouldRedirect: false })
  })

  it('computes compact mini-onboarding checklist visibility and live completion state', () => {
    // Skipped user with 0 accounts -> visible, 0/3 done
    const skippedEmpty = computeMiniOnboardingChecklist({
      skipped: true,
      checklistDismissed: false,
      hasBankAccount: false,
      hasCardAccount: false,
      hasAssetsOrPension: false,
    })
    expect(skippedEmpty.visible).toBe(true)
    expect(skippedEmpty.completedCount).toBe(0)
    expect(skippedEmpty.items.map((i) => ({ id: i.id, done: i.done }))).toEqual(
      [
        { id: 'bank', done: false },
        { id: 'card', done: false },
        { id: 'assets', done: false },
      ],
    )

    // Skipped user with bank connected but no card yet -> still visible, 1/3 done
    const bankOnly = computeMiniOnboardingChecklist({
      skipped: true,
      checklistDismissed: false,
      hasBankAccount: true,
      hasCardAccount: false,
      hasAssetsOrPension: false,
    })
    expect(bankOnly.visible).toBe(true)
    expect(bankOnly.completedCount).toBe(1)
    expect(bankOnly.items[0]?.done).toBe(true)
    expect(bankOnly.items[1]?.done).toBe(false)

    // Automatically hides once both bank AND card are connected
    const bothConnected = computeMiniOnboardingChecklist({
      skipped: true,
      checklistDismissed: false,
      hasBankAccount: true,
      hasCardAccount: true,
      hasAssetsOrPension: false,
    })
    expect(bothConnected.visible).toBe(false)

    // Permanently hides when user dismissed the checklist
    const dismissed = computeMiniOnboardingChecklist({
      skipped: true,
      checklistDismissed: true,
      hasBankAccount: false,
      hasCardAccount: false,
      hasAssetsOrPension: false,
    })
    expect(dismissed.visible).toBe(false)

    // Never shows to existing users who did not skip onboarding
    const existingUser = computeMiniOnboardingChecklist({
      skipped: false,
      checklistDismissed: false,
      hasBankAccount: true,
      hasCardAccount: false,
      hasAssetsOrPension: true,
    })
    expect(existingUser.visible).toBe(false)
  })
})
