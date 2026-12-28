import { rawIngestionProviderSchema } from '@famfin/shared'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { FamFinReadAdapter } from './adapter.ts'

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

export function createFamFinMcpServer(adapter: FamFinReadAdapter) {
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
    async () => jsonResult(adapter.getHouseholdOverview()),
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
    async ({ month }) => jsonResult(adapter.getMonthlyCashFlow(month)),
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
    async () => jsonResult({ accounts: adapter.listAccounts() }),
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
    async () => jsonResult({ earmarks: adapter.listEarmarks() }),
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
    async () => jsonResult(adapter.getInvestmentsAndEquity()),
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
    async () => jsonResult(adapter.getPensionOverview()),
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
          .describe(
            'Include excluded transfers/settlements (default false).',
          ),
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
    async (args) => jsonResult(adapter.searchTransactions(args)),
  )

  return server
}
