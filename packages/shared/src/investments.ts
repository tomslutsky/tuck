import { z } from 'zod'

export const INVESTMENT_PROVIDERS = ['ibkr', 'schwab', 'trustee'] as const
export type InvestmentProvider = (typeof INVESTMENT_PROVIDERS)[number]

export const INGESTION_PAYLOAD_KINDS = ['bank', 'brokerage', 'equity'] as const
export type IngestionPayloadKind = (typeof INGESTION_PAYLOAD_KINDS)[number]

export const INGESTION_TRANSPORTS = [
  'companion',
  'convex-cron',
  'file-upload',
] as const
export type IngestionTransport = (typeof INGESTION_TRANSPORTS)[number]

export const BROKERAGE_ACTIVITY_TYPES = [
  'buy',
  'sell',
  'dividend',
  'withholding_tax',
  'fee',
  'interest',
  'deposit',
  'withdrawal',
  'fx_conversion',
  'corporate_action',
  'other',
] as const
export type BrokerageActivityType = (typeof BROKERAGE_ACTIVITY_TYPES)[number]

export const POSITION_RESTRICTION_STATUSES = [
  'sellable',
  'restricted',
  'locked_102',
] as const
export type PositionRestrictionStatus =
  (typeof POSITION_RESTRICTION_STATUSES)[number]

export const EQUITY_GRANT_TYPES = ['rsu', 'espp', 'option'] as const
export type EquityGrantType = (typeof EQUITY_GRANT_TYPES)[number]

export const EQUITY_TRANCHE_STATUSES = [
  'unvested',
  'vested',
  'sellable',
  'sold',
  'forfeited',
] as const
export type EquityTrancheStatus = (typeof EQUITY_TRANCHE_STATUSES)[number]

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const currencySchema = z.string().trim().min(1).max(16)

export const brokerageCashBalanceSchema = z.object({
  currency: currencySchema,
  endingCash: z.number(),
  settledCash: z.number().optional(),
  accruedDividends: z.number().optional(),
  asOfDate: isoDateSchema,
})

export const brokeragePositionSchema = z.object({
  symbol: z.string().trim().min(1).max(64),
  isin: z.string().trim().max(32).optional(),
  assetCategory: z.string().trim().max(32).optional(),
  description: z.string().trim().max(256).optional(),
  currency: currencySchema,
  quantity: z.number(),
  multiplier: z.number().optional(),
  markPrice: z.number().optional(),
  marketValue: z.number(),
  costBasis: z.number().optional(),
  unrealizedPnl: z.number().optional(),
  asOfDate: isoDateSchema,
  restrictionStatus: z.enum(POSITION_RESTRICTION_STATUSES).optional(),
})

export const brokerageActivitySchema = z.object({
  externalId: z.string().trim().max(128).optional(),
  activityType: z.enum(BROKERAGE_ACTIVITY_TYPES),
  date: isoDateSchema,
  settlementDate: isoDateSchema.optional(),
  symbol: z.string().trim().max(64).optional(),
  quantity: z.number().optional(),
  price: z.number().optional(),
  amount: z.number(),
  currency: currencySchema,
  fee: z.number().optional(),
  fxRateToBase: z.number().optional(),
  description: z.string().trim().max(512),
})

export const fxRateSnapshotSchema = z.object({
  fromCurrency: currencySchema,
  toCurrency: currencySchema,
  rate: z.number().positive(),
  reportDate: isoDateSchema,
})

export const brokerageAccountPayloadSchema = z.object({
  accountNumber: z.string().trim().min(1).max(128),
  baseCurrency: currencySchema,
  navInBase: z.number().optional(),
  navDate: isoDateSchema.optional(),
  cashBalances: z.array(brokerageCashBalanceSchema),
  positions: z.array(brokeragePositionSchema),
  activities: z.array(brokerageActivitySchema),
})

export const brokerageIngestionPayloadSchema = z.object({
  provider: z.enum(INVESTMENT_PROVIDERS),
  coverageStart: isoDateSchema,
  coverageEnd: isoDateSchema,
  fxRates: z.array(fxRateSnapshotSchema),
  accounts: z.array(brokerageAccountPayloadSchema),
})
export type BrokerageActivity = z.infer<typeof brokerageActivitySchema>
export type EquityGrantInput = z.infer<typeof equityGrantInputSchema>
export type EquityVestingTrancheInput = z.infer<
  typeof equityVestingTrancheInputSchema
