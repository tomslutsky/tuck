import { CARD_PROVIDERS, isCardAccount } from '@famfin/shared'
import { and, eq, gte, lt, or } from 'drizzle-orm'
import { toIsraelDateKey } from './cashflow.ts'
import { convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import { fromMinorUnits } from './money.ts'
import { normalizedAccounts, normalizedTransactions } from './schema.ts'
import { defineQuery } from './server.ts'

export type CardIssuerSlug = 'max' | 'isracard' | 'visaCal' | 'amex' | 'unknown'

export interface CardIssuerDiscrepancyDto {
  issuer: CardIssuerSlug
  issuerLabel: string
  bankDebitsIls: number
  knownCardSpendIls: number
  gapIls: number
  connectedCardAccountCount: number
  debitCount: number
}

export interface CardSettlementDiscrepanciesDto {
  hasDiscrepancy: boolean
  windowLabel: string
  bankCardDebitsIls: number
  knownCardSpendIls: number
  unmatchedGapIls: number
  missingIssuers: Array<CardIssuerDiscrepancyDto>
  bankSettlementCount: number
}

export interface CardSettlementDiscrepanciesInput {
  month?: string
  nowIso?: string
}

const ISSUER_LABELS: Record<CardIssuerSlug, string> = {
  max: 'מקס',
  isracard: 'ישראכרט',
  visaCal: 'כאל',
  amex: 'אמריקן אקספרס',
  unknown: 'כרטיס אשראי אחר',
}

const ISSUER_PATTERNS: ReadonlyArray<{
  issuer: Exclude<CardIssuerSlug, 'unknown'>
  pattern: RegExp
}> = [
  {
    issuer: 'max',
    pattern:
      /מקס\s*איט|max\s*it|לאומי\s*קארד|leumi\s*card|(?:^|[\s\-–—/()])מקס(?!\s*סטוק)(?:$|[\s\-–—/()])|\bmax(?!\s*stock)\b/i,
  },
  {
    issuer: 'isracard',
    pattern: /ישראכרט|isracard|בהצדעה|ביחד\s*בשבילך/i,
  },
  {
    issuer: 'visaCal',
    pattern:
      /(?:^|[\s\-–—/()])כאל(?:$|[\s\-–—/()])|ויזה\s*כאל|כרטיסי\s*אשראי\s*ל|visa\s*cal|\bcal\b|ויזה/i,
  },
  {
    issuer: 'amex',
    pattern: /אמריקן\s*אקספרס|american\s*express|\bamex\b/i,
  },
]

const GENERIC_CARD_SETTLEMENT_PATTERN =
  /דיינרס|diners|חיוב\s*כרטיס\s*אשראי|חיוב\s*אשראי|כרטיס\s*אשראי/i

const CARD_SETTLEMENT_CATEGORY_PATTERN =
  /חיוב\s*כרטיס\s*אשראי|חיוב\s*אשראי|סליקת\s*אשראי/i

const TRANSFER_CATEGORY = 'העברות וסליקת אשראי'

const ROLLING_WINDOW_DAYS = 60
const MIN_GAP_MINOR = 30_000 // ₪300
const MIN_GAP_RATIO = 0.1 // 10%
const MIN_UNCONNECTED_ISSUER_MINOR = 20_000 // ₪200

function shiftIsoDay(isoDate: string, deltaDays: number) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function addMonths(monthKey: string, delta: number) {
  const [yStr, mStr] = monthKey.split('-')
  const total = Number(yStr) * 12 + (Number(mStr) - 1) + delta
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`
}

function providerToIssuerSlug(provider: string): CardIssuerSlug {
  switch (provider) {
    case 'max':
      return 'max'
    case 'isracard':
    case 'behatsdaa':
    case 'beyahadBishvilha':
      return 'isracard'
    case 'visaCal':
      return 'visaCal'
    case 'amex':
      return 'amex'
    default:
      return 'unknown'
  }
}

/**
 * Classifies an outgoing bank transaction as a credit-card settlement debit
 * and infers the card issuer slug when recognizable.
 */
export function matchBankCardSettlement(input: {
  description: string
  memo?: string | null
  resolvedCategory: string | null
}): { matched: true; issuer: CardIssuerSlug } | { matched: false } {
  const combined = `${input.description} ${input.memo ?? ''}`.trim()

  for (const entry of ISSUER_PATTERNS) {
    if (entry.pattern.test(combined)) {
      return { matched: true, issuer: entry.issuer }
    }
  }

  if (GENERIC_CARD_SETTLEMENT_PATTERN.test(combined)) {
    return { matched: true, issuer: 'unknown' }
  }

  if (
    input.resolvedCategory &&
    input.resolvedCategory !== TRANSFER_CATEGORY &&
    CARD_SETTLEMENT_CATEGORY_PATTERN.test(input.resolvedCategory)
  ) {
    return { matched: true, issuer: 'unknown' }
  }

  return { matched: false }
}

/**
 * Compares bank-level credit-card settlement debits against itemized card
 * outflows (matched by `processedDate`, which in Israeli card scrapers is the
 * bank billing date) to detect unconnected cards such as a spouse's card or a
 * secondary issuer.
 */
export const getCardSettlementDiscrepancies = defineQuery(
  (
    ctx,
    input?: CardSettlementDiscrepanciesInput,
  ): CardSettlementDiscrepanciesDto => {
    const todayIso = input?.nowIso
      ? toIsraelDateKey(input.nowIso)
      : toIsraelDateKey(new Date().toISOString())

    const month = input?.month
    const windowStart = month
      ? `${month}-01`
      : shiftIsoDay(todayIso, -ROLLING_WINDOW_DAYS)
    const windowEnd = month ? shiftIsoDay(`${addMonths(month, 1)}-01`, -1) : todayIso
    const windowLabel = month ?? '60 ימים אחרונים'

    const sqlStart = shiftIsoDay(windowStart, -1)
    const sqlEnd = shiftIsoDay(windowEnd, 2)

    const isInWindow = (dateKey: string) =>
      month ? dateKey.slice(0, 7) === month : dateKey >= windowStart && dateKey <= windowEnd

    const { fxRatesToIls } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      todayIso,
    )

    const toIlsMinor = (
      amountMinor: number,
      rawCurrency: string | null | undefined,
    ) => {
      const converted = convertToIls(amountMinor, rawCurrency, fxRatesToIls)
      return converted === null ? null : Math.round(converted)
    }

    const accounts = ctx.db
      .select()
      .from(normalizedAccounts)
      .where(eq(normalizedAccounts.householdId, ctx.householdId))
      .all()

    const accountByKey = new Map(
      accounts.map((acct) => [`${acct.provider}:${acct.accountNumber}`, acct]),
    )

    const connectedCardCountByIssuer = new Map<CardIssuerSlug, number>()
    for (const acct of accounts) {
      if (!isCardAccount(acct)) continue
      const issuer = providerToIssuerSlug(acct.provider)
      connectedCardCountByIssuer.set(
        issuer,
        (connectedCardCountByIssuer.get(issuer) ?? 0) + 1,
      )
    }

    const isCardTxn = (provider: string, accountNumber: string) => {
      const acct = accountByKey.get(`${provider}:${accountNumber}`)
      if (acct) return isCardAccount(acct)
      return CARD_PROVIDERS.has(provider)
    }

    const rows = ctx.db
      .select()
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          or(
            and(
              gte(normalizedTransactions.date, sqlStart),
              lt(normalizedTransactions.date, sqlEnd),
            ),
            and(
              gte(normalizedTransactions.processedDate, sqlStart),
              lt(normalizedTransactions.processedDate, sqlEnd),
            ),
          ),
        ),
      )
      .all()

    let bankCardDebitsMinor = 0
    let knownCardSpendMinor = 0
    let bankSettlementCount = 0

    const bankByIssuer = new Map<
      CardIssuerSlug,
      { bankDebitsMinor: number; debitCount: number }
    >()
    const cardSpendByIssuer = new Map<CardIssuerSlug, number>()

    for (const txn of rows) {
      const ccy = txn.chargedCurrency ?? txn.originalCurrency
      const amtIls = toIlsMinor(txn.chargedAmountMinor, ccy)
      if (amtIls === null || amtIls >= 0) continue

      const outflowMinor = -amtIls

      if (isCardTxn(txn.provider, txn.accountNumber)) {
        // Include household-excluded card transactions in bank reconciliation:
        // the bank still settles them in the lump-sum card debit even if the
        // user excluded them from monthly operating cashflow.
        const billingDateKey = toIsraelDateKey(txn.processedDate || txn.date)
        if (!isInWindow(billingDateKey)) continue

        knownCardSpendMinor += outflowMinor
        const issuer = providerToIssuerSlug(txn.provider)
        cardSpendByIssuer.set(
          issuer,
          (cardSpendByIssuer.get(issuer) ?? 0) + outflowMinor,
        )
      } else {
        const txnDateKey = toIsraelDateKey(txn.date)
        if (!isInWindow(txnDateKey)) continue

        const resolvedCategory =
          txn.householdCategory?.trim() ||
          txn.autoCategory?.trim() ||
          txn.providerCategory?.trim() ||
          null

        const match = matchBankCardSettlement({
          description: txn.description,
          memo: txn.memo,
          resolvedCategory,
        })
        if (!match.matched) continue

        bankCardDebitsMinor += outflowMinor
        bankSettlementCount += 1

        const prev = bankByIssuer.get(match.issuer)
        if (prev) {
          prev.bankDebitsMinor += outflowMinor
          prev.debitCount += 1
        } else {
          bankByIssuer.set(match.issuer, {
            bankDebitsMinor: outflowMinor,
            debitCount: 1,
          })
        }
      }
    }

    const unmatchedGapMinor = Math.max(
      0,
      bankCardDebitsMinor - knownCardSpendMinor,
    )
    const overallExceedsThreshold =
      bankCardDebitsMinor > 0 &&
      unmatchedGapMinor >= MIN_GAP_MINOR &&
      unmatchedGapMinor >= bankCardDebitsMinor * MIN_GAP_RATIO

    const missingIssuers: Array<CardIssuerDiscrepancyDto> = []
    let hasUnconnectedIssuer = false

    for (const [issuer, stats] of bankByIssuer.entries()) {
      const connectedCount = connectedCardCountByIssuer.get(issuer) ?? 0
      const issuerKnownMinor = cardSpendByIssuer.get(issuer) ?? 0

      if (issuer === 'unknown') {
        if (!overallExceedsThreshold) continue
        const cappedGapMinor = Math.min(
          Math.max(0, stats.bankDebitsMinor - issuerKnownMinor),
          unmatchedGapMinor,
        )
        if (
          cappedGapMinor >= MIN_GAP_MINOR &&
          cappedGapMinor >= stats.bankDebitsMinor * MIN_GAP_RATIO
        ) {
          missingIssuers.push({
            issuer,
            issuerLabel: ISSUER_LABELS[issuer],
            bankDebitsIls: fromMinorUnits(stats.bankDebitsMinor),
            knownCardSpendIls: fromMinorUnits(issuerKnownMinor),
            gapIls: fromMinorUnits(cappedGapMinor),
            connectedCardAccountCount: connectedCount,
            debitCount: stats.debitCount,
          })
        }
        continue
      }

      const issuerGapMinor = Math.max(
        0,
        stats.bankDebitsMinor - issuerKnownMinor,
      )
      const isUnconnected =
        connectedCount === 0 &&
        stats.bankDebitsMinor >= MIN_UNCONNECTED_ISSUER_MINOR
      const isSignificantGap =
        issuerGapMinor >= MIN_GAP_MINOR &&
        issuerGapMinor >= stats.bankDebitsMinor * MIN_GAP_RATIO

      if (isUnconnected) {
        hasUnconnectedIssuer = true
      }

      if (isUnconnected || (overallExceedsThreshold && isSignificantGap)) {
        missingIssuers.push({
          issuer,
          issuerLabel: ISSUER_LABELS[issuer],
          bankDebitsIls: fromMinorUnits(stats.bankDebitsMinor),
          knownCardSpendIls: fromMinorUnits(issuerKnownMinor),
          gapIls: fromMinorUnits(issuerGapMinor),
          connectedCardAccountCount: connectedCount,
          debitCount: stats.debitCount,
        })
      }
    }

    const hasDiscrepancy =
      bankCardDebitsMinor > 0 &&
      (overallExceedsThreshold || hasUnconnectedIssuer)

    missingIssuers.sort((a, b) => b.gapIls - a.gapIls)

    return {
      hasDiscrepancy,
      windowLabel,
      bankCardDebitsIls: fromMinorUnits(bankCardDebitsMinor),
      knownCardSpendIls: fromMinorUnits(knownCardSpendMinor),
      unmatchedGapIls: fromMinorUnits(unmatchedGapMinor),
      missingIssuers: hasDiscrepancy ? missingIssuers : [],
      bankSettlementCount,
    }
  },
)
