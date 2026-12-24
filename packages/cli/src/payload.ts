import { ingestionSchema } from '../../../shared/rawIngestion.ts'
import type { CompanyTypes, ScraperScrapingResult } from 'israeli-bank-scrapers'
import type { RawIngestionPayload } from '../../../shared/rawIngestion.ts'

export type { RawIngestionPayload }
const financialFields = ingestionSchema('strip')

export function sanitizeScraperResultToPayload(params: {
  batchId: string
  provider: CompanyTypes
  mode: 'live' | 'fixture'
  collectorVersion: string
  startDate: string
  scrapedAt: string
  futureMonthsToScrape?: number
  combineInstallments: boolean
  scrapeResult: ScraperScrapingResult
}): RawIngestionPayload {
  const {
    scrapeResult,
    batchId,
    provider,
    mode,
    collectorVersion,
    ...coverage
  } = params
  if (!scrapeResult.success)
    throw new Error('The provider did not return a successful result')
  const result = financialFields.safeParse({
    batchId,
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion,
      provider,
      mode,
    },
    coverage,
    accounts: scrapeResult.accounts,
    futureDebits: scrapeResult.futureDebits,
  })
  if (!result.success) {
    throw new Error(
      `Invalid financial data at ${result.error.issues[0].path.join('.')}. Nothing uploaded.`,
    )
  }
  return result.data
}