>
export type BrokerageIngestionPayload = z.infer<
  typeof brokerageIngestionPayloadSchema
>

export const equityVestingTrancheInputSchema = z.object({
  grantId: z.string().trim().min(1).max(128),
  vestDate: isoDateSchema,
  shares: z.number().nonnegative(),
  status: z.enum(EQUITY_TRANCHE_STATUSES),
  fmvAtVest: z.number().optional(),
  currency: currencySchema.optional(),
  taxWithheldShares: z.number().optional(),
  taxWithheldAmount: z.number().optional(),
  netSharesDelivered: z.number().optional(),
  section102ReleaseDate: isoDateSchema.optional(),
})

export const equityGrantInputSchema = z.object({
  grantId: z.string().trim().min(1).max(128),
  employerSymbol: z.string().trim().min(1).max(32),
  grantType: z.enum(EQUITY_GRANT_TYPES),
  grantDate: isoDateSchema.optional(),
  totalShares: z.number().nonnegative(),
  vestedShares: z.number().nonnegative(),
  unvestedShares: z.number().nonnegative(),
  soldShares: z.number().nonnegative(),
  section102LockupDate: isoDateSchema.optional(),
  trusteeName: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(1024).optional(),
})

export const equityIngestionPayloadSchema = z.object({
  provider: z.enum(['schwab', 'trustee']),
  coverageStart: isoDateSchema,
  coverageEnd: isoDateSchema,
  grants: z.array(equityGrantInputSchema),
  tranches: z.array(equityVestingTrancheInputSchema),
  activities: z.array(brokerageActivitySchema),
})
export type EquityIngestionPayload = z.infer<
  typeof equityIngestionPayloadSchema
>

// ---------------------------------------------------------------------------
// IBKR Flex Web Service XML Parser (pure TypeScript, zero Node dependencies)
// ---------------------------------------------------------------------------

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function parseXmlAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const attrRegex = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2])
  }
  return attrs
}

function extractSelfClosingTags(
  xmlFragment: string,
  tagName: string,
): Array<Record<string, string>> {
  const results: Array<Record<string, string>> = []
  const tagRegex = new RegExp(`<${tagName}\\b([^>]*?)/?>`, 'g')
  let match: RegExpExecArray | null
  while ((match = tagRegex.exec(xmlFragment)) !== null) {
    results.push(parseXmlAttributes(match[1]))
  }
  return results
}

function extractTagBlocks(
  xml: string,
  tagName: string,
): Array<{ attrs: Record<string, string>; body: string }> {
  const results: Array<{ attrs: Record<string, string>; body: string }> = []
  const blockRegex = new RegExp(
    `<${tagName}\\b([^>]*)>([\\s\\S]*?)</${tagName}>`,
    'g',
  )
  let match: RegExpExecArray | null
  while ((match = blockRegex.exec(xml)) !== null) {
    results.push({
      attrs: parseXmlAttributes(match[1]),
      body: match[2],
    })
  }
  return results
}

