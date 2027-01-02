import { describe, expect, it } from 'vitest'
import {
  PRIMARY_BANK_IDS,
  computeOnboardingHeadlineInsight,
  extractCardOnboardingSuggestions,
  formatCardDetectionWindow,
  getCredentialVaultText,
  selectOrderedProviders,
} from './onboarding.ts'
import type {
  CardSettlementDiscrepanciesDto,
  MonthlyCashFlowDto,
  RecurringChargesResultDto,
} from '@tuck/backend'
import type { ProviderDescriptor, RawIngestionProvider } from '@tuck/collector'

function makeProvider(id: RawIngestionProvider, name: string): ProviderDescriptor {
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
  makeProvider('discount', 'Discount Bank'),
  makeProvider('visaCal', 'Visa Cal'),
  makeProvider('max', 'Max'),
  makeProvider('isracard', 'Isracard'),
  makeProvider('amex', 'Amex'),
]

describe('onboarding helpers', () => {
  it('filters and orders primary banks strictly from supported providers', () => {
    const ordered = selectOrderedProviders(ALL_PROVIDERS, PRIMARY_BANK_IDS)
    expect(ordered.map((p) => p.id)).toEqual(['hapoalim', 'leumi', 'discount'])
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

    expect(result.detected.map((d) => d.provider.id)).toEqual(['visaCal', 'max'])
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

  it('returns OS-aware credential vault copy for macOS, Windows, and fallback', () => {
    expect(getCredentialVaultText('darwin')).toBe(
      'הסיסמה נשמרת בכספת המוצפנת של המק (macOS Keychain)',
    )
    expect(getCredentialVaultText('win32')).toBe(
      'הסיסמה נשמרת בכספת המוצפנת של Windows (Credential Manager)',
    )
    expect(getCredentialVaultText('linux')).toBe(
      'הסיסמה נשמרת מוצפנת מקומית במחשב שלך',
    )
  })

  it('formats card detection window copy cleanly', () => {
    expect(formatCardDetectionWindow('60 ימים אחרונים')).toBe(
      'ב-60 הימים האחרונים',
    )
    expect(formatCardDetectionWindow(undefined)).toBe('ב-60 הימים האחרונים')
    expect(formatCardDetectionWindow('דצמבר 2026')).toBe('ב־דצמבר 2026')
  })

  it('computes Step 3 headline insight in priority order with honest empty fallback', () => {
    expect(
      computeOnboardingHeadlineInsight({
        accountCount: 0,
      }),
    ).toEqual({ kind: 'empty' })

    const recurring = {
      summary: {
        activeCount: 2,
        subscriptionCount: 2,
        fixedBillCount: 0,
        monthlyTotalIls: 250,
        subscriptionsMonthlyIls: 250,
        fixedBillsMonthlyIls: 0,
        annualTotalIls: 3000,
        priceIncreaseCount: 0,
        dismissedCount: 0,
      },
      items: [
        {
          id: 'r1',
          displayName: 'נטפליקס',
          monthlyEquivalentIls: 70,
          status: 'active',
        },
        {
          id: 'r2',
          displayName: 'חדר כושר',
          monthlyEquivalentIls: 180,
          status: 'active',
        },
      ],
    } as unknown as RecurringChargesResultDto

    const cashflow = {
      monthLabel: 'ינואר 2027',
      income: { actual: 22000 },
      spending: { total: 14500 },
    } as unknown as MonthlyCashFlowDto

    // Priority 1: recurring charges
    const recurringInsight = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42000,
      cashflow,
      recurring,
    })
    expect(recurringInsight).toEqual({
      kind: 'recurring',
      count: 2,
      monthlyTotalIls: 250,
      annualTotalIls: 3000,
      topCharges: [
        { id: 'r2', displayName: 'חדר כושר', monthlyEquivalentIls: 180 },
        { id: 'r1', displayName: 'נטפליקס', monthlyEquivalentIls: 70 },
      ],
    })

    // Priority 2: cashflow when no recurring charges exist
    const cashflowInsight = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42000,
      cashflow,
    })
    expect(cashflowInsight).toEqual({
      kind: 'cashflow',
      expensesIls: 14500,
      incomeIls: 22000,
      monthLabel: 'ינואר 2027',
    })

    // Priority 3: accounts balance fallback
    const accountsInsight = computeOnboardingHeadlineInsight({
      accountCount: 2,
      totalBalanceIls: 42000,
    })
    expect(accountsInsight).toEqual({
      kind: 'accounts',
      accountCount: 2,
      totalBalanceIls: 42000,
    })
  })
})
