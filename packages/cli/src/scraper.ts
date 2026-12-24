import { createScraper } from 'israeli-bank-scrapers'
import { ScraperErrorTypes } from 'israeli-bank-scrapers/lib/scrapers/errors.js'
import type { CompanyTypes, ScraperScrapingResult } from 'israeli-bank-scrapers'
import type { ResolvedCredentials } from './credentials.ts'

export type CreateScraperFn = typeof createScraper

export async function runProviderScrape(options: {
  provider: CompanyTypes
  startDate: Date
  futureMonthsToScrape?: number
  resolved: ResolvedCredentials
  createScraperFn?: CreateScraperFn
}): Promise<ScraperScrapingResult> {
  const factory = options.createScraperFn ?? createScraper
  let result
  try {
    const scraper = factory({
      companyId: options.provider,
      startDate: options.startDate,
      futureMonthsToScrape: options.futureMonthsToScrape,
      combineInstallments: false,
      verbose: false,
      showBrowser: false,
      includeRawTransaction: false,
    })
    result = await scraper.scrape(options.resolved.credentials)
  } catch {
    // Provider exceptions can include credentials and session details.
    throw new Error('Bank collection failed. No records uploaded.')
  } finally {
    options.resolved.clear()
  }
  if (!result.success) {
    const code =
      result.errorType &&
      Object.values(ScraperErrorTypes).includes(result.errorType)
        ? result.errorType
        : 'UNKNOWN_ERROR'
    throw new Error(`Bank collection failed (${code}). No records uploaded.`)
  }
  return result
}
