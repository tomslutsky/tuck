import {
  rawIngestionProviderSchema,
  scenarioParamsSchema,
} from '@famfin/shared'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type {
  BatchUpdateTransactionsProposal,
  CompareScenariosInput,
  DeleteCategoryRuleProposal,
  DeleteEarmarkProposal,
  RawIngestionProvider,
  RunDataSyncProposal,
  SetCategoryTargetsProposal,
  SetEarmarkOverrideProposal,
  TransactionHouseholdPatch,
  UpdateEquityGrantProposal,
  UpdateHouseholdSettingsProposal,
  UpsertCategoryRuleProposal,
  UpsertEarmarkProposal,
} from '@famfin/shared'

export type MaybePromise<T> = T | Promise<T>

export interface NetWealthQueryInput {
  asOfDate?: string
  usdIlsShockPct?: number
  employerStockShockPct?: number
}

export interface SimulateIsraeliTaxInput {
  taxYear?: number
  baseAnnualGrossIls?: number
  creditPoints?: number
  ordinaryIncomeDeltaIls?: number
  capitalGainsDeltaIls?: number
  capitalGainsBaseRatePct?: number
}

export interface SearchTransactionsFilter {
  startDate?: string
  endDate?: string
  search?: string
  category?: string
  provider?: RawIngestionProvider
  status?: 'completed' | 'pending'
  minAmount?: number
  maxAmount?: number
  includeOneOffs?: boolean
  includeExcluded?: boolean
  limit?: number
}

export interface ProposeTransactionUpdateItemInput
  extends TransactionHouseholdPatch {
  transactionId: string
}

export interface ProposeTransactionUpdatesInput {
  reason: string
  updates: Array<ProposeTransactionUpdateItemInput>
}

export interface ProposeCategoryRuleInput {
  reason: string
  mode: 'upsert' | 'delete'
  transactionId?: string
  matchKey?: string
  ruleId?: string
  category?: string
  excluded?: boolean
}

export interface ProposeCashflowTargetsInput {
  reason: string
  updates: Array<{
    category: string
    targetAmount: number | null
  }>
}

export interface ProposeEarmarkChangeInput {
  reason: string
  operation: 'upsert' | 'override_month' | 'delete'
  earmarkId?: string
  name?: string
  monthlyContribution?: number
  targetAmount?: number | null
  targetDate?: string | null
  initialBalance?: number
  startMonth?: string
  status?: 'active' | 'paused' | 'completed'
  notes?: string | null
  monthKey?: string
  overrideAmount?: number | null
}

export interface ProposeSettingsUpdateInput {
  reason: string
  emergencyFloor?: number
  expectedSalaryDay?: number
  expectedMonthlyIncome?: number | null
  variableBudget?: number | null
  plannedSavings?: number | null
  marginalTaxRatePct?: number
  includeSurtax?: boolean
  capitalGainsTaxRatePct?: number
  gemelEffectiveTaxRatePct?: number
  currentMonthlyRent?: number | null
}

export type DataSyncTargetToken =
  | 'boi_fx'
  | 'yahoo_prices'
  | 'ibkr'
  | 'all_banks'
  | RawIngestionProvider

export interface ProposeDataSyncInput {
  reason: string
  targets: Array<DataSyncTargetToken>
}

export interface ProposeEquityGrantUpdateInput {
  reason: string
  grantRowId: string
  grantPrice?: number | null
  grantPriceCurrency?: string | null
  section102LockupDate?: string | null
  vestedShares?: number
  unvestedShares?: number
  soldShares?: number
  notes?: string | null
}

