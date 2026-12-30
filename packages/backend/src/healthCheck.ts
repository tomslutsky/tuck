import { normalizeProviderCurrency } from '@famfin/shared'
import { and, eq, gte, lt } from 'drizzle-orm'
import { getCardSettlementDiscrepancies } from './cardReconciliation.ts'
import { toIsraelDateKey } from './cashflow.ts'
import { listConnections } from './connections.ts'
import { loadFxAndSymbolQuotes } from './fx.ts'
import { getPortfolioOverview } from './investments.ts'
import { listAccounts } from './ledger.ts'
import { getPensionOverview } from './pension.ts'
import { normalizedTransactions } from './schema.ts'
import { defineQuery } from './server.ts'

export type HealthCheckSeverity = 'warning' | 'info' | 'ok'

export type HealthCheckActionPath =
  | '/sources'
  | '/investments'
  | '/equity'
  | '/transactions'
  | '/pension'
  | '/settings'

export interface HealthCheckItemDto {
  id: string
  severity: HealthCheckSeverity
  title: string
  detail: string
  actionPath: HealthCheckActionPath
  actionLabel: string
}

export interface SetupHealthCheckInput {
  /** Optional ISO timestamp or YYYY-MM-DD (Asia/Jerusalem) for deterministic evaluation/tests. */
  nowIso?: string
}

export interface SetupHealthCheckDto {
  status: 'healthy' | 'attention'
  warningCount: number
  infoCount: number
  checks: Array<HealthCheckItemDto>
}

const MS_PER_DAY = 86_400_000
const BANK_STALE_DAYS = 7
const IBKR_STALE_DAYS = 14
const PENSION_STALE_DAYS = 90
const QUOTE_STALE_DAYS = 14
const UNCATEGORIZED_WINDOW_DAYS = 30
const UNCATEGORIZED_BACKLOG_THRESHOLD = 15

const SEVERITY_ORDER: Record<HealthCheckSeverity, number> = {
  warning: 0,
  info: 1,
  ok: 2,
}

const WHOLE_ILS_FMT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

const PROVIDER_LABELS_HE: Record<string, string> = {
  hapoalim: 'בנק הפועלים',
  leumi: 'בנק לאומי',
  discount: 'בנק דיסקונט',
  mercantile: 'בנק מרכנתיל',
  mizrahi: 'מזרחי טפחות',
  otsarHahayal: 'אוצר החייל',
  beinleumi: 'הבנק הבינלאומי',
  massad: 'בנק מסד',
  yahav: 'בנק יהב',
  oneZero: 'ONE ZERO',
  max: 'מקס',
  isracard: 'ישראכרט',
  visaCal: 'כאל',
  amex: 'אמריקן אקספרס',
  behatsdaa: 'בהצדעה',
  beyahadBishvilha: 'ביחד בשבילך',
  ibkr: 'Interactive Brokers',
  schwab: 'Schwab',
  masleka: 'המסלקה הפנסיונית',
}

function formatProviderHe(provider: string) {
  return PROVIDER_LABELS_HE[provider] ?? provider
}

function formatWholeIls(amount: number) {
  return `₪${WHOLE_ILS_FMT.format(Math.round(Math.abs(amount)))}`
}

function shiftIsoDay(isoDate: string, deltaDays: number) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function parseIsoDayMs(isoDate: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate)
  if (!match) return null
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isFinite(ms) ? ms : null
}

function resolveNow(nowIso?: string) {
  if (!nowIso) {
    const nowMs = Date.now()
    return { nowMs, todayIso: toIsraelDateKey(new Date(nowMs).toISOString()) }
  }
  const dateOnlyMatch = /^\d{4}-\d{2}-\d{2}$/.test(nowIso)
  const parsedMs = dateOnlyMatch
    ? Date.parse(`${nowIso}T12:00:00.000Z`)
    : Date.parse(nowIso)
  const nowMs = Number.isFinite(parsedMs) ? parsedMs : Date.now()
  const todayIso = dateOnlyMatch
    ? nowIso
    : toIsraelDateKey(new Date(nowMs).toISOString())
  return { nowMs, todayIso }
}

