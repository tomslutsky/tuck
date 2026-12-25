import { v } from 'convex/values'
import { z } from 'zod'
import { internal } from './_generated/api'
import { internalAction, internalMutation } from './_generated/server'

const BOI_RATES_URL = 'https://boi.org.il/PublicApi/GetExchangeRates?asXml=false'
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

export const storeGlobalBoiRates = internalMutation({
  args: {
    rates: v.array(
      v.object({
        fromCurrency: v.string(),
        toCurrency: v.string(),
        rate: v.number(),
        reportDate: v.string(),
      }),
    ),
  },
  returns: v.object({
    ratesUpserted: v.number(),
  }),
  handler: async (ctx, args) => {
    const now = Date.now()
    let ratesUpserted = 0

    for (const fx of args.rates) {
      const existing = await ctx.db
        .query('fxRateSnapshots')
        .withIndex('by_householdId_pair_date', (q) =>
          q
            .eq('householdId', undefined)
            .eq('fromCurrency', fx.fromCurrency)
            .eq('toCurrency', fx.toCurrency)
            .eq('reportDate', fx.reportDate),
        )
        .unique()

      if (existing) {
        await ctx.db.patch('fxRateSnapshots', existing._id, {
          rate: fx.rate,
          updatedAt: now,
        })
      } else {
        await ctx.db.insert('fxRateSnapshots', {
          householdId: undefined,
          provider: 'boi',
          fromCurrency: fx.fromCurrency,
          toCurrency: fx.toCurrency,
          rate: fx.rate,
          reportDate: fx.reportDate,
          updatedAt: now,
        })
      }
      ratesUpserted += 1
    }

    return { ratesUpserted }
  },
})

export const syncBoiRates = internalAction({
  args: {},
  returns: v.object({
    ratesUpserted: v.number(),
    usdIlsRate: v.union(v.number(), v.null()),
    reportDate: v.union(v.string(), v.null()),
  }),
  handler: async (
    ctx,
  ): Promise<{
    ratesUpserted: number
    usdIlsRate: number | null
    reportDate: string | null
  }> => {
    const res = await fetch(BOI_RATES_URL, {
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
      return {
        ratesUpserted: 0,
        usdIlsRate: null,
        reportDate: null,
      }
    }

    const stored = await ctx.runMutation(
      internal.fxRates.storeGlobalBoiRates,
      { rates },
    )
    const usd = rates.find((r) => r.fromCurrency === 'USD')
    return {
      ...stored,
      usdIlsRate: usd?.rate ?? null,
      reportDate: usd?.reportDate ?? null,
    }
  },
})