function extractTagText(xml: string, tagName: string): string | undefined {
  const match = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`).exec(
    xml,
  )
  return match ? decodeXmlEntities(match[1].trim()) : undefined
}

export function normalizeIbkrDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10)
  }
  // IBKR Flex uses YYYYMMDD or YYYYMMDD;HHMMSS
  const digits = trimmed.split(/[;T ]/)[0]
  if (/^\d{8}$/.test(digits)) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  }
  return undefined
}

function parseOptionalNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined
  const cleaned = raw.replace(/,/g, '').trim()
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : undefined
}

function mapIbkrCashTransactionType(
  rawType: string | undefined,
): BrokerageActivityType {
  const t = (rawType ?? '').toLowerCase()
  if (t.includes('withholding') || t.includes('w/h')) return 'withholding_tax'
  if (t.includes('dividend') || t === 'div') return 'dividend'
  if (t.includes('interest')) return 'interest'
  if (t.includes('deposit')) return 'deposit'
  if (t.includes('withdrawal')) return 'withdrawal'
  if (t.includes('fee') || t.includes('commission')) return 'fee'
  return 'other'
}

export function parseIbkrFlexXml(xml: string): BrokerageIngestionPayload {
  const status = extractTagText(xml, 'Status')
  if (status && status.toLowerCase() === 'fail') {
    const errorCode = extractTagText(xml, 'ErrorCode') ?? 'UNKNOWN'
    const errorMessage =
      extractTagText(xml, 'ErrorMessage') ?? 'IBKR Flex returned Fail status'
    throw new Error(`IBKR Flex error (${errorCode}): ${errorMessage}`)
  }

  const statements = extractTagBlocks(xml, 'FlexStatement')
  if (statements.length === 0) {
    throw new Error('No <FlexStatement> blocks found in IBKR Flex XML')
  }

  let globalStart: string | undefined
  let globalEnd: string | undefined
  const fxRates: BrokerageIngestionPayload['fxRates'] = []
  const seenFxKeys = new Set<string>()
  const accounts: BrokerageIngestionPayload['accounts'] = []

  for (const stmt of statements) {
    const accountNumber = stmt.attrs.accountId?.trim() || 'IBKR-UNKNOWN'
    const fromDate =
      normalizeIbkrDate(stmt.attrs.fromDate) ??
      normalizeIbkrDate(stmt.attrs.whenGenerated) ??
      new Date().toISOString().slice(0, 10)
    const toDate =
      normalizeIbkrDate(stmt.attrs.toDate) ??
      normalizeIbkrDate(stmt.attrs.whenGenerated) ??
      fromDate

    if (!globalStart || fromDate < globalStart) globalStart = fromDate
    if (!globalEnd || toDate > globalEnd) globalEnd = toDate

    const acctInfo = extractSelfClosingTags(stmt.body, 'AccountInformation')[0]
    const baseCurrency =
      acctInfo?.currency?.trim() ||
      stmt.attrs.currency?.trim() ||
      'USD'

    // 1. NAV from EquitySummaryByReportDateInBase (take latest reportDate)
    const equitySummaries = extractSelfClosingTags(
      stmt.body,
      'EquitySummaryByReportDateInBase',
    )
    let navInBase: number | undefined
    let navDate: string | undefined
    for (const row of equitySummaries) {
      const reportDate = normalizeIbkrDate(row.reportDate) ?? toDate
      const total = parseOptionalNumber(row.total)
      if (total !== undefined && (!navDate || reportDate >= navDate)) {
        navInBase = total
        navDate = reportDate
      }
    }

    // 2. Multi-currency cash balances from CashReportCurrency
    // IMPORTANT: Skip BASE_SUMMARY to avoid double-counting per-currency cash!
    const cashRows = extractSelfClosingTags(stmt.body, 'CashReportCurrency')
    const cashBalances: BrokerageIngestionPayload['accounts'][number]['cashBalances'] =
      []
    for (const row of cashRows) {
      const currency = row.currency?.trim()
      if (!currency || currency === 'BASE_SUMMARY') continue
      const endingCash = parseOptionalNumber(row.endingCash)
      if (endingCash === undefined) continue
      const settledCash = parseOptionalNumber(row.endingSettledCash)
      const accruedDividends = parseOptionalNumber(row.dividends)
      const asOfDate =
        normalizeIbkrDate(row.toDate) ??
        normalizeIbkrDate(row.reportDate) ??
        toDate
      cashBalances.push({
        currency,
        endingCash,
        settledCash,
        accruedDividends,
        asOfDate,
      })
    }

    // 3. OpenPositions — prefer SUMMARY rows if both SUMMARY and LOT are present
    const rawPositions = extractSelfClosingTags(stmt.body, 'OpenPosition')
    const hasSummaryRows = rawPositions.some(
      (r) => (r.levelOfDetail ?? '').toUpperCase() === 'SUMMARY',
    )
    const positions: BrokerageIngestionPayload['accounts'][number]['positions'] =
      []
    for (const row of rawPositions) {
      const detail = (row.levelOfDetail ?? 'SUMMARY').toUpperCase()
      if (hasSummaryRows && detail !== 'SUMMARY') continue
      const symbol = row.symbol?.trim()
      const quantity = parseOptionalNumber(row.position)
      if (!symbol || quantity === undefined) continue
      const multiplier = parseOptionalNumber(row.multiplier) ?? 1
      const markPrice = parseOptionalNumber(row.markPrice)
      const positionValue =
        parseOptionalNumber(row.positionValue) ??
        (markPrice !== undefined ? quantity * markPrice * multiplier : 0)
      const costBasis = parseOptionalNumber(row.costBasisMoney)
      const unrealizedPnl = parseOptionalNumber(row.fifoPnlUnrealized)
      const asOfDate = normalizeIbkrDate(row.reportDate) ?? toDate
      positions.push({
        symbol,
        isin: row.isin?.trim() || undefined,
        assetCategory: row.assetCategory?.trim() || undefined,
        description: row.description?.trim() || undefined,
        currency: row.currency?.trim() || baseCurrency,
        quantity,
        multiplier: multiplier !== 1 ? multiplier : undefined,
        markPrice,
        marketValue: positionValue,
        costBasis,
        unrealizedPnl,
        asOfDate,
        restrictionStatus: 'sellable',
      })
    }

    // 4. Activities: Trades + CashTransactions + CorporateActions
    const activities: BrokerageIngestionPayload['accounts'][number]['activities'] =
      []

    for (const row of extractSelfClosingTags(stmt.body, 'Trade')) {
      const detail = (row.levelOfDetail ?? 'EXECUTION').toUpperCase()
      if (detail === 'SYMBOL_SUMMARY' || detail === 'ASSET_SUMMARY') continue
      const date =
        normalizeIbkrDate(row.tradeDate) ??
        normalizeIbkrDate(row.dateTime) ??
        toDate
      const assetCategory = (row.assetCategory ?? '').toUpperCase()
      const buySell = (row.buySell ?? '').toUpperCase()
      const activityType: BrokerageActivityType =
        assetCategory === 'CASH'
          ? 'fx_conversion'
          : buySell === 'SELL'
            ? 'sell'
            : 'buy'
      const proceeds = parseOptionalNumber(row.proceeds) ?? 0
      const commission = parseOptionalNumber(row.ibCommission)
      activities.push({
        externalId: row.tradeID?.trim() || row.ibExecID?.trim() || undefined,
        activityType,
        date,
        settlementDate: normalizeIbkrDate(row.settleDateTarget),
        symbol: row.symbol?.trim() || undefined,
        quantity: parseOptionalNumber(row.quantity),
        price: parseOptionalNumber(row.tradePrice),
        amount: proceeds,
        currency: row.currency?.trim() || baseCurrency,
        fee: commission !== undefined ? Math.abs(commission) : undefined,
        fxRateToBase: parseOptionalNumber(row.fxRateToBase),
        description:
          row.description?.trim() ||
          `${buySell || 'TRADE'} ${row.symbol ?? ''}`.trim(),
      })
    }

    for (const row of extractSelfClosingTags(stmt.body, 'CashTransaction')) {
      const detail = (row.levelOfDetail ?? 'DETAIL').toUpperCase()
      if (detail === 'SUMMARY') continue
      const date =
        normalizeIbkrDate(row.dateTime) ??
        normalizeIbkrDate(row.reportDate) ??
        toDate
      const amount = parseOptionalNumber(row.amount)
      if (amount === undefined) continue
      activities.push({
        externalId: row.transactionID?.trim() || undefined,
        activityType: mapIbkrCashTransactionType(row.type),
        date,
        settlementDate: normalizeIbkrDate(row.settleDate),
        symbol: row.symbol?.trim() || undefined,
        amount,
        currency: row.currency?.trim() || baseCurrency,
        fxRateToBase: parseOptionalNumber(row.fxRateToBase),
        description:
          row.description?.trim() || row.type?.trim() || 'Cash transaction',
      })
    }

    for (const row of extractSelfClosingTags(stmt.body, 'CorporateAction')) {
      const date =
        normalizeIbkrDate(row.dateTime) ??
        normalizeIbkrDate(row.reportDate) ??
        toDate
      activities.push({
        externalId: row.actionID?.trim() || undefined,
        activityType: 'corporate_action',
        date,
        symbol: row.symbol?.trim() || undefined,
        quantity: parseOptionalNumber(row.quantity),
        amount: parseOptionalNumber(row.proceeds) ?? 0,
        currency: row.currency?.trim() || baseCurrency,
        description:
          row.description?.trim() || row.type?.trim() || 'Corporate action',
      })
    }

    // 5. ConversionRates
    for (const row of extractSelfClosingTags(stmt.body, 'ConversionRate')) {
      const fromCurrency = row.fromCurrency?.trim()
      const toCurrency = row.toCurrency?.trim()
      const rate = parseOptionalNumber(row.rate)
      const reportDate = normalizeIbkrDate(row.reportDate) ?? toDate
      if (!fromCurrency || !toCurrency || !rate || rate <= 0) continue
      const key = `${fromCurrency}:${toCurrency}:${reportDate}`
      if (seenFxKeys.has(key)) continue
      seenFxKeys.add(key)
      fxRates.push({ fromCurrency, toCurrency, rate, reportDate })
    }

    accounts.push({
      accountNumber,
      baseCurrency,
      navInBase,
      navDate,
      cashBalances,
      positions,
      activities,
    })
  }

  return brokerageIngestionPayloadSchema.parse({
    provider: 'ibkr',
    coverageStart: globalStart ?? new Date().toISOString().slice(0, 10),
    coverageEnd: globalEnd ?? new Date().toISOString().slice(0, 10),
    fxRates,
    accounts,
  })
}

// ---------------------------------------------------------------------------
// Charles Schwab Equity Award Center (EAC) JSON & CSV Parser
// ---------------------------------------------------------------------------

export function normalizeUsOrIsoDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10)
  }
  const usMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(trimmed)
  if (usMatch) {
    const month = usMatch[1].padStart(2, '0')
    const day = usMatch[2].padStart(2, '0')
    const year = usMatch[3]
    return `${year}-${month}-${day}`
  }
  return undefined
}

function parseSchwabMoney(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '--' || trimmed === 'N/A') return undefined
  const isParenNegative = trimmed.startsWith('(') && trimmed.endsWith(')')
  const cleaned = trimmed.replace(/[$,()\s]/g, '')
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return undefined
  return isParenNegative ? -Math.abs(num) : num
}

function parseCsvRows(csv: string): Array<Record<string, string>> {
  const lines: Array<Array<string>> = []
  let currentRow: Array<string> = []
  let currentField = ''
  let inQuotes = false

  const normalized = csv.replace(/^\uFEFF/, '')
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    if (inQuotes) {
      if (ch === '"' && normalized[i + 1] === '"') {
        currentField += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        currentField += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      currentRow.push(currentField.trim())
      currentField = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && normalized[i + 1] === '\n') i++
      currentRow.push(currentField.trim())
      if (currentRow.some((cell) => cell !== '')) {
        lines.push(currentRow)
      }
      currentRow = []
      currentField = ''
    } else {
      currentField += ch
    }
  }
  currentRow.push(currentField.trim())
  if (currentRow.some((cell) => cell !== '')) {
    lines.push(currentRow)
  }

  // Find header row (Schwab CSVs sometimes include a title banner row before headers)
  const headerIdx = lines.findIndex((row) =>
    row.some((cell) => /^(Date|Action|Transaction Date|(?:Award|Grant)\s*(?:ID|Date)|Vesting Date)$/i.test(cell.trim())),
  )
  if (headerIdx === -1) return []
  const headers = lines[headerIdx]
  const records: Array<Record<string, string>> = []
  for (let r = headerIdx + 1; r < lines.length; r++) {
    const row = lines[r]
    const record: Record<string, string> = {}
    for (let c = 0; c < headers.length; c++) {
      record[headers[c]] = row[c] ?? ''
    }
    records.push(record)
  }
  return records
}

type RawSchwabRecord = Record<string, unknown>

function getField(rec: RawSchwabRecord, ...keys: Array<string>): unknown {
  for (const key of keys) {
    if (rec[key] !== undefined && rec[key] !== null && rec[key] !== '') {
      return rec[key]
    }
  }
  const lowerMap = new Map<string, unknown>()
  for (const [k, v] of Object.entries(rec)) {
    lowerMap.set(k.toLowerCase().replace(/\s/g, ''), v)
  }
  for (const key of keys) {
    const found = lowerMap.get(key.toLowerCase().replace(/\s/g, ''))
    if (found !== undefined && found !== null && found !== '') {
      return found
    }
  }
  return undefined
}

export type SchwabCollectionFile = {
  kind: 'awards' | 'vesting' | 'history'
  format: 'json' | 'csv'
  content: string
}

function parseAwardRecords(records: Array<RawSchwabRecord>): EquityIngestionPayload {
  const awards = new Map<string, EquityGrantInput>()
  const scheduled = new Map<string, EquityVestingTrancheInput>()
  const dates: Array<string> = []
  for (const row of records) {
    const grantId = String(getField(row, 'AwardID', 'GrantID') ?? '').trim()
    if (!grantId || /^(total|subtotal|--|n[a/]a)$/i.test(grantId)) continue
    const symbol = String(getField(row, 'Symbol', 'Ticker') ?? 'EMPLOYER').trim().toUpperCase()
    const type = String(getField(row, 'AwardType', 'GrantType') ?? 'RSU')
    const grantType = /espp|stock purchase/i.test(type) ? 'espp' : /option/i.test(type) ? 'option' : 'rsu'
    const grantDate = normalizeUsOrIsoDate(String(getField(row, 'AwardDate', 'GrantDate') ?? ''))
    const vestDate = normalizeUsOrIsoDate(String(getField(row, 'VestingDate', 'VestDate') ?? ''))
    const shares = parseSchwabMoney(getField(row, 'VestingQuantity', 'SharesVesting', 'VestQuantity', 'Quantity'))
    const total = parseSchwabMoney(getField(row, 'AwardQuantity','GrantedQuantity','TotalShares','SharesGranted','GrantQuantity','QuantityGranted'))
    const unvested = parseSchwabMoney(getField(row, 'UnvestedQuantity','UnvestedShares','UnvestedUnits','Unvested'))
    const vested = parseSchwabMoney(getField(row, 'NetSharesDelivered','NetSharesVested'))
    if (vestDate && shares !== undefined && shares > 0) {
      const key = JSON.stringify([grantId, vestDate])
      const prior = scheduled.get(key)
      if (prior && prior.shares !== shares) throw new Error('Conflicting vesting quantities')
      scheduled.set(key, { grantId, vestDate, shares, status: 'unvested' })
      dates.push(vestDate)
    } else if (total === undefined && unvested === undefined && vested === undefined) continue
    if (grantDate) dates.push(grantDate)
    const old = awards.get(grantId)
    awards.set(grantId, {
      grantId, grantDate: grantDate ?? old?.grantDate, grantType, employerSymbol: symbol,
      totalShares: total ?? old?.totalShares ?? 0,
      vestedShares: vested ?? old?.vestedShares ?? 0,
      unvestedShares: unvested ?? old?.unvestedShares ?? 0,
      soldShares: 0,
    })
  }
  if (!awards.size) throw new Error('No supported Schwab award quantities')
  const tranches = [...scheduled.values()]
  for (const grant of awards.values()) {
    const future = tranches.filter(t => t.grantId === grant.grantId).reduce((n,t) => n+t.shares,0)
    grant.unvestedShares = Math.max(grant.unvestedShares, future)
    grant.totalShares = Math.max(grant.totalShares, grant.unvestedShares + grant.vestedShares)
  }
  dates.sort()
  const today = new Date().toISOString().slice(0,10)
  return equityIngestionPayloadSchema.parse({
    provider:'schwab', grants: [...awards.values()], tranches, activities: [],
    coverageStart: dates[0] ?? today, coverageEnd: dates.at(-1) ?? today,
  })
}

export function parseSchwabEacExport(
  content: string,
  format?: 'json' | 'csv',
): EquityIngestionPayload {
  const trimmed = content.trim()
  const detectedFormat: 'json' | 'csv' =
    format ?? (trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'csv')

  let rawRecords: Array<RawSchwabRecord> = []
  if (detectedFormat === 'json') {
    const parsed = JSON.parse(trimmed) as unknown
    if (Array.isArray(parsed)) {
      rawRecords = parsed.filter(
        (item): item is RawSchwabRecord =>
          typeof item === 'object' && item !== null,
      )
    } else if (typeof parsed === 'object' && parsed !== null) {
      const obj = parsed as Record<string, unknown>
      const txList = obj.Transactions ?? obj.transactions ?? obj.Activities ?? obj.Awards ?? obj.awards ?? obj.Grants ?? obj.VestingSchedule
      if (Array.isArray(txList)) {
        rawRecords = txList.filter(
          (item): item is RawSchwabRecord =>
            typeof item === 'object' && item !== null,
        )
      }
    }
  } else {
    rawRecords = parseCsvRows(trimmed)
  }

  if (rawRecords.length === 0) {
    throw new Error('No Schwab Equity Award records found in export')
  }

  if (rawRecords.some(row =>
    getField(row, 'AwardID', 'GrantID') !== undefined &&
    getField(row, 'Action', 'Event', 'TransactionDate', 'Date') === undefined
  )) return parseAwardRecords(rawRecords)

  const grantsMap = new Map<
    string,
    {
      grantId: string
      employerSymbol: string
      grantType: EquityGrantType
      grantDate?: string
      vestedShares: number
      soldShares: number
    }
  >()
  const tranches: EquityIngestionPayload['tranches'] = []
  const activities: EquityIngestionPayload['activities'] = []

  let coverageStart: string | undefined
  let coverageEnd: string | undefined

  for (const rec of rawRecords) {
    const date = normalizeUsOrIsoDate(
      String(getField(rec, 'Date', 'TransactionDate', 'VestDate') ?? ''),
    )
    if (!date) continue

    if (!coverageStart || date < coverageStart) coverageStart = date
    if (!coverageEnd || date > coverageEnd) coverageEnd = date

    const action = String(
      getField(rec, 'Action', 'Type', 'Event') ?? '',
    ).trim()
    const actionLower = action.toLowerCase()
    const symbol = String(
      getField(rec, 'Symbol', 'Ticker') ?? 'EMPLOYER',
    )
      .trim()
      .toUpperCase()
    const description = String(
      getField(rec, 'Description') ?? action ?? 'Schwab EAC event',
    ).trim()
    const quantity = Math.abs(
      parseSchwabMoney(getField(rec, 'Quantity', 'Shares')) ?? 0,
    )
    const price = parseSchwabMoney(
      getField(rec, 'Price', 'FairMarketValue', 'FMV', 'PurchasePrice'),
    )
    const amount = parseSchwabMoney(getField(rec, 'Amount', 'Total')) ?? 0
    const fee = parseSchwabMoney(
      getField(rec, 'FeesAndCommissions', 'Fees & Comm', 'Fees', 'Commission'),
    )

    // Inspect nested TransactionDetails (common in Schwab EAC JSON) if present
    const details = Array.isArray(rec.TransactionDetails)
      ? (rec.TransactionDetails as Array<Record<string, unknown>>)
      : []
    const firstDetail = details[0]?.Details as
      | Record<string, unknown>
      | undefined

    const grantId = String(
      getField(rec, 'AwardId', 'AwardID', 'GrantId', 'GrantID') ??
        (firstDetail
          ? getField(firstDetail, 'AwardId', 'AwardID', 'GrantId', 'GrantID')
          : undefined) ??
        `${symbol}-${actionLower.includes('espp') ? 'ESPP' : 'RSU'}`,
    ).trim()

    const grantDate = normalizeUsOrIsoDate(
      String(
        getField(rec, 'GrantDate', 'AwardDate') ??
          (firstDetail
            ? getField(firstDetail, 'AwardDate', 'GrantDate')
            : undefined) ??
          '',
      ),
    )

    const isEspp =
      actionLower.includes('espp') ||
      description.toLowerCase().includes('espp') ||
      description.toLowerCase().includes('employee stock purchase')
    const isVestOrLapse =
      actionLower.includes('lapse') ||
      actionLower.includes('vest') ||
      actionLower.includes('deposit')
    const isSale = actionLower.includes('sale') || actionLower.includes('sell')
    const isTaxWithholding =
      actionLower.includes('tax') || actionLower.includes('withhold')
    const isDividend = actionLower.includes('dividend')

    const grantType: EquityGrantType = isEspp ? 'espp' : 'rsu'

    const ensureGrant = () => {
      let existing = grantsMap.get(grantId)
      if (!existing) {
        existing = {
          grantId,
          employerSymbol: symbol,
          grantType,
          grantDate,
          vestedShares: 0,
          soldShares: 0,
        }
        grantsMap.set(grantId, existing)
      }
      if (!existing.grantDate && grantDate) {
        existing.grantDate = grantDate
      }
      return existing
    }

    if ((isVestOrLapse || isEspp) && !isSale && !isTaxWithholding && !isDividend) {
      const grant = ensureGrant()
      const sharesWithheld = Math.abs(
        parseSchwabMoney(
          getField(rec, 'SharesWithheld', 'TaxWithheldShares') ??
            (firstDetail
              ? getField(firstDetail, 'SharesWithheld', 'SharesSoldWithheldForTaxes')
              : undefined),
        ) ?? 0,
      )
      const taxAmount = Math.abs(
        parseSchwabMoney(
          getField(rec, 'TaxWithholding', 'Taxes') ??
            (firstDetail ? getField(firstDetail, 'Taxes') : undefined),
        ) ?? 0,
      )
      const fmv =
        price ??
        (firstDetail
          ? parseSchwabMoney(
              getField(firstDetail, 'VestFairMarketValue', 'PurchaseFairMarketValue'),
            )
          : undefined)
      const netShares =
        sharesWithheld > 0 && quantity >= sharesWithheld
          ? quantity - sharesWithheld
          : quantity

      grant.vestedShares += netShares
      tranches.push({
        grantId,
        vestDate: date,
        shares: quantity,
        status: 'vested',
        fmvAtVest: fmv,
        currency: 'USD',
        taxWithheldShares: sharesWithheld > 0 ? sharesWithheld : undefined,
        taxWithheldAmount: taxAmount > 0 ? taxAmount : undefined,
        netSharesDelivered: netShares,
      })
    } else if (isSale) {
      const grant = ensureGrant()
      grant.soldShares += quantity
      activities.push({
        activityType: 'sell',
        date,
        symbol,
        quantity,
        price,
        amount,
        currency: 'USD',
        fee: fee !== undefined ? Math.abs(fee) : undefined,
        description,
      })
    } else if (isTaxWithholding) {
      activities.push({
        activityType: 'withholding_tax',
        date,
        symbol,
        quantity: quantity > 0 ? quantity : undefined,
        amount,
        currency: 'USD',
        description,
      })
    } else if (isDividend) {
      activities.push({
        activityType: 'dividend',
        date,
        symbol,
        amount,
        currency: 'USD',
        description,
      })
    } else {
      activities.push({
        activityType: 'other',
        date,
        symbol,
        quantity: quantity > 0 ? quantity : undefined,
        price,
        amount,
        currency: 'USD',
        fee: fee !== undefined ? Math.abs(fee) : undefined,
        description,
      })
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  if (!tranches.length && !activities.length) throw new Error('No supported Schwab activity')
  const grants: EquityIngestionPayload['grants'] = Array.from(
    grantsMap.values(),
  ).map((g) => ({
    grantId: g.grantId,
    employerSymbol: g.employerSymbol,
    grantType: g.grantType,
    grantDate: g.grantDate,
    totalShares: g.vestedShares,
    vestedShares: g.vestedShares,
    unvestedShares: 0,
    soldShares: g.soldShares,
  }))

  return equityIngestionPayloadSchema.parse({
    provider: 'schwab',
    coverageStart: coverageStart ?? today,
    coverageEnd: coverageEnd ?? today,
    grants,
    tranches,
    activities,
  })
}