export interface FamFinReadAdapter {
  getHouseholdOverview: () => MaybePromise<unknown>
  getNetWealth: (input?: NetWealthQueryInput) => MaybePromise<unknown>
  compareScenarios: (input?: CompareScenariosInput) => MaybePromise<unknown>
  simulateIsraeliTax: (input?: SimulateIsraeliTaxInput) => MaybePromise<unknown>
  getMonthlyCashFlow: (month?: string) => MaybePromise<unknown>
  listAccounts: () => MaybePromise<unknown>
  listEarmarks: () => MaybePromise<unknown>
  listCategoryRules: () => MaybePromise<unknown>
  listRecurringCharges: () => MaybePromise<unknown>
  getInvestmentsAndEquity: () => MaybePromise<unknown>
  getPensionOverview: () => MaybePromise<unknown>
  searchTransactions: (
    filter: SearchTransactionsFilter,
  ) => MaybePromise<unknown>
}

export interface FamFinProposalAdapter {
  proposeTransactionUpdates: (
    input: ProposeTransactionUpdatesInput,
  ) => MaybePromise<BatchUpdateTransactionsProposal>
  proposeCategoryRule: (
    input: ProposeCategoryRuleInput,
  ) => MaybePromise<UpsertCategoryRuleProposal | DeleteCategoryRuleProposal>
  proposeCashflowTargets: (
    input: ProposeCashflowTargetsInput,
  ) => MaybePromise<SetCategoryTargetsProposal>
  proposeEarmarkChange: (
    input: ProposeEarmarkChangeInput,
  ) => MaybePromise<
    UpsertEarmarkProposal | SetEarmarkOverrideProposal | DeleteEarmarkProposal
  >
  proposeSettingsUpdate: (
    input: ProposeSettingsUpdateInput,
  ) => MaybePromise<UpdateHouseholdSettingsProposal>
  proposeDataSync: (
    input: ProposeDataSyncInput,
  ) => MaybePromise<RunDataSyncProposal>
  proposeEquityGrantUpdate: (
    input: ProposeEquityGrantUpdateInput,
  ) => MaybePromise<UpdateEquityGrantProposal>
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  }
}

function toolError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: message }),
      },
    ],
  }
}

