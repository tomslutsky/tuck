#!/usr/bin/env node
/**
 * Minimal external connector starter for Tuck (famfin.batch/v1).
 *
 * Usage:
 *   node examples/connectors/node-connector-starter.mjs > /tmp/sample-batch.json
 *   npx tsx packages/cli/src/cli.ts validate /tmp/sample-batch.json
 *   npx tsx packages/cli/src/cli.ts ingest /tmp/sample-batch.json --db /tmp/test.db
 */

const nowIso = new Date().toISOString()

// Replace this array with rows fetched from your bank/broker API or parsed from an export file.
const sourceRows = [
  {
    id: 'demo-001',
    date: '2026-12-03',
    description: 'LOCAL COFFEE ROASTERS',
    amount: -24.5,
    currency: 'ILS',
  },
  {
    id: 'demo-002',
    date: '2026-12-10',
    description: 'CITY SUPERMARKET',
    amount: -312.8,
    currency: 'ILS',
  },
]

const batch = {
  schema: 'famfin.batch/v1',
  kind: 'bank/v1',
  payload: {
    batchId: `starter-demo-${nowIso.slice(0, 10)}`,
    source: {
      collector: 'node-connector-starter',
      collectorVersion: '0.1.0',
      provider: 'starter-bank',
      mode: 'fixture',
    },
    coverage: {
      startDate: '2026-12-01',
      scrapedAt: nowIso,
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: '0001',
        currency: 'ILS',
        accountKind: 'bank',
        balance: 15420.0,
        balanceDate: '2026-12-31',
        dedupStrategy: 'reference',
        txns: sourceRows.map((row) => ({
          type: 'normal',
          identifier: row.id,
          date: row.date,
          processedDate: row.date,
          originalAmount: row.amount,
          originalCurrency: row.currency,
          chargedAmount: row.amount,
          chargedCurrency: row.currency,
          description: row.description,
          status: 'completed',
        })),
      },
    ],
  },
}

process.stdout.write(`${JSON.stringify(batch, null, 2)}\n`)
