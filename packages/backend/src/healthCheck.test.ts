import { afterEach, describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  getSetupHealthCheck,
  persistPensionPayload,
  storeGlobalBoiRates,
  storeSymbolPrices,
} from './index.ts'
import type { MaslekaIngestionPayload, RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

describe('Unified Setup & Data Health Check', () => {
  const backends: Array<LocalBackend> = []

  function boot() {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    backends.push(backend)
    return backend
  }

  afterEach(() => {
    while (backends.length > 0) {
      backends.pop()?.close()
    }
  })

  it('returns healthy with no checks on an empty database', () => {
    const backend = boot()
    const res = backend.runQuery(getSetupHealthCheck, {
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    expect(res.status).toBe('healthy')
    expect(res.warningCount).toBe(0)
    expect(res.infoCount).toBe(0)
    expect(res.checks).toEqual([])
  })

  it('returns healthy when bank, card, equity quotes, FX, pension, and categories are all in order', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const bankBatch: RawIngestionPayload = {
      batchId: 'hc-ok-bank-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-12-01',
        scrapedAt: '2026-12-29T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-100001',
          currency: 'ILS',
          balance: 40_000,
          txns: [
            {
              type: 'normal',
              identifier: 'b-1',
              date: '2026-12-10T00:00:00.000Z',
              processedDate: '2026-12-10T00:00:00.000Z',
              originalAmount: -3500,
              originalCurrency: 'ILS',
              chargedAmount: -3500,
              chargedCurrency: 'ILS',
              description: 'מקס איט חיוב אשראי',
              status: 'completed',
            },
          ],
        },
      ],
    }

    const cardBatch: RawIngestionPayload = {
      batchId: 'hc-ok-max-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-15',
        scrapedAt: '2026-12-29T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '4580-1111',
          currency: 'ILS',
          txns: [
            {
              type: 'normal',
              identifier: 'm-1',
              date: '2026-12-02T00:00:00.000Z',
              processedDate: '2026-12-10T00:00:00.000Z',
              originalAmount: -3500,
              originalCurrency: 'ILS',
              chargedAmount: -3500,
              chargedCurrency: 'ILS',
              description: 'שופרסל דיל',
              category: 'מזון וסופר',
              status: 'completed',
            },
          ],
        },
      ],
    }

    await caller.sync.ingestBankBatch(bankBatch)
    await caller.sync.ingestBankBatch(cardBatch)

    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'G-OK-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 100,
      vestedShares: 50,
      unvestedShares: 50,
      soldShares: 0,
      grantPriceCurrency: 'USD',
    })

    backend.runMutation(storeGlobalBoiRates, [
      {
        fromCurrency: 'USD',
        toCurrency: 'ILS',
        rate: 3.65,
        reportDate: '2026-12-29',
      },
    ])
    backend.runMutation(storeSymbolPrices, [
      {
        symbol: 'ACME',
        price: 120,
        currency: 'USD',
        reportDate: '2026-12-29',
      },
    ])

    const pensionPayload: MaslekaIngestionPayload = {
      provider: 'masleka',
      asOfDate: '2026-11-30',
      accounts: [
        {
          accountKey: 'masleka:p-1',
          providerCode: '512065202',
          providerName: 'מגדל',
          productType: 'pension',
          wealthBucket: 'retirement',
          policyNumber: 'P-1001',
          planName: 'מקפת אישית',
          status: 'active',
          asOfDate: '2026-11-30',
          balance: 250_000,
          currency: 'ILS',
          tracks: [],
        },
      ],
    }
    backend.runMutation(persistPensionPayload, {
      payload: pensionPayload,
    })

    // Align `lastSuccessfulSyncAt` to the simulated now so staleness is deterministic
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z')
    backend.backendDb.sqlite
      .prepare('UPDATE normalized_accounts SET last_successful_sync_at = ?')
      .run(nowMs - 2 * 86_400_000)

    const res = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    expect(res.status).toBe('healthy')
    expect(res.warningCount).toBe(0)
    expect(res.checks.every((c) => c.severity === 'ok')).toBe(true)
    expect(res.checks.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        'card_settlement_discrepancy',
        'stale_data_sources',
        'missing_market_prices',
        'uncategorized_backlog',
      ]),
    )
  })

  it('flags unmatched credit card settlements when a spouse or secondary card is missing', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const bankBatch: RawIngestionPayload = {
      batchId: 'hc-card-gap-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-12-01',
        scrapedAt: '2026-12-29T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-200001',
          currency: 'ILS',
          balance: 30_000,
          txns: [
            {
              type: 'normal',
              identifier: 'b-gap-1',
              date: '2026-12-10T00:00:00.000Z',
              processedDate: '2026-12-10T00:00:00.000Z',
              originalAmount: -6400,
              originalCurrency: 'ILS',
              chargedAmount: -6400,
              chargedCurrency: 'ILS',
              description: 'ישראכרט חיוב חודשי',
              status: 'completed',
            },
          ],
        },
      ],
    }

    await caller.sync.ingestBankBatch(bankBatch)

    const res = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    expect(res.status).toBe('attention')
    expect(res.warningCount).toBeGreaterThanOrEqual(1)
    const cardCheck = res.checks.find(
      (c) => c.id === 'card_settlement_discrepancy',
    )
    expect(cardCheck?.severity).toBe('warning')
    expect(cardCheck?.actionPath).toBe('/sources')
    expect(cardCheck?.detail).toContain('ישראכרט')
  })

  it('flags stale bank (>7d), stale IBKR (>14d), and stale Masleka pension (>90d)', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const bankBatch: RawIngestionPayload = {
      batchId: 'hc-stale-bank-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'leumi',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-10T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '10-200-300',
          currency: 'ILS',
          balance: 15_000,
          txns: [],
        },
      ],
    }
    await caller.sync.ingestBankBatch(bankBatch)

    await caller.investments.saveIbkrConnection({
      label: 'IBKR Main',
      flexQueryId: '999999',
      flexToken: 'test-token',
      enabled: true,
    })

    const pensionPayload: MaslekaIngestionPayload = {
      provider: 'masleka',
      asOfDate: '2026-08-01',
      accounts: [
        {
          accountKey: 'masleka:old-1',
          providerCode: '512065202',
          providerName: 'מגדל',
          productType: 'pension',
          wealthBucket: 'retirement',
          policyNumber: 'P-OLD',
          planName: 'מקפת',
          status: 'active',
          asOfDate: '2026-08-01',
          balance: 120_000,
          currency: 'ILS',
          tracks: [],
        },
      ],
    }
    backend.runMutation(persistPensionPayload, {
      payload: pensionPayload,
    })

    const nowMs = Date.parse('2026-12-30T10:00:00.000Z')
    backend.backendDb.sqlite
      .prepare('UPDATE normalized_accounts SET last_successful_sync_at = ?')
      .run(nowMs - 10 * 86_400_000)
    backend.backendDb.sqlite
      .prepare(
        "UPDATE provider_connections SET last_sync_at = ?, last_sync_status = 'ok' WHERE provider = 'ibkr'",
      )
      .run(nowMs - 20 * 86_400_000)

    const res = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    expect(res.status).toBe('attention')
    const staleCheck = res.checks.find((c) => c.id === 'stale_data_sources')
    expect(staleCheck?.severity).toBe('warning')
    expect(staleCheck?.actionPath).toBe('/sources')
    expect(staleCheck?.detail).toContain('בנק לאומי')
    expect(staleCheck?.detail).toContain('Interactive Brokers')
    expect(staleCheck?.detail).toContain('המסלקה הפנסיונית')
  })

  it('flags missing Yahoo equity quotes and missing FX rates', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'G-MISSING-1',
      employerSymbol: 'NVDA',
      grantType: 'rsu',
      totalShares: 80,
      vestedShares: 40,
      unvestedShares: 40,
      soldShares: 0,
      grantPriceCurrency: 'USD',
    })

    const resMissingBoth = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    const marketCheck1 = resMissingBoth.checks.find(
      (c) => c.id === 'missing_market_prices',
    )
    expect(marketCheck1?.severity).toBe('warning')
    expect(marketCheck1?.detail).toContain('NVDA')
    expect(marketCheck1?.detail).toContain('USD')
    expect(marketCheck1?.actionPath).toBe('/investments')

    // Provide FX rate only -> still missing equity quote -> links directly to /equity
    backend.runMutation(storeGlobalBoiRates, [
      {
        fromCurrency: 'USD',
        toCurrency: 'ILS',
        rate: 3.65,
        reportDate: '2026-12-29',
      },
    ])

    const resMissingQuoteOnly = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })
    const marketCheck2 = resMissingQuoteOnly.checks.find(
      (c) => c.id === 'missing_market_prices',
    )
    expect(marketCheck2?.severity).toBe('warning')
    expect(marketCheck2?.detail).toContain('NVDA')
    expect(marketCheck2?.actionPath).toBe('/equity')
  })

  it('flags uncategorized transaction backlog when > 15 non-excluded transactions in last 30 days lack a category', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const txns = Array.from({ length: 17 }, (_, idx) => ({
      type: 'normal' as const,
      identifier: `uncat-${idx + 1}`,
      date: `2026-12-${String((idx % 25) + 1).padStart(2, '0')}T00:00:00.000Z`,
      processedDate: `2026-12-${String((idx % 25) + 1).padStart(2, '0')}T00:00:00.000Z`,
      originalAmount: -(50 + idx),
      originalCurrency: 'ILS',
      chargedAmount: -(50 + idx),
      chargedCurrency: 'ILS',
      description: `עסק לא מזוהה מספר ${idx + 1}`,
      status: 'completed' as const,
    }))

    await caller.sync.ingestBankBatch({
      batchId: 'hc-uncat-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-12-01',
        scrapedAt: '2026-12-30T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-999999',
          currency: 'ILS',
          balance: 20_000,
          txns,
        },
      ],
    })

    const res = await caller.healthCheck.get({
      nowIso: '2026-12-30T10:00:00.000Z',
    })

    expect(res.status).toBe('attention')
    const uncatCheck = res.checks.find((c) => c.id === 'uncategorized_backlog')
    expect(uncatCheck?.severity).toBe('warning')
    expect(uncatCheck?.actionPath).toBe('/transactions')
    expect(uncatCheck?.title).toContain('17')
  })
})
