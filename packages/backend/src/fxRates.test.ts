import { afterEach, describe, expect, it } from 'vitest'
import { createLocalBackend } from './index.ts'
import type { LocalBackend } from './index.ts'

describe('FX Rates & Symbol Prices', () => {
  const openBackends: Array<LocalBackend> = []

  afterEach(() => {
    while (openBackends.length > 0) {
      openBackends.pop()?.close()
    }
  })

  function setup(fetchFn: typeof fetch) {
    const backend = createLocalBackend({
      dbPath: ':memory:',
      fetchFn,
    })
    openBackends.push(backend)
    return { backend, caller: backend.createCaller() }
  }

  describe('syncBoiRates', () => {
    it('parses tracked BOI currencies, divides by unit, and upserts existing rates', async () => {
      let usdRate = 3.64
      const { caller } = setup(async () =>
        new Response(
          JSON.stringify({
            exchangeRates: [
              {
                key: 'USD',
                currentExchangeRate: usdRate,
                unit: 1,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
              {
                key: 'EUR',
                currentExchangeRate: 39.2,
                unit: 10,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
              {
                key: 'GBP',
                currentExchangeRate: 4.58,
                unit: 1,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
              {
                key: 'JPY',
                currentExchangeRate: 2.35,
                unit: 100,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )

      const first = await caller.fx.syncBoiRates()
      expect(first).toEqual({
        ratesUpserted: 3,
        usdIlsRate: 3.64,
        reportDate: '2026-12-20',
      })

      const rates1 = (await caller.investments.getPortfolioOverview()).fxRates
      expect(rates1).toHaveLength(3)
      expect(rates1.find((r) => r.fromCurrency === 'EUR')?.rate).toBeCloseTo(
        3.92,
      )
      expect(rates1.find((r) => r.fromCurrency === 'JPY')).toBeUndefined()

      // Upsert updated USD rate for same reportDate
      usdRate = 3.71
      const second = await caller.fx.syncBoiRates()
      expect(second.usdIlsRate).toBe(3.71)

      const rates2 = (await caller.investments.getPortfolioOverview()).fxRates
      expect(rates2).toHaveLength(3)
      expect(rates2.find((r) => r.fromCurrency === 'USD')?.rate).toBe(3.71)
    })

    it('returns zero upserts when no tracked currencies are present', async () => {
      const { caller } = setup(async () =>
        new Response(
          JSON.stringify({
            exchangeRates: [
              {
                key: 'JPY',
                currentExchangeRate: 2.35,
                unit: 100,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )

      const res = await caller.fx.syncBoiRates()
      expect(res).toEqual({
        ratesUpserted: 0,
        usdIlsRate: null,
        reportDate: null,
      })
    })

    it('throws on HTTP error or invalid BOI payload', async () => {
      const { caller: httpErrorCaller } = setup(
        async () => new Response('Unavailable', { status: 503 }),
      )
      await expect(httpErrorCaller.fx.syncBoiRates()).rejects.toThrow(
        'Bank of Israel FX API returned HTTP 503',
      )

      const { caller: invalidPayloadCaller } = setup(async () =>
        new Response(JSON.stringify({ wrong: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      await expect(invalidPayloadCaller.fx.syncBoiRates()).rejects.toThrow()
    })
  })

  describe('syncSymbolPrices', () => {
    it('fetches quotes for explicit and grant symbols, skips invalid/EMPLOYER symbols, and tolerates per-symbol failures', async () => {
      const requestedUrls: Array<string> = []
      const { caller } = setup(async (url) => {
        const urlStr = String(url)
        requestedUrls.push(urlStr)
        if (urlStr.includes('/AAPL?')) {
          return new Response(
            JSON.stringify({
              chart: {
                result: [
                  {
                    meta: {
                      symbol: 'AAPL',
                      regularMarketPrice: 225.5,
                      currency: 'usd',
                      regularMarketTime: Date.UTC(2026, 11, 20) / 1000,
                    },
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (urlStr.includes('/MSFT?')) {
          return new Response('Rate limited', { status: 429 })
        }
        if (urlStr.includes('/BADJSON?')) {
          return new Response(JSON.stringify({ chart: { result: null } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        throw new Error('Network failure')
      })

      // Seed an equity grant with a real symbol and one with placeholder EMPLOYER
      await caller.investments.upsertEquityGrant({
        grantId: 'G-1',
        employerSymbol: 'AAPL',
        grantType: 'rsu',
        totalShares: 100,
        vestedShares: 50,
        unvestedShares: 50,
        soldShares: 0,
      })
      await caller.investments.upsertEquityGrant({
        grantId: 'G-2',
        employerSymbol: 'EMPLOYER',
        grantType: 'rsu',
        totalShares: 10,
        vestedShares: 0,
        unvestedShares: 10,
        soldShares: 0,
      })

      const res = await caller.fx.syncSymbolPrices({
        symbols: ['MSFT', 'BADJSON', 'NETERR', 'INVALID SYMBOL!!'],
      })

      expect(res.symbolsUpdated).toBe(1)
      expect(res.quotes).toEqual([
        {
          symbol: 'AAPL',
          price: 225.5,
          currency: 'USD',
          reportDate: '2026-12-20',
        },
      ])
      expect(requestedUrls.some((u) => u.includes('EMPLOYER'))).toBe(false)
      expect(requestedUrls.some((u) => u.includes('INVALID'))).toBe(false)

      const overview = await caller.investments.getPortfolioOverview()
      expect(overview.symbolPrices).toEqual([
        {
          symbol: 'AAPL',
          price: 225.5,
          currency: 'USD',
          reportDate: '2026-12-20',
        },
      ])
    })

    it('returns empty result when there are no valid symbols to sync', async () => {
      let called = false
      const { caller } = setup(async () => {
        called = true
        return new Response('{}')
      })

      const res = await caller.fx.syncSymbolPrices({
        symbols: ['EMPLOYER', 'bad sym'],
      })
      expect(res).toEqual({ symbolsUpdated: 0, quotes: [] })
      expect(called).toBe(false)
    })
  })
})
