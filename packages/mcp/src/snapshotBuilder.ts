import { listAccounts, listTransactionsPage } from '@famfin/backend'
import {
  FAMFIN_SNAPSHOT_SCHEMA,
  MAX_SNAPSHOT_TRANSACTIONS,
  parseFamfinSnapshot,
} from '@famfin/shared'
import {
  createAliasMap,
  createBackendReadAdapter,
  sanitizeTransaction,
} from './adapter.ts'
import type {
  LocalBackend,
  TransactionPageCursor,
  TransactionPageResult,
} from '@famfin/backend'
import type { SanitizedMonthlyCashFlowDto, SanitizedTransactionDto } from './adapter.ts'

export interface BuildFamfinSnapshotOptions {
  now?: Date
  cashflowMonths?: number
  transactionMonths?: number
}

const ISRAEL_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function formatIsraelDate(date: Date) {
  return ISRAEL_DATE_FMT.format(date)
}

function formatUtcYearMonth(year: number, monthIndexZeroBased: number) {
  const normalized = new Date(Date.UTC(year, monthIndexZeroBased, 1))
  const y = normalized.getUTCFullYear()
  const m = String(normalized.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

function recentMonthKeys(asOfDate: string, count: number) {
  const year = Number(asOfDate.slice(0, 4))
  const month = Number(asOfDate.slice(5, 7))
  const keys: Array<string> = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    keys.push(formatUtcYearMonth(year, month - 1 - offset))
  }
  return keys
}

function computeTransactionStartDate(asOfDate: string, months: number) {
  const year = Number(asOfDate.slice(0, 4))
  const month = Number(asOfDate.slice(5, 7))
  return `${formatUtcYearMonth(year, month - 1 - (months - 1))}-01`
}

function collectSanitizedTransactions(
  backend: Pick<LocalBackend, 'runQuery'>,
  startDate: string,
) {
  const rawAccounts = backend.runQuery(listAccounts)
  const aliasFor = createAliasMap(
    'account',
    rawAccounts.map((acc) => `${acc.provider}:${acc.accountNumber}`),
  )

  const transactions: Array<SanitizedTransactionDto> = []
  let cursor: TransactionPageCursor | null = null

  while (transactions.length < MAX_SNAPSHOT_TRANSACTIONS) {
    const page: TransactionPageResult = backend.runQuery(listTransactionsPage, {
      limit: 200,
      cursor: cursor ?? undefined,
    })

    let reachedCutoff = false
    for (const rawTx of page.page) {
      if (rawTx.date.slice(0, 10) < startDate) {
        reachedCutoff = true
        break
      }
      transactions.push(sanitizeTransaction(rawTx, aliasFor))
      if (transactions.length >= MAX_SNAPSHOT_TRANSACTIONS) {
        break
      }
    }

    if (reachedCutoff || page.isDone || !page.nextCursor) {
      break
    }
    cursor = page.nextCursor
  }

  return transactions
}

export function buildFamfinSnapshot(
  backend: Pick<LocalBackend, 'runQuery'>,
  options?: BuildFamfinSnapshotOptions,
) {
  const now = options?.now ?? new Date()
  const cashflowMonths = Math.max(1, Math.trunc(options?.cashflowMonths ?? 6))
  const transactionMonths = Math.max(
    1,
    Math.trunc(options?.transactionMonths ?? 12),
  )

  const asOfDate = formatIsraelDate(now)
  const monthKeys = recentMonthKeys(asOfDate, cashflowMonths)
  const transactionStartDate = computeTransactionStartDate(
    asOfDate,
    transactionMonths,
  )

  const adapter = createBackendReadAdapter(backend.runQuery)

  const overview = adapter.getHouseholdOverview()
  const netWealth = adapter.getNetWealth({ asOfDate })

  const monthlyCashflows: Record<string, SanitizedMonthlyCashFlowDto> = {}
  for (const month of monthKeys) {
    monthlyCashflows[month] = adapter.getMonthlyCashFlow(month)
  }

  const accounts = adapter.listAccounts()
  const earmarks = adapter.listEarmarks()
  const investmentsAndEquity = adapter.getInvestmentsAndEquity()
  const pensionOverview = adapter.getPensionOverview()
  const categoryRules = adapter.listCategoryRules()
  const scenarios = adapter.compareScenarios({ asOfDate })
  const recurringCharges = adapter.listRecurringCharges()
  const transactions = collectSanitizedTransactions(
    backend,
    transactionStartDate,
  )

  return parseFamfinSnapshot({
    schema: FAMFIN_SNAPSHOT_SCHEMA,
    generatedAt: now.toISOString(),
    overview,
    netWealth,
    monthlyCashflows,
    accounts,
    earmarks,
    investmentsAndEquity,
    pensionOverview,
    categoryRules,
    scenarios,
    recurringCharges,
    transactions,
  })
}