function daysBetweenIso(earlierIso: string, laterIso: string) {
  const earlierMs = parseIsoDayMs(earlierIso)
  const laterMs = parseIsoDayMs(laterIso)
  if (earlierMs === null || laterMs === null) return null
  return Math.floor((laterMs - earlierMs) / MS_PER_DAY)
}

function daysSinceMs(timestampMs: number, nowMs: number) {
  return Math.floor((nowMs - timestampMs) / MS_PER_DAY)
}

/**
 * Unified, deterministic setup & data health check reusing existing domain
 * queries (card reconciliation, accounts, portfolio/FX, IBKR, pension, ledger)
 * so the household sees blind spots in one calm place.
 */
export const getSetupHealthCheck = defineQuery(
  (ctx, input?: SetupHealthCheckInput): SetupHealthCheckDto => {
    const { nowMs, todayIso } = resolveNow(input?.nowIso)

    const accounts = listAccounts.handler(ctx)
    const portfolio = getPortfolioOverview.handler(ctx)
    const connections = listConnections.handler(ctx, { enabledOnly: true })
    const pension = getPensionOverview.handler(ctx)
    const discrepancies = getCardSettlementDiscrepancies.handler(ctx, {
      nowIso: input?.nowIso ?? new Date(nowMs).toISOString(),
    })
    const { fxRatesToIls, symbolPrices } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      todayIso,
    )

    const checks: Array<HealthCheckItemDto> = []

    // -----------------------------------------------------------------------
    // 1. Unmatched credit-card settlements (reuses getCardSettlementDiscrepancies)
    // -----------------------------------------------------------------------
    if (discrepancies.hasDiscrepancy) {
      const missingLabels = discrepancies.missingIssuers
        .filter((item) => item.gapIls > 0)
        .map((item) => {
          const suffix =
            item.issuer !== 'unknown' && item.connectedCardAccountCount === 0
              ? ' (לא מחובר)'
              : ''
          return `${item.issuerLabel} (${formatWholeIls(item.gapIls)}${suffix})`
        })

      const issuerDetail =
        missingLabels.length > 0 ? ` — ${missingLabels.join(', ')}` : ''

      checks.push({
        id: 'card_settlement_discrepancy',
        severity: 'warning',
        title: 'פער בין חיובי האשראי בבנק לפירוט הכרטיסים',
        detail: `זוהה פער לא מוסבר של ${formatWholeIls(discrepancies.unmatchedGapIls)} (${discrepancies.windowLabel})${issuerDetail}. ייתכן שכרטיס של בן/בת זוג או כרטיס נוסף עדיין לא מחובר.`,
        actionPath: '/sources',
        actionLabel: 'חיבור כרטיס נוסף',
      })
    } else if (accounts.length > 0) {
      checks.push({
        id: 'card_settlement_discrepancy',
        severity: 'ok',
        title: 'פירוט כרטיסי האשראי תואם לבנק',
        detail:
          discrepancies.bankSettlementCount > 0
            ? 'חיובי האשראי בחשבון הבנק מוסברים על ידי הכרטיסים המחוברים.'
            : 'לא זוהו פערי סליקת אשראי.',
        actionPath: '/sources',
        actionLabel: 'מקורות נתונים',
      })
    }

    // -----------------------------------------------------------------------
    // 2. Stale data sources (bank/card > 7d, IBKR > 14d, Masleka pension > 90d)
    // -----------------------------------------------------------------------
    const staleReasons: Array<string> = []

    const providerCounts = new Map<string, number>()
    for (const conn of connections) {
      providerCounts.set(
        conn.provider,
        (providerCounts.get(conn.provider) ?? 0) + 1,
      )
    }

    const formatConnectionLabel = (provider: string, label: string) => {
      const base = formatProviderHe(provider)
      const trimmed = label.trim()
      if ((providerCounts.get(provider) ?? 0) > 1 && trimmed) {
        return `${base} · ${trimmed}`
      }
      return base
    }

    const enabledBankConnections = connections.filter(
      (c) => c.provider !== 'ibkr',
    )
    const providersWithConnections = new Set(
      enabledBankConnections.map((c) => c.provider),
    )

    for (const conn of enabledBankConnections) {
      const label = formatConnectionLabel(conn.provider, conn.label)
      if (conn.lastSyncStatus === 'error') {
        staleReasons.push(`${label} (הסנכרון האחרון נכשל)`)
      } else if (conn.lastSyncAt !== null) {
        const ageDays = daysSinceMs(conn.lastSyncAt, nowMs)
        if (ageDays > BANK_STALE_DAYS) {
          staleReasons.push(`${label} (לפני ${ageDays} ימים)`)
        }
      }
    }

    const latestSyncByBankProvider = new Map<string, number>()
    for (const acct of accounts) {
      if (providersWithConnections.has(acct.provider)) continue
      const prev = latestSyncByBankProvider.get(acct.provider)
      if (prev === undefined || acct.lastSuccessfulSyncAt > prev) {
        latestSyncByBankProvider.set(acct.provider, acct.lastSuccessfulSyncAt)
      }
    }
    for (const [provider, lastSyncAt] of latestSyncByBankProvider) {
      const ageDays = daysSinceMs(lastSyncAt, nowMs)
      if (ageDays > BANK_STALE_DAYS) {
        staleReasons.push(
          `${formatProviderHe(provider)} (לפני ${ageDays} ימים)`,
        )
      }
    }

    const ibkrConnections = connections.filter((c) => c.provider === 'ibkr')
    const ibkrAccounts = portfolio.brokerageAccounts.filter(
      (acct) => acct.provider === 'ibkr',
    )
    const hasConnectedIbkr =
      ibkrConnections.length > 0 || ibkrAccounts.length > 0

    if (ibkrConnections.length > 0) {
      for (const conn of ibkrConnections) {
        const label = formatConnectionLabel('ibkr', conn.label)
        if (conn.lastSyncStatus === 'error') {
          staleReasons.push(`${label} (הסנכרון האחרון נכשל)`)
        } else {
          const latestIbkrSyncAt =
            conn.lastSyncAt ??
            (ibkrConnections.length === 1
              ? Math.max(0, ...ibkrAccounts.map((a) => a.lastSuccessfulSyncAt))
              : 0)
          if (latestIbkrSyncAt === 0) {
            staleReasons.push(`${label} (טרם סונכרן)`)
          } else {
            const ageDays = daysSinceMs(latestIbkrSyncAt, nowMs)
            if (ageDays > IBKR_STALE_DAYS) {
              staleReasons.push(`${label} (לפני ${ageDays} ימים)`)
            }
          }
        }
      }
    } else if (ibkrAccounts.length > 0) {
      const latestIbkrSyncAt = Math.max(
        0,
        ...ibkrAccounts.map((acct) => acct.lastSuccessfulSyncAt),
      )
      const ageDays = daysSinceMs(latestIbkrSyncAt, nowMs)
      if (ageDays > IBKR_STALE_DAYS) {
        staleReasons.push(`Interactive Brokers (לפני ${ageDays} ימים)`)
      }
    }

    const hasPension = pension.accounts.length > 0
    if (hasPension) {
      const ageDays = pension.asOfDate
        ? daysBetweenIso(pension.asOfDate, todayIso)
        : pension.lastImportedAt !== undefined
          ? daysSinceMs(pension.lastImportedAt, nowMs)
          : null
      if (ageDays !== null && ageDays > PENSION_STALE_DAYS) {
        staleReasons.push(`המסלקה הפנסיונית (נתונים מלפני ${ageDays} ימים)`)
      }
    }

    const hasAnySource =
      enabledBankConnections.length > 0 ||
      latestSyncByBankProvider.size > 0 ||
      hasConnectedIbkr ||
      hasPension

    if (staleReasons.length > 0) {
      checks.push({
        id: 'stale_data_sources',
        severity: 'warning',
        title: 'מקורות נתונים לא עדכניים',
        detail: `${staleReasons.join(' · ')}.`,
        actionPath: '/sources',
        actionLabel: 'סנכרון ועדכון',
      })
    } else if (hasAnySource) {
      checks.push({
        id: 'stale_data_sources',
        severity: 'ok',
        title: 'מקורות הנתונים עדכניים',
        detail: 'כל מקורות הבנק, ההשקעות והפנסיה מעודכנים בטווח התקין.',
        actionPath: '/sources',
        actionLabel: 'מקורות נתונים',
      })
    }

    // -----------------------------------------------------------------------
    // 3. Missing market prices / FX rates
    // -----------------------------------------------------------------------
    const missingEquitySymbols = new Set<string>()
    const missingBrokerageSymbols = new Set<string>()
    const missingFxCurrencies = new Set<string>()
    let hasMarketExposure = false

    const activeGrants = portfolio.equityGrants.filter(
      (grant) => grant.heldVestedShares > 0 || grant.unvestedShares > 0,
    )
    for (const grant of activeGrants) {
      hasMarketExposure = true
      const sym = grant.employerSymbol.trim().toUpperCase()
      const quote = symbolPrices.get(sym)
      const quoteAgeDays = quote
        ? daysBetweenIso(quote.reportDate, todayIso)
        : null
      if (
        !quote ||
        quote.price <= 0 ||
        (quoteAgeDays !== null && quoteAgeDays > QUOTE_STALE_DAYS)
      ) {
        missingEquitySymbols.add(sym)
      }
      const quoteCurrency = normalizeProviderCurrency(
        quote?.currency ?? grant.grantPriceCurrency ?? 'USD',
      )
      if (quoteCurrency !== 'ILS' && !fxRatesToIls[quoteCurrency]) {
        missingFxCurrencies.add(quoteCurrency)
      }
    }

    for (const pos of portfolio.positions) {
      if (pos.quantity <= 0) continue
      hasMarketExposure = true
      const sym = pos.symbol.trim().toUpperCase()
      const quote = symbolPrices.get(sym)
      const quoteAgeDays = quote
        ? daysBetweenIso(quote.reportDate, todayIso)
        : null
      const hasFreshQuote =
        Boolean(quote && quote.price > 0) &&
        (quoteAgeDays === null || quoteAgeDays <= QUOTE_STALE_DAYS)
      const hasPositionMark =
        pos.marketValue > 0 || (pos.markPrice !== undefined && pos.markPrice > 0)
      if (!hasPositionMark && !hasFreshQuote) {
        missingBrokerageSymbols.add(sym)
      }
      const ccy = normalizeProviderCurrency(pos.currency)
      if (ccy !== 'ILS' && !fxRatesToIls[ccy]) {
        missingFxCurrencies.add(ccy)
      }
    }

    for (const acct of portfolio.brokerageAccounts) {
      const ccy = normalizeProviderCurrency(acct.baseCurrency)
      if (ccy !== 'ILS') {
        hasMarketExposure = true
        if (!fxRatesToIls[ccy]) {
          missingFxCurrencies.add(ccy)
        }
      }
    }

    for (const acct of accounts) {
      const ccy = normalizeProviderCurrency(acct.currency)
      if (ccy !== 'ILS' && acct.balance !== undefined) {
        hasMarketExposure = true
        if (!fxRatesToIls[ccy]) {
          missingFxCurrencies.add(ccy)
        }
      }
    }

    const missingSymbols = Array.from(
      new Set([...missingEquitySymbols, ...missingBrokerageSymbols]),
    ).sort()
    const missingCurrencies = Array.from(missingFxCurrencies).sort()

    if (missingSymbols.length > 0 || missingCurrencies.length > 0) {
      const parts: Array<string> = []
      if (missingSymbols.length > 0) {
        parts.push(`חסר מחיר שוק עדכני עבור ${missingSymbols.join(', ')}`)
      }
      if (missingCurrencies.length > 0) {
        parts.push(`חסר שער המרה עבור ${missingCurrencies.join(', ')}`)
      }
      const equityOnly =
        missingEquitySymbols.size > 0 &&
        missingBrokerageSymbols.size === 0 &&
        missingCurrencies.length === 0
      checks.push({
        id: 'missing_market_prices',
        severity: 'warning',
        title: 'חסרים שערי מניות או מט״ח לחישוב ההון',
        detail: `${parts.join(' · ')} — חישוב סך ההון עלול להיות חלקי.`,
        actionPath: equityOnly ? '/equity' : '/investments',
        actionLabel: equityOnly ? 'עדכון שערי מניות' : 'עדכון שערים',
      })
    } else if (hasMarketExposure) {
      checks.push({
        id: 'missing_market_prices',
        severity: 'ok',
        title: 'שערי שוק ומט״ח זמינים',
        detail: 'כל שערי ההמרה והמניות הדרושים לחישוב ההון מעודכנים.',
        actionPath: '/investments',
        actionLabel: 'תיק השקעות',
      })
    }

    // -----------------------------------------------------------------------
    // 4. Uncategorized transactions backlog (> 15 in last 30 days, non-excluded)
    // -----------------------------------------------------------------------
    const windowStartIso = shiftIsoDay(todayIso, -UNCATEGORIZED_WINDOW_DAYS)
    const sqlStartIso = shiftIsoDay(windowStartIso, -1)
    const sqlEndIso = shiftIsoDay(todayIso, 2)
    const recentTxns = ctx.db
      .select({
        date: normalizedTransactions.date,
        householdCategory: normalizedTransactions.householdCategory,
        autoCategory: normalizedTransactions.autoCategory,
        providerCategory: normalizedTransactions.providerCategory,
        householdExcluded: normalizedTransactions.householdExcluded,
        autoExcluded: normalizedTransactions.autoExcluded,
      })
      .from(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          gte(normalizedTransactions.date, sqlStartIso),
          lt(normalizedTransactions.date, sqlEndIso),
        ),
      )
      .all()
      .filter((txn) => {
        const day = toIsraelDateKey(txn.date)
        return day >= windowStartIso && day <= todayIso
      })

    let uncategorizedCount = 0
    for (const txn of recentTxns) {
      const isExcluded = Boolean(txn.householdExcluded ?? txn.autoExcluded)
      if (isExcluded) continue
      const resolvedCat =
        txn.householdCategory?.trim() ||
        txn.autoCategory?.trim() ||
        txn.providerCategory?.trim() ||
        null
      if (!resolvedCat) {
        uncategorizedCount += 1
      }
    }

    if (uncategorizedCount > UNCATEGORIZED_BACKLOG_THRESHOLD) {
      checks.push({
        id: 'uncategorized_backlog',
        severity: 'warning',
        title: `${uncategorizedCount} תנועות ללא קטגוריה ב־30 הימים האחרונים`,
        detail:
          'סיווג תנועות ויצירת כללי סיווג משפרים את דיוק התזרים החודשי והתובנות.',
        actionPath: '/transactions',
        actionLabel: 'לסיווג תנועות',
      })
    } else if (recentTxns.length > 0) {
      checks.push({
        id: 'uncategorized_backlog',
        severity: 'ok',
        title: 'סיווג התנועות מסודר',
        detail:
          uncategorizedCount === 0
            ? 'כל התנועות מ־30 הימים האחרונים משויכות לקטגוריה.'
            : `${uncategorizedCount} תנועות בלבד ללא קטגוריה ב־30 הימים האחרונים.`,
        actionPath: '/transactions',
        actionLabel: 'לתנועות',
      })
    }

    checks.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])

    const warningCount = checks.filter((c) => c.severity === 'warning').length
    const infoCount = checks.filter((c) => c.severity === 'info').length

    return {
      status: warningCount > 0 ? 'attention' : 'healthy',
      warningCount,
      infoCount,
      checks,
    }
  },
)
