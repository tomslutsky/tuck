import { CompanyTypes, createScraper } from 'israeli-bank-scrapers'
import { ScraperErrorTypes } from 'israeli-bank-scrapers/lib/scrapers/errors.js'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { ManualHapoalim } from './hapoalim.ts'
import type {
  ScraperOptions,
  ScraperScrapingResult,
} from 'israeli-bank-scrapers'
import type { ResolvedCredentials } from './credentials.ts'

export type CreateScraperFn = typeof createScraper

export async function runProviderScrape(options: {
  provider: CompanyTypes
  startDate: Date
  futureMonthsToScrape?: number
  resolved: ResolvedCredentials | undefined
  createScraperFn?: CreateScraperFn
}): Promise<ScraperScrapingResult> {
  const factory = options.createScraperFn ?? createScraper
  let stage = 'opening the bank'
  let result
  try {
    const settings: ScraperOptions = {
      companyId: options.provider,
      startDate: options.startDate,
      futureMonthsToScrape: options.futureMonthsToScrape,
      combineInstallments: false,
      verbose: false,
      showBrowser: !options.resolved,
      includeRawTransaction: false,
    }
    const onProgress = (
      _company: CompanyTypes,
      event: { type: ScraperProgressTypes },
    ) => {
      if (event.type === ScraperProgressTypes.LoggingIn)
        stage = 'waiting for sign-in'
      if (event.type === ScraperProgressTypes.LoginSuccess)
        stage = 'loading account data after sign-in'
    }
    if (options.resolved) {
      const scraper = factory(settings)
      scraper.onProgress(onProgress)
      result = await scraper.scrape(options.resolved.credentials)
    } else {
      if (options.provider !== CompanyTypes.hapoalim)
        throw new Error('Unsupported manual login')
      const scraper = new ManualHapoalim(settings)
      scraper.onProgress(onProgress)
      result = await scraper.scrape({ userCode: '', password: '' })
    }
  } catch {
    // Provider exceptions can include credentials and session details.
    throw new Error(
      `Bank collection failed while ${stage}. No records uploaded.`,
    )
  } finally {
    options.resolved?.clear()
  }
  if (!result.success) {
    const code =
      result.errorType &&
      Object.values(ScraperErrorTypes).includes(result.errorType)
        ? result.errorType
        : 'UNKNOWN_ERROR'
    const hint =
      options.provider === CompanyTypes.hapoalim &&
      options.resolved &&
      code === ScraperErrorTypes.Timeout &&
      stage === 'waiting for sign-in'
        ? ' Try --manual-login --dry-run to complete bank verification in the browser.'
        : ''
    throw new Error(
      `Bank collection failed while ${stage} (${code}). No records uploaded.${hint}`,
    )
  }
  return result
}
