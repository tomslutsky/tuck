import { randomUUID } from 'node:crypto'
import { normalizeProviderCurrency } from '@famfin/shared'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { equityGrants, fxRateSnapshots } from './schema.ts'
import { defineAction, defineMutation, defineQuery } from './server.ts'
import type { ReadOnlyDrizzleDb } from './server.ts'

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

export interface BoiRateQuote {
  fromCurrency: string
  toCurrency: string
  rate: number
  reportDate: string
}

export interface SymbolPriceQuote {
  symbol: string
  price: number
  currency: string
  reportDate: string
}

export interface SyncBoiRatesResult {
  ratesUpserted: number
  usdIlsRate: number | null
  reportDate: string | null
}

export interface SyncSymbolPricesResult {
  symbolsUpdated: number
  quotes: Array<SymbolPriceQuote>
}

export interface FxRateEntry {
  rate: number
  asOfDate: string
}

export interface SymbolPriceEntry {
  price: number
  currency: string
  reportDate: string
}

/**
 * Loads the household's and global FX rates (excluding Yahoo equity quotes) plus
 * latest Yahoo symbol prices, ordered newest-first. Supports both direct (`X -> ILS`)
 * and inverse (`ILS -> X`) FX quotes.
 */
export function loadFxAndSymbolQuotes(
  db: ReadOnlyDrizzleDb,
  householdId: string,
  asOfDate: string,
) {
  const householdFx = db
    .select()
    .from(fxRateSnapshots)
    .where(eq(fxRateSnapshots.householdId, householdId))
    .orderBy(desc(fxRateSnapshots.reportDate), desc(fxRateSnapshots.updatedAt))
    .all()
  const globalFx = db
    .select()
    .from(fxRateSnapshots)
    .where(isNull(fxRateSnapshots.householdId))
    .orderBy(desc(fxRateSnapshots.reportDate), desc(fxRateSnapshots.updatedAt))
    .all()

  const allFx = [...householdFx, ...globalFx].sort((a, b) => {
    const byDate = b.reportDate.localeCompare(a.reportDate)
    if (byDate !== 0) return byDate
    return b.updatedAt - a.updatedAt
  })

  const fxRatesToIls: Record<string, FxRateEntry> = {
    ILS: { rate: 1, asOfDate },
  }
  const symbolPrices = new Map<string, SymbolPriceEntry>()

  for (const row of allFx) {
    if (row.provider === 'yahoo') {
      const sym = row.fromCurrency.toUpperCase()
      if (!symbolPrices.has(sym) && row.rate > 0) {
        symbolPrices.set(sym, {
          price: row.rate,
          currency: normalizeProviderCurrency(row.toCurrency),
          reportDate: row.reportDate,
        })
      }
      continue
    }
    if (row.rate <= 0) continue
    const from = normalizeProviderCurrency(row.fromCurrency)
    const to = normalizeProviderCurrency(row.toCurrency)
    if (to === 'ILS' && !(from in fxRatesToIls)) {
      fxRatesToIls[from] = { rate: row.rate, asOfDate: row.reportDate }
    } else if (from === 'ILS' && !(to in fxRatesToIls)) {
      fxRatesToIls[to] = { rate: 1 / row.rate, asOfDate: row.reportDate }
    }
  }

  return { fxRatesToIls, symbolPrices }
}

/**
 * Converts an amount from `fromCurrency` into `toCurrency` using the shared
 * `fxRatesToIls` table. Returns `null` (and records missing currency codes) if
 * an intermediate FX rate is unavailable.
 */
export function convertCurrency(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  fxRatesToIls: Record<string, FxRateEntry>,
  missingCurrencies?: Set<string>,
) {
  const from = normalizeProviderCurrency(fromCurrency)
  const to = normalizeProviderCurrency(toCurrency)
  if (from === to) return amount

  let amountInIls: number
  if (from === 'ILS') {
    amountInIls = amount
  } else {
    const fromQuote = fxRatesToIls[from]
    if (!fromQuote || fromQuote.rate <= 0) {
      missingCurrencies?.add(from)
      return null
    }
    amountInIls = amount * fromQuote.rate
  }

  if (to === 'ILS') return amountInIls

  const toQuote = fxRatesToIls[to]
  if (!toQuote || toQuote.rate <= 0) {
    missingCurrencies?.add(to)
    return null
  }
  return amountInIls / toQuote.rate
}

export function convertToIls(
  amount: number,
  currency: string | null | undefined,
  fxRatesToIls: Record<string, FxRateEntry>,
  missingCurrencies?: Set<string>,
) {
  return convertCurrency(amount, currency, 'ILS', fxRatesToIls, missingCurrencies)
}

export const listTrackedSymbols = defineQuery(
  (ctx, input?: { explicitSymbols?: Array<string> }) => {
    const grantRows = ctx.db
      .select({ symbol: equityGrants.employerSymbol })
      .from(equityGrants)
      .where(eq(equityGrants.householdId, ctx.householdId))
      .all()

    return Array.from(
      new Set(
        [
          ...(input?.explicitSymbols ?? []),
          ...grantRows.map((r) => r.symbol.trim().toUpperCase()),
        ].filter((s) => /^[A-Z0-9.-]{1,12}$/.test(s) && s !== 'EMPLOYER'),
      ),
    )
  },
)

export const fetchBoiRates = defineAction(
  async (ctx) => {
    const res = await ctx.fetch(BOI_RATES_URL, {
      headers: { accept: 'application/json' },
    })
    if (!res.ok) {
      throw new Error(`Bank of Israel FX API returned HTTP ${res.status}`)
    }

    const parsed = boiResponseSchema.parse(await res.json())
    return parsed.exchangeRates
      .filter((item) => TRACKED_CURRENCIES.has(item.key))
      .map((item) => ({
        fromCurrency: item.key,
        toCurrency: 'ILS',
        rate: item.currentExchangeRate / item.unit,
        reportDate: item.lastUpdate.slice(0, 10),
      }))
  },
)

export const fetchYahooSymbolPrices = defineAction(
  async (
    ctx,
    input: { symbols: Array<string> },
  ) => {
    const quotes: Array<SymbolPriceQuote> = []

    for (const symbol of input.symbols) {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`
        const res = await ctx.fetch(url, {
          headers: { accept: 'application/json' },
        })
        if (!res.ok) continue
        const parsed = yahooChartSchema.safeParse(await res.json())
        const meta = parsed.success
          ? parsed.data.chart.result?.[0]?.meta
          : undefined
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

    return quotes
  },
)

export const storeGlobalBoiRates = defineMutation(
  (ctx, rates: Array<BoiRateQuote>) => {
    const now = Date.now()
    let ratesUpserted = 0

    for (const fx of rates) {
      const existing = ctx.db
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
        ctx.db
          .update(fxRateSnapshots)
          .set({ rate: fx.rate, updatedAt: now })
          .where(eq(fxRateSnapshots.id, existing.id))
          .run()
      } else {
        ctx.db
          .insert(fxRateSnapshots)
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
  },
)

export const storeSymbolPrices = defineMutation(
  (ctx, quotes: Array<SymbolPriceQuote>) => {
    const now = Date.now()

    for (const q of quotes) {
      const existing = ctx.db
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
        ctx.db
          .update(fxRateSnapshots)
          .set({ rate: q.price, updatedAt: now })
          .where(eq(fxRateSnapshots.id, existing.id))
          .run()
      } else {
        ctx.db
          .insert(fxRateSnapshots)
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

    return { symbolsUpdated: quotes.length }
  },
)
