import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { fxRateSnapshots } from './schema.ts'
import type { BackendDatabase } from './db.ts'

const BOI_RATES_URL =
  'https://boi.org.il/PublicApi/GetExchangeRates?asXml=false'
const TRACKED_CURRENCIES = new Set(['USD', 'EUR', 'GBP'])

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

  return {
    storeGlobalBoiRates,
    syncBoiRates,
  }
}

export type FxRatesService = ReturnType<typeof createFxRatesService>
