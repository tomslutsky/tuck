import { randomUUID } from 'node:crypto'
import {
  compareScenarios,
  computeSyncPlan,
  getCardSettlementDiscrepancies,
  getMonthlyCashFlow,
  getNetWealthBreakdown,
  getPensionOverview,
  getPortfolioOverview,
  getTransactionsByIds,
  listAccounts,
  listCashflowEarmarks,
  listCategoryRules,
  listRecurringCharges,
  searchTransactionsWithSummary,
  simulateTax,
} from '@tuck/backend'
import { TUCK_PROPOSAL_KIND } from '@tuck/shared'
import {
  buildCashflowTargetsProposal,
  buildCategoryRuleProposal,
  buildDataSyncProposal,
  buildEarmarkChangeProposal,
  buildEquityGrantUpdateProposal,
  buildSettingsUpdateProposal,
} from './proposals.ts'
import type {
  TuckProposalAdapter,
  TuckReadAdapter,
  ProposeCashflowTargetsInput,
  ProposeCategoryRuleInput,
  ProposeDataSyncInput,
  ProposeEarmarkChangeInput,
  ProposeEquityGrantUpdateInput,
  ProposeSettingsUpdateInput,
  ProposeTransactionUpdateItemInput,
  ProposeTransactionUpdatesInput,
  SearchTransactionsFilter,
} from './server.ts'
import type {
  AccountSummaryDto,
  CardSettlementDiscrepanciesDto,
  CashflowEarmarkDto,
  CompareScenariosInput,
  MonthlyCashFlowDto,
  NetWealthBreakdownDto,
  NetWealthInput,
  PensionOverviewDto,
  PortfolioOverviewDto,
  RecurringChargesResultDto,
  RunQueryFn,
  ScenarioComparisonDto,
  TransactionItemDto,
} from '@tuck/backend'
import type {
  BatchUpdateTransactionsProposal,
  DeleteCategoryRuleProposal,
  DeleteEarmarkProposal,
  NormalizedAccountKind,
  RawIngestionProvider,
  RunDataSyncProposal,
  SetCategoryTargetsProposal,
  SetEarmarkOverrideProposal,
  TransactionHouseholdPatch,
  TransactionProposalState,
  TransactionUpdateProposalItem,
  UpdateEquityGrantProposal,
  UpdateHouseholdSettingsProposal,
  UpsertCategoryRuleProposal,
  UpsertEarmarkProposal,
} from '@tuck/shared'

/**
 * Redacts potential PII/identifiers from free-text bank descriptions & names:
 * - Israeli & international IBANs (compact or space/hyphen-separated)
 * - Space/hyphen-separated 15-16 digit card numbers
 * - Email addresses
 * - Phone numbers / 7+ digit sequences (account numbers, Teudat Zehut, card numbers)
 */
export function redactSensitiveText(input: string) {
  return input
    .replace(/\bIL(?:[\s-]?\d){21}\b/gi, '[REDACTED-IBAN]')
    .replace(
      /\b[A-Z]{2}\d{2}(?:[\s-][A-Z0-9]{4}){3,7}(?:[\s-][A-Z0-9]{1,4})?\b/g,
      '[REDACTED-IBAN]',
    )
    .replace(/\b(?:\d{4}[\s-]){3}\d{4}\b/g, '[REDACTED-CARD]')
    .replace(/\b\d{4}[\s-]\d{6}[\s-]\d{5}\b/g, '[REDACTED-CARD]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED-EMAIL]')
    .replace(/\b0?5\d[- ]?\d{3}[- ]?\d{4}\b/g, '[REDACTED-PHONE]')
    .replace(/\b\d{2,4}[-/]\d{3,4}[-/]\d{4,8}\b/g, '[REDACTED-ACCT]')
    .replace(/\b\d{7,}\b/g, '[REDACTED-ID]')
    .trim()
}

