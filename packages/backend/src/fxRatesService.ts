import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { equityGrants, fxRateSnapshots } from './schema.ts'
import type { BackendDatabase } from './db.ts'

const BOI_RATES_URL =
  'https://boi.org.il/PublicApi/GetExchangeRates?asXml=false'
const TRACKED_CURRENCIES = new Set(['USD', 'EUR', 'GBP'])

const yahooChartSchema = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({
            symbol: z.string(),
            regularMarketPrice: z.number().positive(),
            currency: z.string().default('USD'),
            regularMarketTime: z.number().optional(),
          }),
        }),
      )
      .nullable()
      .optional(),
  }),
})

const boiResponseSchema = z.object({
  exchangeRates: z.array(
    z.object({
      key: z.string(),
      currentExchangeRate: z.number().positive(),
      unit: z.number().positive(),
      lastUpdate: z.string(),
    }),
  ),
})

export interface SyncBoiRatesResult {
  ratesUpserted: number
  usdIlsRate: number | null
  reportDate: string | null
}

export interface SyncSymbolPricesResult {
  symbolsUpdated: number
  quotes: Array<{ symbol: string; price: number; currency: string; reportDate: string }>
}

export function createFxRatesService(
  backendDb: BackendDatabase,
  fetchFn: typeof fetch = fetch,
) {
  function storeGlobalBoiRates(
    rates: Array<{
      fromCurrency: string
      toCurrency: string
      rate: number
      reportDate: string
    }>,
  ): { ratesUpserted: number } {
    return backendDb.writeTransaction((db) => {
      const now = Date.now()
      let ratesUpserted = 0

      for (const fx of rates) {
        const existing = db
          .select()
          .from(fxRateSnapshots)
          .where(
            and(
              isNull(fxRateSnapshots.householdId),
              eq(fxRateSnapshots.fromCurrency, fx.fromCurrency),
              eq(fxRateSnapshots.toCurrency, fx.toCurrency),
              eq(fxRateSnapshots.reportDate, fx.reportDate),
            ),
          )
          .get()

        if (existing) {
          db.update(fxRateSnapshots)
            .set({ rate: fx.rate, updatedAt: now })
            .where(eq(fxRateSnapshots.id, existing.id))
            .run()
        } else {
          db.insert(fxRateSnapshots)
            .values({
              id: randomUUID(),
              householdId: null,
              provider: 'boi',
              fromCurrency: fx.fromCurrency,
              toCurrency: fx.toCurrency,
              rate: fx.rate,
              reportDate: fx.reportDate,
              updatedAt: now,
            })
            .run()
        }
        ratesUpserted += 1
      }

      return { ratesUpserted }
    })
  }

  async function syncBoiRates(): Promise<SyncBoiRatesResult> {
    const res = await fetchFn(BOI_RATES_URL, {
      headers: { accept: 'application/json' },
    })
    if (!res.ok) {
      throw new Error(`Bank of Israel FX API returned HTTP ${res.status}`)
    }

    const parsed = boiResponseSchema.parse(await res.json())
    const rates = parsed.exchangeRates
      .filter((item) => TRACKED_CURRENCIES.has(item.key))
      .map((item) => ({
        fromCurrency: item.key,
        toCurrency: 'ILS',
        rate: item.currentExchangeRate / item.unit,
        reportDate: item.lastUpdate.slice(0, 10),
      }))

    if (rates.length === 0) {
      return { ratesUpserted: 0, usdIlsRate: null, reportDate: null }
    }

    const stored = storeGlobalBoiRates(rates)
    const usd = rates.find((r) => r.fromCurrency === 'USD')
    return {
      ...stored,
      usdIlsRate: usd?.rate ?? null,
      reportDate: usd?.reportDate ?? null,
    }
  }

  async function syncSymbolPrices(
    explicitSymbols?: Array<string>,
  ): Promise<SyncSymbolPricesResult> {
    const grantRows = backendDb.db
      .select({ symbol: equityGrants.employerSymbol })
      .from(equityGrants)
      .all()
    const symbols = Array.from(
      new Set(
        [
          ...(explicitSymbols ?? []),
          ...grantRows.map((r) => r.symbol.trim().toUpperCase()),
        ].filter((s) => /^[A-Z0-9.-]{1,12}$/.test(s) && s !== 'EMPLOYER'),
      ),
    )

    if (symbols.length === 0) {
      return { symbolsUpdated: 0, quotes: [] }
    }

    const quotes: Array<{
      symbol: string
      price: number
      currency: string
      reportDate: string
    }> = []

    for (const symbol of symbols) {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`
        const res = await fetchFn(url, {
          headers: { accept: 'application/json' },
        })
        if (!res.ok) continue
        const parsed = yahooChartSchema.safeParse(await res.json())
        const meta = parsed.success ? parsed.data.chart.result?.[0]?.meta : undefined
        if (!meta) continue
        const reportDate = meta.regularMarketTime
          ? new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10)
        quotes.push({
          symbol: symbol.toUpperCase(),
          price: meta.regularMarketPrice,
          currency: meta.currency.toUpperCase(),
          reportDate,
        })
      } catch {
        // Skip unreachable symbol without failing the batch.
      }
    }

    if (quotes.length === 0) {
      return { symbolsUpdated: 0, quotes: [] }
    }

    backendDb.writeTransaction((db) => {
      const now = Date.now()
      for (const q of quotes) {
        const existing = db
          .select()
          .from(fxRateSnapshots)
          .where(
            and(
              isNull(fxRateSnapshots.householdId),
              eq(fxRateSnapshots.provider, 'yahoo'),
              eq(fxRateSnapshots.fromCurrency, q.symbol),
              eq(fxRateSnapshots.toCurrency, q.currency),
              eq(fxRateSnapshots.reportDate, q.reportDate),
            ),
          )
          .get()

        if (existing) {
          db.update(fxRateSnapshots)
            .set({ rate: q.price, updatedAt: now })
            .where(eq(fxRateSnapshots.id, existing.id))
            .run()
        } else {
          db.insert(fxRateSnapshots)
            .values({
              id: randomUUID(),
              householdId: null,
              provider: 'yahoo',
              fromCurrency: q.symbol,
              toCurrency: q.currency,
              rate: q.price,
              reportDate: q.reportDate,
              updatedAt: now,
            })
            .run()
        }
      }
    })

    return { symbolsUpdated: quotes.length, quotes }
  }

  return {
    storeGlobalBoiRates,
    syncBoiRates,
    syncSymbolPrices,
  }
}

export type FxRatesService = ReturnType<typeof createFxRatesService>
