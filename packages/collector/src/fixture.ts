import {
  CardType,
  TransactionStatuses,
  TransactionTypes,
} from 'israeli-bank-scrapers/lib/transactions.js'
import type { RawIngestionPayload } from '@famfin/shared'
import type { CompanyTypes, ScraperScrapingResult } from 'israeli-bank-scrapers'

function formatIsoDateOffset(baseDate: Date, offsetDays: number): string {
  const target = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000)
  return target.toISOString()
}

/**
 * Produces a 100% fictional israeli-bank-scrapers-shaped result for offline
 * testing of the sanitization and Convex HTTP upload pipeline.
 */
export function buildFixtureScrapeResult(
  provider: CompanyTypes | RawIngestionPayload['source']['provider'],
  startDate: Date,
): ScraperScrapingResult {
  const checkingAccountNumber = `00-000-${provider.slice(0, 3).toUpperCase()}-1001`
  const cardAccountNumber = '0000-0000-0000-4242'

  return {
    success: true,
    accounts: [
      {
        accountNumber: checkingAccountNumber,
        balance: 24_850.4,
        balanceDate: formatIsoDateOffset(startDate, 20).slice(0, 10),
        currency: 'ILS',
        savingsAccount: false,
        txns: [
          {
            type: TransactionTypes.Normal,
            identifier: 'FX-10001',
            date: formatIsoDateOffset(startDate, 2),
            processedDate: formatIsoDateOffset(startDate, 2),
            originalAmount: 14_200,
            originalCurrency: 'ILS',
            chargedAmount: 14_200,
            chargedCurrency: 'ILS',
            description: 'משכורת לדוגמה בע"מ',
            memo: 'העברה חודשית פיקטיבית',
            status: TransactionStatuses.Completed,
          },
          {
            type: TransactionTypes.Normal,
            identifier: 10002,
            date: formatIsoDateOffset(startDate, 5),
            processedDate: formatIsoDateOffset(startDate, 6),
            originalAmount: -412.6,
            originalCurrency: 'ILS',
            chargedAmount: -412.6,
            chargedCurrency: 'ILS',
            description: 'שופרסל לדוגמה',
            status: TransactionStatuses.Completed,
          },
        ],
      },
      {
        accountNumber: cardAccountNumber,
        balance: -1_840.25,
        balanceDate: formatIsoDateOffset(startDate, 28).slice(0, 10),
        cardFrame: 18_000,
        cardType: CardType.BankIssued,
        currency: 'ILS',
        txns: [
          {
            type: TransactionTypes.Installments,
            identifier: 'FX-20001',
            date: formatIsoDateOffset(startDate, 8),
            processedDate: formatIsoDateOffset(startDate, 28),
            originalAmount: -1_800,
            originalCurrency: 'ILS',
            chargedAmount: -300,
            chargedCurrency: 'ILS',
            description: 'חנות ריהוט לדוגמה',
            memo: 'תשלום 2 מתוך 6',
            status: TransactionStatuses.Completed,
            installments: {
              number: 2,
              total: 6,
            },
          },
          {
            type: TransactionTypes.Normal,
            date: formatIsoDateOffset(startDate, 14),
            processedDate: formatIsoDateOffset(startDate, 15),
            originalAmount: -24.5,
            originalCurrency: 'USD',
            chargedAmount: -89.4,
            chargedCurrency: 'ILS',
            description: 'Example Cloud Demo',
            status: TransactionStatuses.Pending,
          },
        ],
      },
    ],
    futureDebits: [
      {
        amount: -1_840.25,
        amountCurrency: 'ILS',
        chargeDate: formatIsoDateOffset(startDate, 32).slice(0, 10),
        bankAccountNumber: checkingAccountNumber,
      },
    ],
  }
}

export const createFictionalScrapeResult = buildFixtureScrapeResult