export function createAliasMap(
  prefix: string,
  seedKeys: ReadonlyArray<string> = [],
) {
  const map = new Map<string, string>()
  const sortedUnique = Array.from(
    new Set(seedKeys.map((k) => k.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b))
  for (const key of sortedUnique) {
    map.set(key, `${prefix} #${map.size + 1}`)
  }
  return (rawKey: string) => {
    const key = rawKey.trim()
    const existing = map.get(key)
    if (existing) return existing
    const alias = `${prefix} #${map.size + 1}`
    map.set(key, alias)
    return alias
  }
}

export type {
  TuckProposalAdapter,
  TuckReadAdapter,
  ProposeTransactionUpdateItemInput,
  ProposeTransactionUpdatesInput,
  SearchTransactionsFilter,
}

export interface SanitizedAccountDto {
  provider: RawIngestionProvider
  accountAlias: string
  currency: string
  balance?: number
  balanceDate?: string
  cardFrame?: number
  cardType?: 'bankIssued' | 'companyIssued'
  accountKind?: NormalizedAccountKind
  savingsAccount?: boolean
  earliestCoveredDate?: string
  latestCoveredDate?: string
  lastSuccessfulSyncAt: string
}

export interface SanitizedTransactionDto {
  id: string
  date: string
  processedDate: string
  provider: RawIngestionProvider
  accountAlias: string
  description: string
  chargedAmount: number
  chargedCurrency: string
  originalAmount: number
  originalCurrency: string
  status: 'completed' | 'pending'
  type: 'normal' | 'installments'
  installments?: { number: number; total: number }
  category: string
  categorySource:
    | 'household'
    | 'rule'
    | 'heuristic'
    | 'provider'
    | 'uncategorized'
  excluded: boolean
  oneOff: boolean
  hasEarmark: boolean
}

export interface SearchTransactionsResult {
  matchedCount: number
  returnedCount: number
  truncated: boolean
  totalsByCurrency: Record<
    string,
    {
      net: number
      outflows: number
      inflows: number
    }
  >
  transactions: Array<SanitizedTransactionDto>
}

export interface SanitizedEarmarkDto
  extends Omit<CashflowEarmarkDto, 'notes'> {}

export interface SanitizedMonthlyCashFlowDto
  extends Omit<MonthlyCashFlowDto, 'earmarks' | 'openInstallments' | 'excluded'> {
  earmarks: Omit<MonthlyCashFlowDto['earmarks'], 'items'> & {
    items: Array<SanitizedEarmarkDto>
  }
  openInstallments: Omit<MonthlyCashFlowDto['openInstallments'], 'items'> & {
    items: Array<
      Omit<MonthlyCashFlowDto['openInstallments']['items'][number], 'id'>
    >
  }
  excluded: Omit<MonthlyCashFlowDto['excluded'], 'items'> & {
    items: Array<Omit<MonthlyCashFlowDto['excluded']['items'][number], 'id'>>
  }
  caveats?: Array<string>
}

export interface SanitizedCategoryRuleDto {
  id: string
  matchKey: string
  sampleDescription: string
  category: string
  excluded: boolean
}

export interface SanitizedPortfolioOverviewDto {
  brokerageAccounts: Array<{
    provider: string
    accountAlias: string
    baseCurrency: string
    navInBase?: number
    navDate?: string
    lastSuccessfulSyncAt: string
  }>
  cashBalances: Array<{
    provider: string
    accountAlias: string
    currency: string
    endingCash: number
    settledCash?: number
    accruedDividends?: number
    asOfDate: string
  }>
  positions: Array<{
    provider: string
    accountAlias: string
    symbol: string
    description?: string
    assetCategory?: string
    currency: string
    quantity: number
    costBasis?: number
    markPrice?: number
    marketValue?: number
    unrealizedPnl?: number
    restrictionStatus: string
    asOfDate: string
  }>
  fxRates: PortfolioOverviewDto['fxRates']
  symbolPrices: PortfolioOverviewDto['symbolPrices']
  equityGrants: Array<{
    grantRowId: string
    provider: 'schwab' | 'trustee'
    grantAlias: string
    employerSymbol: string
    grantType: string
    grantDate?: string
    grantPrice?: number
    grantPriceCurrency?: string
    totalShares: number
    vestedShares: number
    unvestedShares: number
    soldShares: number
    heldVestedShares: number
    section102LockupDate?: string
    tranches: Array<{
      vestDate: string
      shares: number
      status: string
      fmvAtVest?: number
      currency?: string
      taxWithheldShares?: number
      taxWithheldAmount?: number
      netSharesDelivered?: number
      section102ReleaseDate?: string
    }>
  }>
  equitySummary: PortfolioOverviewDto['equitySummary']
}

export interface SanitizedPensionOverviewDto {
  accounts: Array<{
    policyAlias: string
    providerName: string
    productType: PensionOverviewDto['accounts'][number]['productType']
    wealthBucket: PensionOverviewDto['accounts'][number]['wealthBucket']
    planName: string
    status: 'active' | 'inactive'
    asOfDate: string
    joinDate?: string
    liquidityDate?: string
    balance: number
    currency: string
    feeDepositPct?: number
    feeAccumulationPct?: number
    ytdReturnPct?: number
    expectedMonthlyPension?: number
    expectedRetirementBalance?: number
    tracks: PensionOverviewDto['accounts'][number]['tracks']
  }>
  totals: PensionOverviewDto['totals']
  lastImportedAt?: string
  asOfDate?: string
}

export interface HouseholdOverviewResult {
  asOfIso: string
  fxRatesToIls: Record<string, { rate: number; asOfDate: string }>
  netWorthIls: {
    bankAndCashIls: number
    brokerageCashIls: number
    brokeragePositionsIls: number
    vestedEquityIls: number
    pensionAccessibleIls: number
    pensionLockedMediumTermIls: number
    pensionRetirementIls: number
    totalIls: number
    unvestedEquitySharesExcluded: number
  }
  accountCounts: {
    bankAndCard: number
    brokerage: number
    equityGrants: number
    pension: number
  }
  syncFreshness: {
    bankAndCardProviders: Array<{
      provider: string
      lastSyncAt?: string
      latestCoveredDate?: string
    }>
    pensionAsOfDate?: string
    recentBatchCount: number
  }
  caveats: Array<string>
}

export interface SanitizedNetWealthDto
  extends Omit<
    NetWealthBreakdownDto,
    'brokerage' | 'equity' | 'pension' | 'manual'
  > {
  brokerage: Omit<NetWealthBreakdownDto['brokerage'], 'positions'> & {
    positions: Array<
      Omit<
        NetWealthBreakdownDto['brokerage']['positions'][number],
        'id' | 'accountNumber'
      > & { accountAlias: string }
    >
  }
  equity: Omit<NetWealthBreakdownDto['equity'], 'grants'> & {
    grants: Array<
      Omit<NetWealthBreakdownDto['equity']['grants'][number], 'id' | 'grantId'> & {
        grantAlias: string
      }
    >
  }
  pension: Omit<NetWealthBreakdownDto['pension'], 'accounts'> & {
    accounts: Array<
      Omit<
        NetWealthBreakdownDto['pension']['accounts'][number],
        'id' | 'accountKey'
      > & { policyAlias: string }
    >
  }
  manual: Omit<NetWealthBreakdownDto['manual'], 'items'> & {
    items: Array<
      Omit<NetWealthBreakdownDto['manual']['items'][number], 'id'>
    >
  }
}

export interface BackendReadAdapter extends TuckReadAdapter {
  getHouseholdOverview: () => HouseholdOverviewResult
  getNetWealth: (input?: NetWealthInput) => SanitizedNetWealthDto
  compareScenarios: (input?: CompareScenariosInput) => ScenarioComparisonDto
  getMonthlyCashFlow: (
    month?: string,
    nowIso?: string,
  ) => SanitizedMonthlyCashFlowDto
  listAccounts: () => Array<SanitizedAccountDto>
  listEarmarks: () => Array<SanitizedEarmarkDto>
  listCategoryRules: () => Array<SanitizedCategoryRuleDto>
  listRecurringCharges: () => RecurringChargesResultDto
  getInvestmentsAndEquity: () => SanitizedPortfolioOverviewDto
  getPensionOverview: () => SanitizedPensionOverviewDto
  searchTransactions: (
    filter: SearchTransactionsFilter,
  ) => SearchTransactionsResult
}

export interface BackendProposalAdapter extends TuckProposalAdapter {
  proposeTransactionUpdates: (
    input: ProposeTransactionUpdatesInput,
  ) => BatchUpdateTransactionsProposal
  proposeCategoryRule: (
    input: ProposeCategoryRuleInput,
  ) => UpsertCategoryRuleProposal | DeleteCategoryRuleProposal
  proposeCashflowTargets: (
    input: ProposeCashflowTargetsInput,
  ) => SetCategoryTargetsProposal
  proposeEarmarkChange: (
    input: ProposeEarmarkChangeInput,
  ) =>
    | UpsertEarmarkProposal
    | SetEarmarkOverrideProposal
    | DeleteEarmarkProposal
  proposeSettingsUpdate: (
    input: ProposeSettingsUpdateInput,
  ) => UpdateHouseholdSettingsProposal
  proposeDataSync: (input: ProposeDataSyncInput) => RunDataSyncProposal
  proposeEquityGrantUpdate: (
    input: ProposeEquityGrantUpdateInput,
  ) => UpdateEquityGrantProposal
}

function buildFxLookup(portfolio: PortfolioOverviewDto) {
  const map: Record<string, { rate: number; asOfDate: string }> = {
    ILS: { rate: 1, asOfDate: new Date().toISOString().slice(0, 10) },
  }
  for (const fx of portfolio.fxRates) {
    if (fx.rate <= 0) continue
    const base = normalizeCurrencyCode(fx.fromCurrency)
    const quote = normalizeCurrencyCode(fx.toCurrency)
    if (quote === 'ILS' && !(base in map)) {
      map[base] = { rate: fx.rate, asOfDate: fx.reportDate }
    } else if (base === 'ILS' && !(quote in map)) {
      map[quote] = { rate: 1 / fx.rate, asOfDate: fx.reportDate }
    }
  }
  return map
}

function normalizeCurrencyCode(currency: string | undefined) {
  const trimmed = (currency ?? 'ILS').trim()
  if (!trimmed || trimmed === '₪' || trimmed.toUpperCase() === 'NIS') {
    return 'ILS'
  }
  return trimmed.toUpperCase()
}

function toIls(
  amount: number,
  currency: string | undefined,
  fxRates: Record<string, { rate: number; asOfDate: string }>,
  missingCurrencies: Set<string>,
) {
  const code = normalizeCurrencyCode(currency)
  if (code === 'ILS') return amount
  const quote = fxRates[code]
  if (!quote) {
    missingCurrencies.add(code)
    return 0
  }
  return amount * quote.rate
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

const ILS_WHOLE_FMT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

function formatCardDiscrepancyCaveat(
  discrepancy: CardSettlementDiscrepanciesDto,
): string | null {
  if (!discrepancy.hasDiscrepancy) return null
  const bankStr = ILS_WHOLE_FMT.format(Math.round(discrepancy.bankCardDebitsIls))
  const cardStr = ILS_WHOLE_FMT.format(Math.round(discrepancy.knownCardSpendIls))
  const gapStr = ILS_WHOLE_FMT.format(Math.round(discrepancy.unmatchedGapIls))
  const issuerParts = discrepancy.missingIssuers
    .filter((item) => item.issuer !== 'unknown')
    .map(
      (item) =>
        `${item.issuer} (₪${ILS_WHOLE_FMT.format(Math.round(item.gapIls))})`,
    )
  const issuerSuffix =
    issuerParts.length > 0 ? ` Affected issuers: ${issuerParts.join(', ')}.` : ''
  return `Bank statements show ₪${bankStr} in credit card debits (${discrepancy.windowLabel}), but connected cards only account for ₪${cardStr} (gap of ₪${gapStr} — possibly an unconnected spouse or secondary card).${issuerSuffix}`
}

function effectiveCategory(tx: TransactionItemDto): {
  category: string
  source: SanitizedTransactionDto['categorySource']
} {
  if (tx.household?.category) {
    return { category: tx.household.category, source: 'household' }
  }
  if (tx.autoCategory) {
    return {
      category: tx.autoCategory,
      source: tx.autoCategorySource ?? 'heuristic',
    }
  }
  return { category: 'לא מסווג', source: 'uncategorized' }
}

function sanitizeEarmark(item: CashflowEarmarkDto): SanitizedEarmarkDto {
  const { notes: _notes, ...rest } = item
  return {
    ...rest,
    name: redactSensitiveText(rest.name),
  }
}

function sanitizeAccount(
  acc: AccountSummaryDto,
  aliasFor: (key: string) => string,
): SanitizedAccountDto {
  return {
    provider: acc.provider,
    accountAlias: aliasFor(`${acc.provider}:${acc.accountNumber}`),
    currency: acc.currency ?? 'ILS',
    balance: acc.balance,
    balanceDate: acc.balanceDate,
    cardFrame: acc.cardFrame,
    cardType: acc.cardType,
    accountKind: acc.accountKind,
    savingsAccount: acc.savingsAccount,
    earliestCoveredDate: acc.earliestCoveredDate,
    latestCoveredDate: acc.latestCoveredDate,
    lastSuccessfulSyncAt: new Date(acc.lastSuccessfulSyncAt).toISOString(),
  }
}

export function sanitizeTransaction(
  tx: TransactionItemDto,
  aliasFor: (key: string) => string,
): SanitizedTransactionDto {
  const cat = effectiveCategory(tx)
  const excluded = tx.household?.excluded ?? tx.autoExcluded ?? false
  return {
    id: tx.id,
    date: tx.date,
    processedDate: tx.processedDate,
    provider: tx.provider,
    accountAlias: aliasFor(`${tx.provider}:${tx.accountNumber}`),
    description: redactSensitiveText(tx.description),
    chargedAmount: tx.chargedAmount,
    chargedCurrency: tx.chargedCurrency ?? tx.originalCurrency ?? 'ILS',
    originalAmount: tx.originalAmount,
    originalCurrency: tx.originalCurrency,
    status: tx.status,
    type: tx.type,
    installments: tx.installments,
    category: cat.category,
    categorySource: cat.source,
    excluded,
    oneOff: Boolean(tx.household?.oneOff),
    hasEarmark: Boolean(tx.household?.earmarkId),
  }
}

export function createBackendReadAdapter(
  runQuery: RunQueryFn,
): BackendReadAdapter {
  const buildAccountAliasMap = () => {
    const accounts = runQuery(listAccounts)
    return {
      accounts,
      aliasFor: createAliasMap(
        'account',
        accounts.map((acc) => `${acc.provider}:${acc.accountNumber}`),
      ),
    }
  }

  const buildBrokerageAliasMap = (portfolio: PortfolioOverviewDto) =>
    createAliasMap('brokerage', [
      ...portfolio.brokerageAccounts.map(
        (acc) => `${acc.provider}:${acc.accountNumber}`,
      ),
      ...portfolio.cashBalances.map(
        (cash) => `${cash.provider}:${cash.accountNumber}`,
      ),
      ...portfolio.positions.map(
        (pos) => `${pos.provider}:${pos.accountNumber}`,
      ),
    ])

  const buildGrantAliasMap = (portfolio: PortfolioOverviewDto) =>
    createAliasMap(
      'grant',
      portfolio.equityGrants.map((g) => g.grantId),
    )

  const buildPolicyAliasMap = (pension: PensionOverviewDto) =>
    createAliasMap(
      'policy',
      pension.accounts.map((acc) => acc.accountKey || acc.policyNumber),
    )

  return {
    getHouseholdOverview() {
      const wealth = runQuery(getNetWealthBreakdown, {})
      const accounts = runQuery(listAccounts)
      const portfolio = runQuery(getPortfolioOverview)
      const pension = runQuery(getPensionOverview)
      const syncPlan = runQuery(computeSyncPlan, {})

      const caveats = [...wealth.caveats]
      if (wealth.equity.unvestedSharesExcluded > 0) {
        caveats.push(
          `Unvested employee shares (${wealth.equity.unvestedSharesExcluded}) are excluded from current net worth.`,
        )
      }
      const cardDiscrepancies = runQuery(getCardSettlementDiscrepancies, {})
      const cardCaveat = formatCardDiscrepancyCaveat(cardDiscrepancies)
      if (cardCaveat) {
        caveats.push(cardCaveat)
      }

      return {
        asOfIso: new Date().toISOString(),
        fxRatesToIls: wealth.fxRatesToIls,
        netWorthIls: {
          bankAndCashIls: wealth.bank.totalNetIls,
          brokerageCashIls: wealth.brokerage.cashIls,
          brokeragePositionsIls: wealth.brokerage.positionsGrossIls,
          vestedEquityIls: wealth.equity.totalVestedGrossIls,
          pensionAccessibleIls: wealth.pension.accessibleGrossIls,
          pensionLockedMediumTermIls: wealth.pension.hishtalmutLockedIls,
          pensionRetirementIls: wealth.pension.retirementGrossIls,
          totalIls: wealth.totals.grossTotalIls,
          unvestedEquitySharesExcluded: wealth.equity.unvestedSharesExcluded,
        },
        accountCounts: {
          bankAndCard: accounts.length,
          brokerage: portfolio.brokerageAccounts.length,
          equityGrants: portfolio.equityGrants.length,
          pension: pension.accounts.length,
        },
        syncFreshness: {
          bankAndCardProviders: syncPlan.providers
            .filter((p) => p.lastSuccessfulSyncAt || p.latestCoveredDate)
            .map((p) => ({
              provider: p.provider,
              lastSyncAt: p.lastSuccessfulSyncAt
                ? new Date(p.lastSuccessfulSyncAt).toISOString()
                : undefined,
              latestCoveredDate: p.latestCoveredDate ?? undefined,
            })),
          connections: (syncPlan.connections ?? []).map((c) => ({
            connectionId: c.connectionId,
            provider: c.provider,
            label: c.label ? redactSensitiveText(c.label) : undefined,
            enabled: c.enabled,
            lastSyncAt: c.lastSuccessfulSyncAt
              ? new Date(c.lastSuccessfulSyncAt).toISOString()
              : undefined,
            latestCoveredDate: c.latestCoveredDate ?? undefined,
          })),
          pensionAsOfDate: pension.asOfDate,
          recentBatchCount: portfolio.recentBatches.length,
        },
        caveats,
      }
    },

    getNetWealth(input) {
      const raw = runQuery(getNetWealthBreakdown, input ?? {})
      const portfolio = runQuery(getPortfolioOverview)
      const pension = runQuery(getPensionOverview)
      const brokerageAlias = buildBrokerageAliasMap(portfolio)
      const grantAlias = buildGrantAliasMap(portfolio)
      const policyAlias = buildPolicyAliasMap(pension)

      return {
        ...raw,
        brokerage: {
          ...raw.brokerage,
          positions: raw.brokerage.positions.map(
            ({ id: _id, accountNumber, ...pos }) => ({
              ...pos,
              accountAlias: brokerageAlias(`${pos.provider}:${accountNumber}`),
            }),
          ),
        },
        equity: {
          ...raw.equity,
          grants: raw.equity.grants.map(({ id: _id, grantId, ...g }) => ({
            ...g,
            grantAlias: grantAlias(grantId),
          })),
        },
        pension: {
          ...raw.pension,
          accounts: raw.pension.accounts.map(
            ({ id: _id, accountKey, ...acc }) => ({
              ...acc,
              policyAlias: policyAlias(accountKey),
            }),
          ),
        },
        manual: {
          ...raw.manual,
          items: raw.manual.items.map(({ id: _id, name, ...item }) => ({
            ...item,
            name: redactSensitiveText(name),
          })),
        },
      }
    },

    compareScenarios(input) {
      const result = runQuery(compareScenarios, input ?? {})
      return {
        ...result,
        scenarios: result.scenarios.map((s) => ({
          ...s,
          name: redactSensitiveText(s.name),
          notes: s.notes ? redactSensitiveText(s.notes) : null,
        })),
      }
    },

    simulateIsraeliTax(input) {
      return runQuery(simulateTax, input ?? {})
    },

    getMonthlyCashFlow(month, nowIso) {
      const cf = runQuery(getMonthlyCashFlow, { month, nowIso })
      const cardDiscrepancies = runQuery(getCardSettlementDiscrepancies, {
        month: cf.monthKey,
      })
      const cardCaveat = formatCardDiscrepancyCaveat(cardDiscrepancies)
      return {
        ...cf,
        // Inferred employment changes stay on the desktop and encrypted mobile channel.
        income: {
          actual: cf.income.actual,
          expected: cf.income.expected,
          avg3m: cf.income.avg3m,
          source: cf.income.source,
        },
        earmarks: {
          ...cf.earmarks,
          items: cf.earmarks.items.map(sanitizeEarmark),
        },
        openInstallments: {
          ...cf.openInstallments,
          items: cf.openInstallments.items.map(({ id: _id, ...item }) => ({
            ...item,
            description: redactSensitiveText(item.description),
          })),
        },
        excluded: {
          ...cf.excluded,
          items: cf.excluded.items.map(({ id: _id, ...item }) => ({
            ...item,
            description: redactSensitiveText(item.description),
          })),
        },
        ...(cardCaveat ? { caveats: [cardCaveat] } : {}),
      }
    },

    listAccounts() {
      const { accounts, aliasFor } = buildAccountAliasMap()
      return accounts.map((acc) => sanitizeAccount(acc, aliasFor))
    },

    listEarmarks() {
      return runQuery(getMonthlyCashFlow, {}).earmarks.items.map(
        sanitizeEarmark,
      )
    },

    listCategoryRules() {
      return runQuery(listCategoryRules).map((r) => ({
        id: r.id,
        matchKey: redactSensitiveText(r.matchKey),
        sampleDescription: redactSensitiveText(r.sampleDescription),
        category: r.category,
        excluded: Boolean(r.excluded),
      }))
    },

    listRecurringCharges() {
      const result = runQuery(listRecurringCharges, {})
      return {
        summary: result.summary,
        items: result.items.map((item) => ({
          ...item,
          merchantKey: redactSensitiveText(item.merchantKey),
          displayName: redactSensitiveText(item.displayName),
        })),
      }
    },

    getInvestmentsAndEquity() {
      const portfolio = runQuery(getPortfolioOverview)
      const acctAlias = buildBrokerageAliasMap(portfolio)
      const grantAlias = buildGrantAliasMap(portfolio)

      return {
        brokerageAccounts: portfolio.brokerageAccounts.map((acc) => ({
          provider: acc.provider,
          accountAlias: acctAlias(`${acc.provider}:${acc.accountNumber}`),
          baseCurrency: acc.baseCurrency,
          navInBase: acc.navInBase,
          navDate: acc.navDate,
          lastSuccessfulSyncAt: new Date(acc.lastSuccessfulSyncAt).toISOString(),
        })),
        cashBalances: portfolio.cashBalances.map((cash) => ({
          provider: cash.provider,
          accountAlias: acctAlias(`${cash.provider}:${cash.accountNumber}`),
          currency: cash.currency,
          endingCash: cash.endingCash,
          settledCash: cash.settledCash,
          accruedDividends: cash.accruedDividends,
          asOfDate: cash.asOfDate,
        })),
        positions: portfolio.positions.map((pos) => ({
          provider: pos.provider,
          accountAlias: acctAlias(`${pos.provider}:${pos.accountNumber}`),
          symbol: pos.symbol,
          description: pos.description
            ? redactSensitiveText(pos.description)
            : undefined,
          assetCategory: pos.assetCategory,
          currency: pos.currency,
          quantity: pos.quantity,
          costBasis: pos.costBasis,
          markPrice: pos.markPrice,
          marketValue: pos.marketValue,
          unrealizedPnl: pos.unrealizedPnl,
          restrictionStatus: pos.restrictionStatus,
          asOfDate: pos.asOfDate,
        })),
        fxRates: portfolio.fxRates,
        symbolPrices: portfolio.symbolPrices,
        equityGrants: portfolio.equityGrants.map((g) => ({
          grantRowId: g.id,
          provider: g.provider,
          grantAlias: grantAlias(g.grantId),
          employerSymbol: g.employerSymbol,
          grantType: g.grantType,
          grantDate: g.grantDate,
          grantPrice: g.grantPrice,
          grantPriceCurrency: g.grantPriceCurrency,
          totalShares: g.totalShares,
          vestedShares: g.vestedShares,
          unvestedShares: g.unvestedShares,
          soldShares: g.soldShares,
          heldVestedShares: g.heldVestedShares,
          section102LockupDate: g.section102LockupDate,
          tranches: g.tranches.map((t) => ({
            vestDate: t.vestDate,
            shares: t.shares,
            status: t.status,
            fmvAtVest: t.fmvAtVest,
            currency: t.currency,
            taxWithheldShares: t.taxWithheldShares,
            taxWithheldAmount: t.taxWithheldAmount,
            netSharesDelivered: t.netSharesDelivered,
            section102ReleaseDate: t.section102ReleaseDate,
          })),
        })),
        equitySummary: portfolio.equitySummary,
      }
    },

    getPensionOverview() {
      const pension = runQuery(getPensionOverview)
      const policyAlias = buildPolicyAliasMap(pension)
      return {
        accounts: pension.accounts.map((acc) => ({
          policyAlias: policyAlias(acc.accountKey || acc.policyNumber),
          providerName: acc.providerName,
          productType: acc.productType,
          wealthBucket: acc.wealthBucket,
          planName: acc.planName,
          status: acc.status,
          asOfDate: acc.asOfDate,
          joinDate: acc.joinDate,
          liquidityDate: acc.liquidityDate,
          balance: acc.balance,
          currency: acc.currency,
          feeDepositPct: acc.feeDepositPct,
          feeAccumulationPct: acc.feeAccumulationPct,
          ytdReturnPct: acc.ytdReturnPct,
          expectedMonthlyPension: acc.expectedMonthlyPension,
          expectedRetirementBalance: acc.expectedRetirementBalance,
          tracks: acc.tracks,
        })),
        totals: pension.totals,
        lastImportedAt: pension.lastImportedAt
          ? new Date(pension.lastImportedAt).toISOString()
          : undefined,
        asOfDate: pension.asOfDate,
      }
    },

    searchTransactions(filter) {
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200)
      const { aliasFor } = buildAccountAliasMap()
      const includeOneOffs = filter.includeOneOffs ?? true
      const includeExcluded = filter.includeExcluded ?? false

      const result = runQuery(searchTransactionsWithSummary, {
        provider: filter.provider,
        status: filter.status,
        search: filter.search,
        startDate: filter.startDate,
        endDate: filter.endDate,
        category: filter.category,
        categoryMatch: 'contains',
        excluded: includeExcluded ? undefined : false,
        oneOff: includeOneOffs ? undefined : false,
        minAmount: filter.minAmount,
        maxAmount: filter.maxAmount,
        limit,
      })

      const transactions = result.transactions.map((raw) =>
        sanitizeTransaction(raw, aliasFor),
      )

      return {
        matchedCount: result.matchedCount,
        returnedCount: transactions.length,
        truncated: result.matchedCount > transactions.length,
        totalsByCurrency: result.totalsByCurrency,
        transactions,
      }
    },
  }
}

export function createBackendProposalAdapter(
  runQuery: RunQueryFn,
): BackendProposalAdapter {
  const buildAccountAliasMap = () => {
    const accounts = runQuery(listAccounts)
    return {
      accounts,
      aliasFor: createAliasMap(
        'account',
        accounts.map((acc) => `${acc.provider}:${acc.accountNumber}`),
      ),
    }
  }

  return {
    proposeTransactionUpdates(input) {
      const reason = redactSensitiveText(input.reason)
      if (!reason) {
        throw new Error('Proposal reason is required')
      }
      if (input.updates.length === 0) {
        throw new Error('At least one transaction update is required')
      }
      if (input.updates.length > 200) {
        throw new Error(
          'Cannot propose updates for more than 200 transactions at once',
        )
      }

      const seenTxIds = new Set<string>()
      for (const upd of input.updates) {
        const id = upd.transactionId.trim()
        if (!id) {
          throw new Error('Each update must include a non-empty transactionId')
        }
        if (seenTxIds.has(id)) {
          throw new Error(`Duplicate transactionId in proposal: ${id}`)
        }
        seenTxIds.add(id)

        const hasChange =
          upd.oneOff !== undefined ||
          upd.category !== undefined ||
          upd.excluded !== undefined ||
          upd.earmarkId !== undefined ||
          upd.notes !== undefined
        if (!hasChange) {
          throw new Error(
            `Update for transaction ${id} must specify at least one field to change`,
          )
        }
      }

      const transactionIds = Array.from(seenTxIds)
      const fetched = runQuery(getTransactionsByIds, { transactionIds })
      const txById = new Map(fetched.map((t) => [t.id, t]))
      const missingTxIds = transactionIds.filter((id) => !txById.has(id))
      if (missingTxIds.length > 0) {
        throw new Error(`Transactions not found: ${missingTxIds.join(', ')}`)
      }

      const earmarks = runQuery(listCashflowEarmarks)
      const earmarkById = new Map(
        earmarks.map((e) => [e.id, redactSensitiveText(e.name)]),
      )
      const missingEarmarkIds: Array<string> = []
      for (const upd of input.updates) {
        if (typeof upd.earmarkId === 'string' && upd.earmarkId.trim()) {
          const eid = upd.earmarkId.trim()
          if (!earmarkById.has(eid)) {
            missingEarmarkIds.push(eid)
          }
        }
      }
      if (missingEarmarkIds.length > 0) {
        throw new Error(
          `Earmark not found: ${Array.from(new Set(missingEarmarkIds)).join(', ')}`,
        )
      }

      const portfolio = runQuery(getPortfolioOverview)
      const fxRates = buildFxLookup(portfolio)
      const missingCurrencies = new Set<string>()
      const { aliasFor } = buildAccountAliasMap()

      let totalAmountIls = 0
      const currencyTotals: Record<string, number> = {}
      const items: Array<TransactionUpdateProposalItem> = []

      for (const upd of input.updates) {
        const tx = txById.get(upd.transactionId.trim())!
        const currency = normalizeCurrencyCode(
          tx.chargedCurrency ?? tx.originalCurrency,
        )
        const amountIls = round2(
          toIls(tx.chargedAmount, currency, fxRates, missingCurrencies),
        )
        totalAmountIls = round2(totalAmountIls + amountIls)
        currencyTotals[currency] = round2(
          (currencyTotals[currency] ?? 0) + tx.chargedAmount,
        )

        const beforeCat = effectiveCategory(tx)
        const beforeExcluded = tx.household?.excluded ?? tx.autoExcluded ?? false
        const beforeOneOff = Boolean(tx.household?.oneOff)
        const beforeEarmarkId = tx.household?.earmarkId ?? null
        const beforeNotes = tx.household?.notes
          ? redactSensitiveText(tx.household.notes)
          : null

        const before: TransactionProposalState = {
          category: beforeCat.category,
          categorySource: beforeCat.source,
          oneOff: beforeOneOff,
          excluded: beforeExcluded,
          earmarkId: beforeEarmarkId,
          earmarkName: beforeEarmarkId
            ? (earmarkById.get(beforeEarmarkId) ?? null)
            : null,
          notes: beforeNotes,
        }

        const sanitizedPatch: TransactionHouseholdPatch = {
          ...(upd.oneOff !== undefined ? { oneOff: upd.oneOff } : {}),
          ...(upd.category !== undefined
            ? {
                category:
                  upd.category === null
                    ? null
                    : upd.category.trim() || null,
              }
            : {}),
          ...(upd.excluded !== undefined ? { excluded: upd.excluded } : {}),
          ...(upd.earmarkId !== undefined
            ? {
                earmarkId:
                  upd.earmarkId === null
                    ? null
                    : upd.earmarkId.trim() || null,
              }
            : {}),
          ...(upd.notes !== undefined
            ? {
                notes:
                  upd.notes === null
                    ? null
                    : redactSensitiveText(upd.notes) || null,
              }
            : {}),
        }

        const nextHouseholdCat =
          sanitizedPatch.category !== undefined
            ? sanitizedPatch.category
            : (tx.household?.category ?? null)
        let afterCat: {
          category: string
          source: TransactionProposalState['categorySource']
        }
        if (nextHouseholdCat) {
          afterCat = { category: nextHouseholdCat, source: 'household' }
        } else if (tx.autoCategory) {
          afterCat = {
            category: tx.autoCategory,
            source: tx.autoCategorySource ?? 'heuristic',
          }
        } else {
          afterCat = { category: 'לא מסווג', source: 'uncategorized' }
        }

        const afterOneOff =
          sanitizedPatch.oneOff !== undefined
            ? sanitizedPatch.oneOff
            : beforeOneOff
        const afterExcluded =
          sanitizedPatch.excluded !== undefined
            ? sanitizedPatch.excluded
            : beforeExcluded
        const afterEarmarkId =
          sanitizedPatch.earmarkId !== undefined
            ? sanitizedPatch.earmarkId
            : beforeEarmarkId
        const afterNotes =
          sanitizedPatch.notes !== undefined ? sanitizedPatch.notes : beforeNotes

        const after: TransactionProposalState = {
          category: afterCat.category,
          categorySource: afterCat.source,
          oneOff: afterOneOff,
          excluded: afterExcluded,
          earmarkId: afterEarmarkId,
          earmarkName: afterEarmarkId
            ? (earmarkById.get(afterEarmarkId) ?? null)
            : null,
          notes: afterNotes,
        }

        items.push({
          transactionId: tx.id,
          date: tx.date,
          description: redactSensitiveText(tx.description),
          provider: tx.provider,
          accountAlias: aliasFor(`${tx.provider}:${tx.accountNumber}`),
          chargedAmount: tx.chargedAmount,
          chargedCurrency: currency,
          amountIls,
          before,
          after,
          patch: sanitizedPatch,
        })
      }

      const warnings: Array<string> = []
      if (missingCurrencies.size > 0) {
        warnings.push(
          `Missing ILS FX rates for: ${Array.from(missingCurrencies).join(', ')}.`,
        )
      }

      return {
        kind: TUCK_PROPOSAL_KIND,
        action: 'batch_update_transactions',
        proposalId: randomUUID(),
        reason,
        summary: `${reason} (${items.length} תנועות)`,
        totalAmountIls,
        currencyTotals,
        itemCount: items.length,
        items,
        ...(warnings.length > 0 ? { warnings } : {}),
      }
    },

    proposeCategoryRule(input) {
      return buildCategoryRuleProposal(runQuery, redactSensitiveText, input)
    },

    proposeCashflowTargets(input) {
      return buildCashflowTargetsProposal(runQuery, redactSensitiveText, input)
    },

    proposeEarmarkChange(input) {
      return buildEarmarkChangeProposal(runQuery, redactSensitiveText, input)
    },

    proposeSettingsUpdate(input) {
      return buildSettingsUpdateProposal(runQuery, redactSensitiveText, input)
    },

    proposeDataSync(input) {
      return buildDataSyncProposal(runQuery, redactSensitiveText, input)
    },

    proposeEquityGrantUpdate(input) {
      return buildEquityGrantUpdateProposal(
        runQuery,
        redactSensitiveText,
        input,
      )
    },
  }
}
