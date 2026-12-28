import { z } from 'zod'
import { parseFamfinBatch } from './batchContract.ts'
import { providerSlugSchema } from './provider.ts'
import type { BrokerageActivityType } from './investments.ts'

export const IMPORT_PRESET_SCHEMA_VERSION = 'famfin.preset/v1' as const

export const importPresetColumnsSchema = z.object({
  date: z.string().min(1),
  description: z.string().min(1),
  amount: z.string().min(1).optional(),
  debit: z.string().min(1).optional(),
  credit: z.string().min(1).optional(),
  currency: z.string().min(1).optional(),
  balance: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  reference: z.string().min(1).optional(),
  memo: z.string().min(1).optional(),
  symbol: z.string().min(1).optional(),
  quantity: z.string().min(1).optional(),
  price: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
})
export type ImportPresetColumns = z.infer<typeof importPresetColumnsSchema>

export const importPresetSchema = z.object({
  schema: z.literal(IMPORT_PRESET_SCHEMA_VERSION),
  name: z.string().min(1),
  target: z.enum(['bank/v1', 'brokerage/v1']),
  provider: providerSlugSchema,
  accountKind: z.enum(['bank', 'card']).default('bank'),
  accountNumber: z.string().min(1).default('default'),
  currency: z.string().min(3).max(6).default('ILS'),
  dedupStrategy: z.enum(['reference', 'movement']).default('movement'),
  skipRows: z.number().int().min(0).default(0),
  dateFormat: z
    .enum([
      'auto',
      'YYYY-MM-DD',
      'DD/MM/YYYY',
      'MM/DD/YYYY',
      'DD.MM.YYYY',
      'DD-MM-YYYY',
    ])
    .default('auto'),
  amountMode: z.enum(['signed', 'invert_sign', 'debit_credit']).default('signed'),
  columns: importPresetColumnsSchema,
})

export type ImportPreset = z.infer<typeof importPresetSchema>
export type ImportPresetInput = z.input<typeof importPresetSchema>

export interface ParsedDelimitedTable {
  headers: Array<string>
  rows: Array<Record<string, string>>
}

const CANDIDATE_DELIMITERS = [',', ';', '\t'] as const

function countDelimiterOutsideQuotes(line: string, delimiter: string) {
  let count = 0
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        i++
      } else if (ch === '"') {
        inQuotes = false
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      count++
    }
  }
  return count
}

function detectDelimiter(text: string) {
  const sampleLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 5)

  if (sampleLines.length === 0) return ','

  let bestDelimiter = ','
  let bestScore = 0
  for (const candidate of CANDIDATE_DELIMITERS) {
    const counts = sampleLines.map((line) =>
      countDelimiterOutsideQuotes(line, candidate),
    )
    const headerCount = counts[0]
    if (headerCount === 0) continue
    // Prefer delimiters that appear consistently across sample lines
    const consistentLines = counts.filter((c) => c === headerCount).length
    const score = headerCount * (1 + consistentLines)
    if (score > bestScore) {
      bestScore = score
      bestDelimiter = candidate
    }
  }
  return bestDelimiter
}

/**
 * Pure CSV/TSV parser handling UTF-8 BOM, quoted fields (with escaped quotes and
 * embedded delimiters/newlines), and auto-detection of `,`, `;`, or `\t`.
 */
export function parseDelimitedTable(text: string) {
  const normalized = text.replace(/^\uFEFF/, '')
  if (normalized.trim().length === 0) {
    return { headers: [], rows: [] }
  }

  const delimiter = detectDelimiter(normalized)
  const rawRows: Array<Array<string>> = []
  let currentRow: Array<string> = []
  let currentField = ''
  let inQuotes = false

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
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim())
      currentField = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && normalized[i + 1] === '\n') i++
      currentRow.push(currentField.trim())
      if (currentRow.some((cell) => cell !== '')) {
        rawRows.push(currentRow)
      }
      currentRow = []
      currentField = ''
    } else {
      currentField += ch
    }
  }
  currentRow.push(currentField.trim())
  if (currentRow.some((cell) => cell !== '')) {
    rawRows.push(currentRow)
  }

  if (rawRows.length === 0) {
    return { headers: [], rows: [] }
  }

  const headers = rawRows[0]
  const rows: Array<Record<string, string>> = []
  for (let r = 1; r < rawRows.length; r++) {
    const cells = rawRows[r]
    const record: Record<string, string> = {}
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c]
      if (header !== undefined && header !== '') {
        record[header] = cells[c] ?? ''
      }
    }
    rows.push(record)
  }

  return { headers, rows }
}