export function createFamFinMcpServer(
  adapter: FamFinReadAdapter,
  proposalAdapter?: FamFinProposalAdapter,
) {
  const server = new McpServer(
    {
      name: 'famfin',
      version: '0.1.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  )

  server.registerTool(
    'get_household_overview',
    {
      title: 'Household Overview & Net Worth',
      description:
        'Returns unified ILS net worth breakdown (bank/cash, brokerage cash & positions, vested equity, accessible/locked/retirement pension & hishtalmut), BOI FX rates with valuation dates, data freshness per source, and caveats (such as excluded unvested RSUs).',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult(await adapter.getHouseholdOverview()),
  )

  server.registerTool(
    'get_net_wealth',
    {
      title: 'Net-of-Tax Wealth & Liquidity Breakdown',
      description:
        'Returns deterministic after-tax ILS wealth breakdown applying Israeli tax rules (Section 102 RSU grant-price marginal/capital-gains split, already-withheld RSU check, IBKR 25% capital gains with portfolio loss offsetting, tax-free Keren Hishtalmut at 6-year liquidity date, and Gemel LeHashkaa effective tax) plus optional USD/ILS or employer-stock stress shocks.',
      inputSchema: {
        asOfDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
          .optional()
          .describe('Optional reference date (YYYY-MM-DD, Asia/Jerusalem).'),
        usdIlsShockPct: z
          .number()
          .min(-90)
          .max(200)
          .optional()
          .describe('Optional % shock to USD/ILS rate (e.g. -10 for -10%).'),
        employerStockShockPct: z
          .number()
          .min(-95)
          .max(300)
          .optional()
          .describe(
            'Optional % shock to employer stock price (e.g. -30 for -30%).',
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => jsonResult(await adapter.getNetWealth(args)),
  )

  server.registerTool(
    'compare_scenarios',
    {
      title: 'Compare Financial Scenarios & Projections',
      description:
        'Runs the deterministic projection engine comparing Baseline ("להישאר") against all saved trial scenarios (plus an optional ad-hoc scenario without saving). Returns 90-day dated cash-floor checks, 1y/3y/5y net-of-tax liquid wealth, optional ad-hoc targetAmountIls milestone, max-rent guidance, and optional FX/stock stress shocks.',
      inputSchema: {
        asOfDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        horizonMonths: z.number().int().min(12).max(84).optional(),
        annualRealReturnPct: z.number().min(-10).max(20).optional(),
        usdIlsShockPct: z.number().min(-90).max(200).optional(),
        employerStockShockPct: z.number().min(-95).max(300).optional(),
        includeFutureRsuVesting: z.boolean().optional(),
        targetAmountIls: z
          .number()
          .min(0)
          .optional()
          .describe('Optional ad-hoc liquid wealth target in ILS (e.g. 600000).'),
        adHocScenario: z
          .object({
            name: z.string().min(1).max(100),
            kind: z.enum(['rental', 'custom']).optional(),
            params: scenarioParamsSchema,
          })
          .optional()
          .describe(
            'Optional unsaved trial scenario to evaluate alongside Baseline.',
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => jsonResult(await adapter.compareScenarios(args)),
  )

  server.registerTool(
    'simulate_israeli_tax',
    {
      title: 'Simulate Israeli Progressive Tax, Surtax & Section 102 / 2-Year Split',
      description:
        'Deterministically simulates Israeli progressive income tax brackets (2025/2026), credit points, Bituach Leumi & Health Tax monthly caps, Amendment 277 surtax (+3% ordinary / +5% capital gains ONLY on the slice above ₪721,560), and compares 1-year vs 2-year 50/50 split tax savings for a raise, bonus, or Section 102 RSU sale. Defaults baseAnnualGrossIls, creditPoints, and taxYear from the household planning profile when omitted.',
      inputSchema: {
        taxYear: z
          .number()
          .int()
          .min(2020)
          .max(2100)
          .optional()
          .describe('Israeli tax year table (e.g. 2025 or 2026). Defaults to household profile.'),
        baseAnnualGrossIls: z
          .number()
          .min(0)
          .optional()
          .describe('Base annual gross salary in ILS. Defaults to household planning profile.'),
        creditPoints: z
          .number()
          .min(0)
          .max(30)
          .optional()
          .describe('Israeli tax credit points (נקודות זיכוי). Defaults to household profile (2.25).'),
        ordinaryIncomeDeltaIls: z
          .number()
          .min(0)
          .optional()
          .describe('Incremental ordinary income in ILS (bonus, raise, or Section 102 ordinary portion).'),
        capitalGainsDeltaIls: z
          .number()
          .min(0)
          .optional()
          .describe('Incremental real capital gains in ILS (Section 102 capital-gains portion or brokerage gain).'),
        capitalGainsBaseRatePct: z
          .number()
          .min(0)
          .max(60)
          .optional()
          .describe('Base capital gains tax rate (%). Defaults to household profile (25%).'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => jsonResult(await adapter.simulateIsraeliTax(args)),
  )

  server.registerTool(
    'get_monthly_cashflow',
    {
      title: 'Monthly Cash Flow (4-Layer Model)',
      description:
        'Returns the 4-layer monthly cash flow for a YYYY-MM month (defaults to current month in Asia/Jerusalem): operating spending by category vs targets & 3-month rolling averages (with refund netting), checking earmarks, below-the-line one-offs, balance-sheet transfers/settlements, and forward cash floor.',
      inputSchema: {
        month: z
          .string()
          .regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM format, e.g. 2026-11')
          .optional()
          .describe('Month in YYYY-MM format. Omit for the current month.'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ month }) => jsonResult(await adapter.getMonthlyCashFlow(month)),
  )

  server.registerTool(
    'list_accounts',
    {
      title: 'List Bank & Card Accounts',
      description:
        'Lists connected Israeli bank and credit card accounts with masked account labels, currencies, balances, coverage dates, and last sync timestamps.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult({ accounts: await adapter.listAccounts() }),
  )

  server.registerTool(
    'list_earmarks',
    {
      title: 'List Checking Earmarks (Sinking Funds)',
      description:
        'Lists checking earmarks (מעטפות בעו״ש) including monthly contribution, accrued balance, released spending, targets, and status.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult({ earmarks: await adapter.listEarmarks() }),
  )

  server.registerTool(
    'list_category_rules',
    {
      title: 'List Merchant Category Rules',
      description:
        'Lists saved merchant categorization rules (match key, redacted sample description, category, and excluded flag) so you can inspect existing rules before proposing creates, updates, or deletions.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult({ rules: await adapter.listCategoryRules() }),
  )

  server.registerTool(
    'list_recurring_charges',
    {
      title: 'List Subscriptions & Recurring Bills',
      description:
        'Detects recurring monthly, bi-monthly (e.g. Israeli utilities/arnona), and annual subscriptions/bills from the last 14 months of outgoing transactions. Returns monthly & annual totals, price-increase flags, next expected charge dates, and possibly-cancelled items.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult(await adapter.listRecurringCharges()),
  )

  server.registerTool(
    'get_investments_and_equity',
    {
      title: 'Investments & Employee Equity',
      description:
        'Returns IBKR brokerage accounts, cash balances, positions, latest Yahoo/BOI quotes, and Schwab/trustee RSU grants & vesting tranches (distinguishing vested held shares from unvested shares).',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult(await adapter.getInvestmentsAndEquity()),
  )

  server.registerTool(
    'get_pension_overview',
    {
      title: 'Pension, Hishtalmut & Gemel Overview',
      description:
        'Returns Masleka pension, keren hishtalmut, and gemel lehashkaa accounts, balances by liquidity bucket (accessible, locked medium-term, retirement), fees, tracks, and reporting dates.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => jsonResult(await adapter.getPensionOverview()),
  )

  server.registerTool(
    'search_transactions',
    {
      title: 'Search Household Transactions',
      description:
        'Searches normalized bank and credit card transactions by date range, merchant/description text, category, provider, status, or amount range. Returns matched totals by currency plus up to `limit` transactions (default 50, max 200).',
      inputSchema: {
        startDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Inclusive start date (YYYY-MM-DD).'),
        endDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe('Inclusive end date (YYYY-MM-DD).'),
        search: z
          .string()
          .optional()
          .describe('Substring to match in merchant description or memo.'),
        category: z
          .string()
          .optional()
          .describe('Category filter (Hebrew or English substring).'),
        provider: rawIngestionProviderSchema
          .optional()
          .describe('Optional bank/card provider slug.'),
        status: z
          .enum(['completed', 'pending'])
          .optional()
          .describe('Transaction settlement status.'),
        minAmount: z
          .number()
          .min(0)
          .optional()
          .describe('Minimum absolute charged amount.'),
        maxAmount: z
          .number()
          .min(0)
          .optional()
          .describe('Maximum absolute charged amount.'),
        includeOneOffs: z
          .boolean()
          .optional()
          .describe('Include transactions marked as one-off (default true).'),
        includeExcluded: z
          .boolean()
          .optional()
          .describe('Include excluded transfers/settlements (default false).'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe('Max transactions to return (default 50, max 200).'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => jsonResult(await adapter.searchTransactions(args)),
  )

  if (!proposalAdapter) {
    return server
  }

  server.registerTool(
    'propose_transaction_updates',
    {
      title: 'Propose Batch Transaction Updates (Human Confirmation Required)',
      description:
        'Proposes batch updates to real transactions (such as marking vacation/trip expenses as one-off / removing them from monthly cash flow via `oneOff: true`, recategorizing, excluding, adding notes, or assigning earmarks). Validates every `transactionId` and `earmarkId` against SQLite, computes exact before/after changes and total ILS impact, and returns an interactive Confirmation Card for the user to review and click Approve in the UI. Never mutates SQLite directly.',
      inputSchema: {
        reason: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe(
            'Concise Hebrew or English explanation shown on the confirmation card, e.g. "סימון הוצאות טיול ביפן כחד-פעמיות".',
          ),
        updates: z
          .array(
            z.object({
              transactionId: z
                .string()
                .min(1)
                .describe('Transaction ID returned by `search_transactions`.'),
              oneOff: z
                .boolean()
                .optional()
                .describe(
                  'Mark (true) or unmark (false) as below-the-line one-off / non-cashflow.',
                ),
              category: z
                .string()
                .max(80)
                .nullable()
                .optional()
                .describe('Household category override, or null to clear.'),
              excluded: z
                .boolean()
                .optional()
                .describe('Exclude (true) or include (false) from spending.'),
              earmarkId: z
                .string()
                .nullable()
                .optional()
                .describe(
                  'Checking earmark ID from `list_earmarks`, or null to clear.',
                ),
              notes: z
                .string()
                .max(300)
                .nullable()
                .optional()
                .describe('Optional household note, or null to clear.'),
            }),
          )
          .min(1)
          .max(200),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeTransactionUpdates(args))
      } catch (error) {
        return toolError(error, 'Invalid proposal request')
      }
    },
  )

  server.registerTool(
    'propose_category_rule',
    {
      title: 'Propose Merchant Category Rule Change (Human Confirmation Required)',
      description:
        'Proposes creating, updating, or deleting a merchant categorization rule so future and past matching transactions are classified automatically. Previews exact affected transaction count and redacted samples. Never mutates SQLite directly.',
      inputSchema: {
        reason: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('Concise Hebrew or English explanation shown on the card.'),
        mode: z.enum(['upsert', 'delete']),
        transactionId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Sample transaction ID to derive the normalized merchant key (for upsert).',
          ),
        matchKey: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Normalized merchant key (alternative to transactionId or ruleId).',
          ),
        ruleId: z
          .string()
          .min(1)
          .optional()
          .describe('Rule ID from `list_category_rules` (for delete).'),
        category: z
          .string()
          .max(80)
          .optional()
          .describe('Target category name (required for upsert).'),
        excluded: z
          .boolean()
          .optional()
          .describe(
            'Whether matching transactions should be excluded from operating spending.',
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeCategoryRule(args))
      } catch (error) {
        return toolError(error, 'Invalid category rule proposal')
      }
    },
  )

  server.registerTool(
    'propose_cashflow_targets',
    {
      title: 'Propose Monthly Cashflow Category Targets (Human Confirmation Required)',
      description:
        'Proposes setting or clearing monthly spending targets for one or more categories. Enriches each row with current target, current-month spend, and 3-month rolling average for human review. Never mutates SQLite directly.',
      inputSchema: {
        reason: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('Concise Hebrew or English explanation shown on the card.'),
        updates: z
          .array(
            z.object({
              category: z.string().trim().min(1).max(80),
              targetAmount: z
                .number()
                .min(0)
                .nullable()
                .describe('Monthly target in ILS, or null to clear.'),
            }),
          )
          .min(1)
          .max(50),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeCashflowTargets(args))
      } catch (error) {
        return toolError(error, 'Invalid cashflow targets proposal')
      }
    },
  )

  server.registerTool(
    'propose_earmark_change',
    {
      title: 'Propose Checking Earmark Change (Human Confirmation Required)',
      description:
        'Proposes creating/updating a checking earmark (מעטפה בעו״ש), overriding a single month contribution, or deleting an earmark. Previews before/after fields or linked-transaction impact. Never mutates SQLite directly.',
      inputSchema: {
        reason: z.string().trim().min(1).max(200),
        operation: z.enum(['upsert', 'override_month', 'delete']),
        earmarkId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Existing earmark ID from `list_earmarks` (required for update/override_month/delete).',
          ),
        name: z.string().trim().min(1).max(80).optional(),
        monthlyContribution: z.number().min(0).optional(),
        targetAmount: z.number().min(0).nullable().optional(),
        targetDate: z.string().max(32).nullable().optional(),
        initialBalance: z.number().min(0).optional(),
        startMonth: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .optional(),
        status: z.enum(['active', 'paused', 'completed']).optional(),
        notes: z.string().max(500).nullable().optional(),
        monthKey: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .optional()
          .describe('Month YYYY-MM for `override_month`.'),
        overrideAmount: z
          .number()
          .min(0)
          .nullable()
          .optional()
          .describe(
            'Override ILS contribution for `override_month`, or null to reset to default.',
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeEarmarkChange(args))
      } catch (error) {
        return toolError(error, 'Invalid earmark proposal')
      }
    },
  )

  server.registerTool(
    'propose_settings_update',
    {
      title: 'Propose Cashflow & Planning Settings Update (Human Confirmation Required)',
      description:
        'Proposes updates to household cashflow settings (emergency floor, salary day, expected income, variable budget, planned savings) and/or planning tax & rent assumptions (current rent, marginal tax rate, surtax, capital gains, gemel tax). Never mutates SQLite directly.',
      inputSchema: {
        reason: z.string().trim().min(1).max(200),
        emergencyFloor: z.number().min(0).optional(),
        expectedSalaryDay: z.number().int().min(1).max(31).optional(),
        expectedMonthlyIncome: z.number().min(0).nullable().optional(),
        variableBudget: z.number().min(0).nullable().optional(),
        plannedSavings: z.number().min(0).nullable().optional(),
        currentMonthlyRent: z.number().min(0).nullable().optional(),
        marginalTaxRatePct: z.number().min(0).max(70).optional(),
        includeSurtax: z.boolean().optional(),
        capitalGainsTaxRatePct: z.number().min(0).max(60).optional(),
        gemelEffectiveTaxRatePct: z.number().min(0).max(50).optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeSettingsUpdate(args))
      } catch (error) {
        return toolError(error, 'Invalid settings proposal')
      }
    },
  )

  server.registerTool(
    'propose_data_sync',
    {
      title: 'Propose One-Click Data Refresh (Human Confirmation Required)',
      description:
        'Proposes refreshing stale market or account data (Bank of Israel FX rates, Yahoo Finance symbol prices, IBKR Flex report, or connected Israeli bank/card scrapers). Renders a one-click confirmation card for the user to run the refresh live.',
      inputSchema: {
        reason: z.string().trim().min(1).max(200),
        targets: z
          .array(
            z.union([
              z.literal('boi_fx'),
              z.literal('yahoo_prices'),
              z.literal('ibkr'),
              z.literal('all_banks'),
              rawIngestionProviderSchema,
            ]),
          )
          .min(1)
          .max(20),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeDataSync(args))
      } catch (error) {
        return toolError(error, 'Invalid data sync proposal')
      }
    },
  )

  server.registerTool(
    'propose_equity_grant_update',
    {
      title: 'Propose Equity / RSU Grant Update (Human Confirmation Required)',
      description:
        'Proposes updating an employee equity/RSU grant (e.g. missing Section 102 grant price, lockup date, share counts, or notes) by its opaque `grantRowId` from `get_investments_and_equity`. Never mutates SQLite directly.',
      inputSchema: {
        reason: z.string().trim().min(1).max(200),
        grantRowId: z
          .string()
          .min(1)
          .describe(
            'Opaque `grantRowId` returned by `get_investments_and_equity`.',
          ),
        grantPrice: z.number().min(0).nullable().optional(),
        grantPriceCurrency: z.string().max(8).nullable().optional(),
        section102LockupDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        vestedShares: z.number().min(0).optional(),
        unvestedShares: z.number().min(0).optional(),
        soldShares: z.number().min(0).optional(),
        notes: z.string().max(500).nullable().optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        return jsonResult(await proposalAdapter.proposeEquityGrantUpdate(args))
      } catch (error) {
        return toolError(error, 'Invalid equity grant proposal')
      }
    },
  )

  return server
}
