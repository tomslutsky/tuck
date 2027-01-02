import { describe, expect, it } from 'vitest'
import {
  PRIMARY_BANK_IDS,
  extractCardOnboardingSuggestions,
  selectOrderedProviders,
} from './onboarding.ts'
import type { CardSettlementDiscrepanciesDto } from '@tuck/backend'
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
})
