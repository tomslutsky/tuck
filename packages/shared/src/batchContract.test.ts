import { describe, expect, it } from 'vitest'
import {
  getFamfinBatchJsonSchema,
  maslekaIngestionPayloadSchema,
  parseFamfinBatch,
  providerSlugSchema,
  rawIngestionPayloadSchema,
  resolveDedupStrategy,
} from './index.ts'

describe('providerSlugSchema & relaxed provider enums', () => {
  it('accepts valid lowercase provider slugs and rejects invalid slugs', () => {
    expect(providerSlugSchema.parse('wise')).toBe('wise')
    expect(providerSlugSchema.parse('mercury-bank_2026')).toBe(
      'mercury-bank_2026',
    )
    expect(providerSlugSchema.parse('a')).toBe('a')
    expect(providerSlugSchema.parse('0123456789'.repeat(4) + 'abcdefgh')).toHaveLength(
      48,
    )

    const invalidSlugs = [
      '',
      '-leading-dash',
      '_leading_underscore',
      'UpperCase',
      'has space',
      '../etc',
      'bank!@#',
      'a'.repeat(49),
    ]
    for (const bad of invalidSlugs) {
      expect(() => providerSlugSchema.parse(bad)).toThrow()
    }
  })

  it('keeps built-in camelCase RAW_INGESTION_PROVIDERS valid in rawIngestionPayloadSchema', () => {
    const parsed = rawIngestionPayloadSchema.parse({
      batchId: 'batch-builtin-001',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '5.0.0',
        provider: 'visaCal',
        mode: 'live',
      },
      coverage: {
        startDate: '2026-01-01',
        scrapedAt: '2026-01-15T10:00:00Z',
        combineInstallments: false,
      },
      accounts: [],
    })
    expect(parsed.source.provider).toBe('visaCal')
  })

  it('supports custom provider slugs, custom collectors, and optional connector metadata', () => {
    const parsed = rawIngestionPayloadSchema.parse({
      batchId: 'batch-custom-001',
      source: {
        collector: 'custom-python-script',
        collectorVersion: '0.2.0',
        provider: 'acme_credit',
        mode: 'live',
        accountKind: 'card',
        dedupStrategy: 'movement',
        overlapDays: 21,
        futureMonths: 3,
      },
      coverage: {
        startDate: '2026-02-01',
        scrapedAt: '2026-02-10T12:00:00Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: 'CARD-4444',
          currency: 'ILS',
          accountKind: 'card',
          dedupStrategy: 'movement',
          txns: [],
        },
      ],
    })
    expect(parsed.source.collector).toBe('custom-python-script')
    expect(parsed.source.accountKind).toBe('card')
    expect(parsed.source.overlapDays).toBe(21)
    expect(parsed.accounts[0].dedupStrategy).toBe('movement')

    expect(resolveDedupStrategy('hapoalim')).toBe('movement')
    expect(resolveDedupStrategy('leumi')).toBe('reference')
    expect(resolveDedupStrategy('leumi', 'movement')).toBe('movement')
  })

  it('defaults maslekaIngestionPayloadSchema.provider to masleka and allows custom slugs', () => {
    const defaulted = maslekaIngestionPayloadSchema.parse({
      asOfDate: '2026-03-01',
      accounts: [],
    })
    expect(defaulted.provider).toBe('masleka')

    const custom = maslekaIngestionPayloadSchema.parse({
      provider: 'altshuler_direct',
      asOfDate: '2026-03-01',
      accounts: [],
    })
    expect(custom.provider).toBe('altshuler_direct')
  })
})

