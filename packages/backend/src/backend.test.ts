import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MIGRATIONS_FOLDER,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  InMemoryBackendSecretStore,
  createLocalBackend,
} from './index.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 15))
}

function makeBankPayload(
  overrides: Partial<RawIngestionPayload> = {},
): RawIngestionPayload {
  return {
    batchId: overrides.batchId ?? 'batch-0001',
    source: overrides.source ?? {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider: 'hapoalim',
      mode: 'fixture',
    },
    coverage: overrides.coverage ?? {
      startDate: '2026-12-01',
      scrapedAt: '2026-12-20T10:00:00.000Z',
      combineInstallments: false,
    },
    accounts: overrides.accounts ?? [
      {
        accountNumber: '12-345-67890',
        currency: 'ILS',
        balance: 48500.25,
        balanceDate: '2026-12-20',
        txns: [
          {
            type: 'normal',
            identifier: 'tx-101',
            date: '2026-12-05',
            processedDate: '2026-12-05',
            originalAmount: -125.5,
            originalCurrency: 'ILS',
            chargedAmount: -125.5,
            chargedCurrency: 'ILS',
            description: 'שופרסל דיל רעננה',
            status: 'completed',
          },
          {
            type: 'normal',
            date: '2026-12-10',
            processedDate: '2026-12-10',
            originalAmount: -42.3,
            originalCurrency: 'ILS',
            chargedAmount: -42.3,
            chargedCurrency: 'ILS',
            description: 'קפה השכונה',
            status: 'pending',
          },
        ],
      },
    ],
    futureDebits: overrides.futureDebits,
  }
}

const SAMPLE_IBKR_XML = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-12-01" toDate="2026-12-20" period="Last30CalendarDays" whenGenerated="2026-12-20;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <EquitySummaryInBase>
        <EquitySummaryByReportDateInBase accountId="U1234567" reportDate="2026-12-20" total="15250.75" />
      </EquitySummaryInBase>
      <CashReport>
        <CashReportCurrency accountId="U1234567" currency="USD" endingCash="2500.50" endingSettledCash="2500.50" reportDate="2026-12-20" />
      </CashReport>
      <OpenPositions>
        <OpenPosition accountId="U1234567" symbol="VWRA" isin="IE00BK5BQT80" assetCategory="STK" description="VANGUARD FTSE ALL-WORLD" currency="USD" position="100" markPrice="127.5025" positionValue="12750.25" costBasisMoney="11000.00" fifoPnlUnrealized="1750.25" reportDate="2026-12-20" />
      </OpenPositions>
      <ConversionRates>
        <ConversionRate fromCurrency="USD" toCurrency="ILS" rate="3.62" reportDate="2026-12-20" />
      </ConversionRates>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>