function formatIsoDate(year: number, month: number, day: number) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return undefined
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parsePresetDate(
  raw: string | undefined,
  dateFormat: ImportPreset['dateFormat'],
) {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  if (dateFormat === 'YYYY-MM-DD') {
    const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(trimmed)
    return m ? formatIsoDate(Number(m[1]), Number(m[2]), Number(m[3])) : undefined
  }

  if (dateFormat === 'DD/MM/YYYY') {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed)
    return m ? formatIsoDate(Number(m[3]), Number(m[2]), Number(m[1])) : undefined
  }

  if (dateFormat === 'MM/DD/YYYY') {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed)
    return m ? formatIsoDate(Number(m[3]), Number(m[1]), Number(m[2])) : undefined
  }

  if (dateFormat === 'DD.MM.YYYY') {
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(trimmed)
    return m ? formatIsoDate(Number(m[3]), Number(m[2]), Number(m[1])) : undefined
  }

  if (dateFormat === 'DD-MM-YYYY') {
    const m = /^(\d{1,2})-(\d{1,2})-(\d{4})/.exec(trimmed)
    return m ? formatIsoDate(Number(m[3]), Number(m[2]), Number(m[1])) : undefined
  }

  // auto
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(trimmed)
  if (isoMatch) {
    return formatIsoDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    )
  }

  const dotMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(trimmed)
  if (dotMatch) {
    return formatIsoDate(
      Number(dotMatch[3]),
      Number(dotMatch[2]),
      Number(dotMatch[1]),
    )
  }

  const sepMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(trimmed)
  if (sepMatch) {
    const first = Number(sepMatch[1])
    const second = Number(sepMatch[2])
    const year = Number(sepMatch[3])
    if (first > 12) {
      return formatIsoDate(year, second, first)
    }
    if (second > 12) {
      return formatIsoDate(year, first, second)
    }
    // Default to DD/MM/YYYY when ambiguous
    return formatIsoDate(year, second, first)
  }

  return undefined
}

function parsePresetNumber(raw: string | undefined) {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '--' || trimmed === '-' || /^n\/?a$/i.test(trimmed)) {
    return undefined
  }

  let negative = false
  let cleaned = trimmed
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    negative = true
    cleaned = cleaned.slice(1, -1)
  } else if (cleaned.endsWith('-')) {
    negative = true
    cleaned = cleaned.slice(0, -1)
  }

  // Remove currency symbols, spaces, and thousands commas
  cleaned = cleaned.replace(/[₪$€£,\s]/g, '')
  if (!cleaned) return undefined

  const num = Number(cleaned)
  if (!Number.isFinite(num)) return undefined
  const value = negative ? -Math.abs(num) : num
  return Object.is(value, -0) ? 0 : value
}