describe('famfinBatchSchema (famfin.batch/v1)', () => {
  it('validates bank/v1 batch with a custom provider slug', () => {
    const batch = parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'bank/v1',
      payload: {
        batchId: 'batch-bank-v1-001',
        source: {
          collector: 'csv-bridge',
          collectorVersion: '1.0.0',
          provider: 'revolut_eu',
          mode: 'live',
          accountKind: 'bank',
          dedupStrategy: 'reference',
        },
        coverage: {
          startDate: '2026-01-01',
          scrapedAt: '2026-01-31T20:00:00Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: 'EUR-001',
            currency: 'EUR',
            txns: [
              {
                type: 'normal',
                date: '2026-01-12',
                processedDate: '2026-01-12',
                originalAmount: -42.5,
                originalCurrency: 'EUR',
                chargedAmount: -42.5,
                description: 'Corner Bakery',
                status: 'completed',
              },
            ],
          },
        ],
      },
    })

    expect(batch.kind).toBe('bank/v1')
    if (batch.kind === 'bank/v1') {
      expect(batch.payload.source.provider).toBe('revolut_eu')
      expect(batch.payload.accounts[0].txns).toHaveLength(1)
    }
  })

  it('validates brokerage/v1 batch with a custom provider slug', () => {
    const batch = parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'brokerage/v1',
      payload: {
        provider: 'meitav_trade',
        coverageStart: '2026-01-01',
        coverageEnd: '2026-01-31',
        fxRates: [
          {
            fromCurrency: 'USD',
            toCurrency: 'ILS',
            rate: 3.62,
            reportDate: '2026-01-31',
          },
        ],
        accounts: [
          {
            accountNumber: 'MT-9001',
            baseCurrency: 'ILS',
            cashBalances: [
              {
                currency: 'ILS',
                endingCash: 12500,
                asOfDate: '2026-01-31',
              },
            ],
            positions: [
              {
                symbol: 'VT',
                currency: 'USD',
                quantity: 10,
                marketValue: 1150,
                asOfDate: '2026-01-31',
              },
            ],
            activities: [
              {
                activityType: 'buy',
                date: '2026-01-15',
                symbol: 'VT',
                quantity: 10,
                price: 115,
                amount: -1150,
                currency: 'USD',
                description: 'Buy VT',
              },
            ],
          },
        ],
      },
    })

    expect(batch.kind).toBe('brokerage/v1')
    if (batch.kind === 'brokerage/v1') {
      expect(batch.payload.provider).toBe('meitav_trade')
    }
  })

  it('validates equity/v1 batch with a custom provider slug', () => {
    const batch = parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'equity/v1',
      payload: {
        provider: 'esop_trustee',
        coverageStart: '2026-01-01',
        coverageEnd: '2026-03-31',
        grants: [
          {
            grantId: 'GRANT-2025-A',
            employerSymbol: 'ACME',
            grantType: 'rsu',
            totalShares: 400,
            vestedShares: 100,
            unvestedShares: 300,
            soldShares: 0,
          },
        ],
        tranches: [
          {
            grantId: 'GRANT-2025-A',
            vestDate: '2026-06-01',
            shares: 100,
            status: 'unvested',
          },
        ],
        activities: [],
      },
    })

    expect(batch.kind).toBe('equity/v1')
    if (batch.kind === 'equity/v1') {
      expect(batch.payload.provider).toBe('esop_trustee')
    }
  })

  it('validates pension/v1 batch with default and custom provider slugs', () => {
    const batch = parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'pension/v1',
      payload: {
        asOfDate: '2026-03-01',
        accounts: [
          {
            accountKey: 'masleka:512000:hishtalmut:778899',
            providerCode: '512000',
            providerName: 'Fictional Provident',
            productType: 'hishtalmut',
            wealthBucket: 'locked_medium_term',
            policyNumber: '778899',
            planName: 'General Track',
            status: 'active',
            asOfDate: '2026-03-01',
            balance: 84000,
            tracks: [{ name: 'General', balance: 84000 }],
          },
        ],
      },
    })

    expect(batch.kind).toBe('pension/v1')
    if (batch.kind === 'pension/v1') {
      expect(batch.payload.provider).toBe('masleka')
    }
  })

  it('validates market/v1 batch with defaults for omitted arrays', () => {
    const batch = parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'market/v1',
      payload: {
        provider: 'boi_fx',
        fxRates: [
          {
            fromCurrency: 'USD',
            toCurrency: 'ILS',
            rate: 3.65,
            reportDate: '2026-03-10',
          },
        ],
      },
    })

    expect(batch.kind).toBe('market/v1')
    if (batch.kind === 'market/v1') {
      expect(batch.payload.provider).toBe('boi_fx')
      expect(batch.payload.fxRates).toHaveLength(1)
      expect(batch.payload.symbolPrices).toEqual([])
    }
  })

  it('rejects invalid provider slugs inside batch payloads', () => {
    expect(() =>
      parseFamfinBatch({
        schema: 'famfin.batch/v1',
        kind: 'market/v1',
        payload: {
          provider: 'Invalid Provider!',
          fxRates: [],
          symbolPrices: [],
        },
      }),
    ).toThrow()
  })

  it('exports a valid JSON Schema via getFamfinBatchJsonSchema()', () => {
    const jsonSchema = getFamfinBatchJsonSchema()
    expect(jsonSchema).toBeTypeOf('object')
    const serialized = JSON.stringify(jsonSchema)
    expect(serialized).toContain('famfin.batch/v1')
    expect(serialized).toContain('bank/v1')
    expect(serialized).toContain('brokerage/v1')
    expect(serialized).toContain('equity/v1')
    expect(serialized).toContain('pension/v1')
    expect(serialized).toContain('market/v1')
  })
})