`

describe('Local-first FamFin Backend', () => {
  const openBackends: Array<LocalBackend> = []
  const tempDirs: Array<string> = []

  afterEach(() => {
    while (openBackends.length > 0) {
      openBackends.pop()?.close()
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  function setup(options: {
    secretStore?: InMemoryBackendSecretStore
    fetchFn?: typeof fetch
  } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-backend-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
    const secretStore = options.secretStore ?? new InMemoryBackendSecretStore()
    const backend = createLocalBackend({
      dbPath,
      migrationsFolder: DEFAULT_MIGRATIONS_FOLDER,
      secretStore,
      fetchFn: options.fetchFn,
    })
    openBackends.push(backend)
    const caller = backend.router.createCaller(backend.createContext())
    return { backend, caller, dbPath, secretStore }
  }

  it('preserves reused bank references and identical movements across overlapping imports', async () => {
    const { caller } = setup()
    const batch = makeBankPayload()
    const txn = batch.accounts[0].txns[0]
    batch.accounts[0].txns = [txn, { ...txn, date: '2026-12-06' }, { ...txn }]
    const first = await caller.sync.ingestBankBatch(batch)
    expect(first.reconciliationStats?.inserted).toBe(3)
    const replay = await caller.sync.ingestBankBatch({
      ...batch, batchId: 'batch-overlap',
    })
    expect(replay.reconciliationStats?.unchanged).toBe(3)
    expect(await caller.ledger.listTransactions({})).toHaveLength(3)
  })

  it('reconciles bank batches, upgrades pending -> completed, preserves household overlays, and stays exact in minor units', async () => {
    const { caller } = setup()

    const first = await caller.sync.ingestBankBatch(makeBankPayload())
    expect(first.status).toBe('ingested')
    expect(first.reconciliationStats).toEqual({
      inserted: 2,
      updated: 0,
      unchanged: 0,
      accountsUpdated: 1,
    })

    // Duplicate retry with identical payload returns duplicate without duplicating rows
    const dup = await caller.sync.ingestBankBatch(makeBankPayload())
    expect(dup.status).toBe('duplicate')

    // User annotates the pending transaction
    const txns = await caller.ledger.listTransactions({})
    expect(txns).toHaveLength(2)
    const pendingTxn = txns.find((t) => t.status === 'pending')!
    expect(pendingTxn.chargedAmount).toBe(-42.3)

    await caller.ledger.updateTransactionHousehold({
      transactionId: pendingTxn.id,
      category: 'בילויים',
      notes: 'קפה עם חברים',
      applyToSimilar: true,
    })

    // Next batch upgrades pending -> completed with a new externalId
    const second = await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'batch-0002',
        accounts: [
          {
            accountNumber: '12-345-67890',
            currency: 'ILS',
            balance: 48457.95,
            balanceDate: '2026-12-21',
            txns: [
              {
                type: 'normal',
                identifier: 'tx-202',
                date: '2026-12-10',
                processedDate: '2026-12-11',
                originalAmount: -42.3,
                originalCurrency: 'ILS',
                chargedAmount: -42.3,
                chargedCurrency: 'ILS',
                description: 'קפה השכונה',
                status: 'completed',
              },
            ],
          },
        ],
      }),
    )
    expect(second.status).toBe('ingested')
    expect(second.reconciliationStats?.updated).toBe(1)

    const after = await caller.ledger.listTransactions({})
    expect(after).toHaveLength(2)
    const upgraded = after.find((t) => t.description === 'קפה השכונה')!
    expect(upgraded.status).toBe('completed')
    expect(upgraded.household).toEqual({
      category: 'בילויים',
      notes: 'קפה עם חברים',
    })

    const rules = await caller.ledger.listCategoryRules()
    expect(rules).toHaveLength(1)
    expect(rules[0].category).toBe('בילויים')

    const accounts = await caller.ledger.listAccounts()
    expect(accounts[0].balance).toBe(48457.95)
  })

  it('supports keyset pagination, SQL stats, and syncPlan backfill -> incremental', async () => {
    const { caller } = setup()

    const beforePlan = await caller.sync.computePlan({ provider: 'hapoalim' })
    expect(beforePlan.providers[0].recommendedSync.kind).toBe('backfill')

    const manyTxns = Array.from({ length: 12 }, (_, idx) => ({
      type: 'normal' as const,
      identifier: `tx-${idx}`,
      date: `2026-12-${String(idx + 1).padStart(2, '0')}`,
      processedDate: `2026-12-${String(idx + 1).padStart(2, '0')}`,
      originalAmount: -(idx + 1) * 10,
      originalCurrency: 'ILS',
      chargedAmount: -(idx + 1) * 10,
      chargedCurrency: 'ILS',
      description: `Merchant ${idx}`,
      status: 'completed' as const,
    }))

    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'batch-page',
        accounts: [
          {
            accountNumber: '12-345-67890',
            currency: 'ILS',
            balance: 1000,
            txns: manyTxns,
          },
        ],
      }),
    )

    const stats = await caller.ledger.getTransactionStats({})
    expect(stats.totalCount).toBe(12)

    const page1 = await caller.ledger.listTransactionsPage({ limit: 5 })
    expect(page1.page).toHaveLength(5)
    expect(page1.isDone).toBe(false)
    expect(page1.nextCursor).not.toBeNull()

    const page2 = await caller.ledger.listTransactionsPage({
      limit: 5,
      cursor: page1.nextCursor,
    })
    expect(page2.page).toHaveLength(5)
    expect(page2.isDone).toBe(false)

    const page3 = await caller.ledger.listTransactionsPage({
      limit: 5,
      cursor: page2.nextCursor,
    })
    expect(page3.page).toHaveLength(2)
    expect(page3.isDone).toBe(true)

    const allIds = new Set([
      ...page1.page.map((t) => t.id),
      ...page2.page.map((t) => t.id),
      ...page3.page.map((t) => t.id),
    ])
    expect(allIds.size).toBe(12)

    const afterPlan = await caller.sync.computePlan({ provider: 'hapoalim' })
    expect(afterPlan.providers[0].recommendedSync.kind).toBe('incremental')
  })

  it('ingests IBKR XML, stores IBKR Flex token in SecretStore (never SQLite), and syncs BOI FX rates', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          exchangeRates: [
            {
              key: 'USD',
              currentExchangeRate: 3.65,
              unit: 1,
              lastUpdate: '2026-12-20T15:30:00Z',
            },
            {
              key: 'EUR',
              currentExchangeRate: 3.92,
              unit: 1,
              lastUpdate: '2026-12-20T15:30:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )

    const { backend, caller, secretStore } = setup({ fetchFn: mockFetch })

    const upload = await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: SAMPLE_IBKR_XML,
    })
    expect(upload.status).toBe('ingested')
    expect(upload.accountsUpdated).toBe(1)

    await caller.investments.saveIbkrConnection({
      label: 'IBKR Main',
      flexQueryId: '998877',
      flexToken: 'super-secret-flex-token',
      enabled: true,
    })

    // Secret must be in SecretStore and NEVER in SQLite
    expect(await secretStore.get(IBKR_FLEX_TOKEN_SECRET_KEY)).toBe(
      'super-secret-flex-token',
    )
    const rawRows = backend.backendDb.sqlite
      .prepare('SELECT * FROM ibkr_connections')
      .all() as Array<Record<string, unknown>>
    expect(JSON.stringify(rawRows)).not.toContain('super-secret-flex-token')

    const conn = await caller.investments.getIbkrConnection()
    expect(conn?.hasToken).toBe(true)
    expect(conn?.flexQueryId).toBe('998877')

    const fxRes = await caller.fx.syncBoiRates()
    expect(fxRes.ratesUpserted).toBe(2)
    expect(fxRes.usdIlsRate).toBe(3.65)

    const portfolio = await caller.investments.getPortfolioOverview()
    expect(portfolio.brokerageAccounts).toHaveLength(1)
    expect(portfolio.brokerageAccounts[0].navInBase).toBe(15250.75)
    expect(portfolio.positions[0].marketValue).toBe(12750.25)
    expect(portfolio.fxRates.some((r) => r.provider === 'boi')).toBe(true)
  })

  it('pushes reactive live-query updates on commits, batches bulk ingestion into 1 cycle, and suppresses unchanged results', async () => {
    const { backend, caller } = setup()
    const snapshots: Array<number> = []

    const unsub = backend.liveQueries.subscribe(
      'ledger.getTransactionStats',
      {},
      () => backend.ledger.getTransactionStats({}),
      {
        onData: (s) => snapshots.push(s.data.totalCount),
        onError: (err) => {
          throw err
        },
      },
    )

    expect(snapshots).toEqual([0])
    const cyclesBefore = backend.liveQueries.getMetrics().invalidationCycles

    // Ingest 500 transactions in one atomic batch
    const txns = Array.from({ length: 500 }, (_, i) => ({
      type: 'normal' as const,
      identifier: `bulk-${i}`,
      date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      processedDate: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      originalAmount: -25.5,
      originalCurrency: 'ILS',
      chargedAmount: -25.5,
      chargedCurrency: 'ILS',
      description: `Bulk #${i}`,
      status: 'completed' as const,
    }))

    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'bulk-500',
        accounts: [{ accountNumber: '12-345-67890', balance: 5000, txns }],
      }),
    )
    await flushMicrotasks()

    expect(snapshots).toEqual([0, 500])
    expect(backend.liveQueries.getMetrics().invalidationCycles).toBe(
      cyclesBefore + 1,
    )

    // Re-updating household category doesn't change totalCount -> suppressed
    const firstTxn = (await caller.ledger.listTransactions({ limit: 1 }))[0]
    await caller.ledger.updateTransactionHousehold({
      transactionId: firstTxn.id,
      category: 'מזון וסופר',
    })
    await flushMicrotasks()

    expect(snapshots).toEqual([0, 500])
    expect(backend.liveQueries.getMetrics().notificationsSkippedUnchanged).toBe(
      1,
    )
    unsub()
  })
})