function readCell(
  row: Record<string, string>,
  columnName: string | undefined,
) {
  if (!columnName) return undefined
  const value = row[columnName]
  if (value === undefined) return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function resolveRowAmount(
  row: Record<string, string>,
  preset: ImportPreset,
) {
  if (preset.amountMode === 'debit_credit') {
    const debit = parsePresetNumber(readCell(row, preset.columns.debit))
    const credit = parsePresetNumber(readCell(row, preset.columns.credit))
    if (debit === undefined && credit === undefined) return undefined
    const amount = Math.abs(credit ?? 0) - Math.abs(debit ?? 0)
    return Object.is(amount, -0) ? 0 : amount
  }

  const rawAmount = parsePresetNumber(readCell(row, preset.columns.amount))
  if (rawAmount === undefined) return undefined
  if (preset.amountMode === 'invert_sign') {
    const inverted = -rawAmount
    return Object.is(inverted, -0) ? 0 : inverted
  }
  return rawAmount
}

function mapBrokerageActivityType(rawAction: string | undefined) {
  const action = (rawAction ?? '').trim().toLowerCase()
  if (!action) return 'other'
  if (action.includes('withhold') || action.includes('w/h') || action.includes('tax')) {
    return 'withholding_tax'
  }
  if (action === 'buy' || action.includes('buy') || action.includes('purchase')) {
    return 'buy'
  }
  if (action === 'sell' || action.includes('sell') || action.includes('sale')) {
    return 'sell'
  }
  if (action.includes('dividend') || action === 'div') return 'dividend'
  if (action.includes('fee') || action.includes('commission')) return 'fee'
  if (action.includes('interest')) return 'interest'
  if (action.includes('deposit') || action.includes('transfer in')) return 'deposit'
  if (action.includes('withdraw') || action.includes('transfer out')) return 'withdrawal'
  if (action.includes('fx') || action.includes('forex') || action.includes('currency')) {
    return 'fx_conversion'
  }
  if (action.includes('corporate') || action.includes('split') || action.includes('merger')) {
    return 'corporate_action'
  }
  return 'other'
}

export interface ApplyImportPresetOptions {
  batchId?: string
  scrapedAt?: string
}

/**
 * Maps tabular rows using a declarative `famfin.preset/v1` preset into a validated
 * `famfin.batch/v1` (`bank/v1` or `brokerage/v1`) batch object.
 */
export function applyImportPreset(
  rows: ReadonlyArray<Record<string, string>>,
  presetInput: ImportPresetInput,
  options?: ApplyImportPresetOptions,
) {
  const preset = importPresetSchema.parse(presetInput)
  const dataRows = preset.skipRows > 0 ? rows.slice(preset.skipRows) : rows
  const scrapedAt = options?.scrapedAt ?? new Date().toISOString()
  const today = scrapedAt.slice(0, 10)

  if (preset.target === 'bank/v1') {
    const txns: Array<{
      type: 'normal'
      identifier?: string
      date: string
      processedDate: string
      originalAmount: number
      originalCurrency: string
      chargedAmount: number
      chargedCurrency: string
      description: string
      memo?: string
      status: 'completed'
      category?: string
    }> = []

    let earliestDate: string | undefined
    let latestBalance: number | undefined
    let latestBalanceDate: string | undefined

    for (const row of dataRows) {
      const date = parsePresetDate(
        readCell(row, preset.columns.date),
        preset.dateFormat,
      )
      const amount = resolveRowAmount(row, preset)
      if (!date || amount === undefined) continue

      if (!earliestDate || date < earliestDate) earliestDate = date

      const currency = readCell(row, preset.columns.currency) ?? preset.currency
      const description = readCell(row, preset.columns.description) ?? ''
      const reference = readCell(row, preset.columns.reference)
      const memo = readCell(row, preset.columns.memo)
      const category = readCell(row, preset.columns.category)
      const balance = parsePresetNumber(readCell(row, preset.columns.balance))

      if (
        balance !== undefined &&
        (!latestBalanceDate || date >= latestBalanceDate)
      ) {
        latestBalance = balance
        latestBalanceDate = date
      }

      txns.push({
        type: 'normal',
        ...(reference !== undefined ? { identifier: reference } : {}),
        date,
        processedDate: date,
        originalAmount: amount,
        originalCurrency: currency,
        chargedAmount: amount,
        chargedCurrency: currency,
        description,
        ...(memo !== undefined ? { memo } : {}),
        status: 'completed',
        ...(category !== undefined ? { category } : {}),
      })
    }

    const compactTs = scrapedAt.replace(/[^A-Za-z0-9]/g, '').slice(0, 14)
    const batchId = options?.batchId ?? `preset-${preset.provider}-${compactTs}`

    return parseFamfinBatch({
      schema: 'famfin.batch/v1',
      kind: 'bank/v1',
      payload: {
        batchId,
        source: {
          collector: 'famfin-import-preset',
          collectorVersion: '1',
          provider: preset.provider,
          mode: 'live',
          accountKind: preset.accountKind,
          dedupStrategy: preset.dedupStrategy,
        },
        coverage: {
          startDate: earliestDate ?? today,
          scrapedAt,
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: preset.accountNumber,
            currency: preset.currency,
            accountKind: preset.accountKind,
            dedupStrategy: preset.dedupStrategy,
            ...(latestBalance !== undefined
              ? { balance: latestBalance, balanceDate: latestBalanceDate }
              : {}),
            txns,
          },
        ],
      },
    })
  }

  // target === 'brokerage/v1'
  const activities: Array<{
    externalId?: string
    activityType: BrokerageActivityType
    date: string
    symbol?: string
    quantity?: number
    price?: number
    amount: number
    currency: string
    description: string
  }> = []

  let coverageStart: string | undefined
  let coverageEnd: string | undefined

  for (const row of dataRows) {
    const date = parsePresetDate(
      readCell(row, preset.columns.date),
      preset.dateFormat,
    )
    const amount = resolveRowAmount(row, preset)
    if (!date || amount === undefined) continue

    if (!coverageStart || date < coverageStart) coverageStart = date
    if (!coverageEnd || date > coverageEnd) coverageEnd = date

    const actionRaw = readCell(row, preset.columns.action)
    const description =
      readCell(row, preset.columns.description) ?? actionRaw ?? 'Activity'
    const currency = readCell(row, preset.columns.currency) ?? preset.currency
    const externalId = readCell(row, preset.columns.reference)
    const symbol = readCell(row, preset.columns.symbol)
    const quantity = parsePresetNumber(readCell(row, preset.columns.quantity))
    const price = parsePresetNumber(readCell(row, preset.columns.price))

    activities.push({
      ...(externalId !== undefined ? { externalId } : {}),
      activityType: mapBrokerageActivityType(actionRaw),
      date,
      ...(symbol !== undefined ? { symbol } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(price !== undefined ? { price } : {}),
      amount,
      currency,
      description,
    })
  }

  return parseFamfinBatch({
    schema: 'famfin.batch/v1',
    kind: 'brokerage/v1',
    payload: {
      provider: preset.provider,
      coverageStart: coverageStart ?? today,
      coverageEnd: coverageEnd ?? today,
      fxRates: [],
      accounts: [
        {
          accountNumber: preset.accountNumber,
          baseCurrency: preset.currency,
          cashBalances: [],
          positions: [],
          activities,
        },
      ],
    },
  })
}
