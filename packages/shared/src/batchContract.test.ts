import { describe, expect, it } from 'vitest'
import {
  getTuckBatchJsonSchema,
  maslekaIngestionPayloadSchema,
  parseTuckBatch,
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

describe('tuckBatchSchema (tuck.batch/v1)', () => {
  it('rejects invalid provider slugs inside batch payloads', () => {
    expect(() =>
      parseTuckBatch({
        schema: 'tuck.batch/v1',
        kind: 'market/v1',
        payload: {
          provider: 'Invalid Provider!',
          fxRates: [],
          symbolPrices: [],
        },
      }),
    ).toThrow()
  })

  it('exports a valid JSON Schema via getTuckBatchJsonSchema()', () => {
    const jsonSchema = getTuckBatchJsonSchema()
    expect(jsonSchema).toBeTypeOf('object')
    const serialized = JSON.stringify(jsonSchema)
    expect(serialized).toContain('tuck.batch/v1')
    expect(serialized).toContain('bank/v1')
    expect(serialized).toContain('brokerage/v1')
    expect(serialized).toContain('equity/v1')
    expect(serialized).toContain('pension/v1')
    expect(serialized).toContain('market/v1')
  })
})
