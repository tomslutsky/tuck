import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { TRPCError, callTRPCProcedure } from '@trpc/server'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  DEFAULT_MIGRATIONS_FOLDER,
  IBKR_FLEX_TOKEN_SECRET_KEY,
  InMemoryBackendSecretStore,
  createBackendDb,
  createLocalBackend,
  defineAction,
  defineMutation,
  defineQuery,
  endpoint,
  resolveFamFinDataDir,
  resolveFamFinDbPath,
  router,
} from './index.ts'
import { categoryRules } from './schema.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

function makeBankPayload(
  overrides: Partial<RawIngestionPayload> = {},
) {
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

  it('preserves existing manual household fields on partial updateTransactionHousehold calls and allows explicit clearing', async () => {
    const { caller } = setup()
    await caller.sync.ingestBankBatch(makeBankPayload())

    const txns = await caller.ledger.listTransactions({})
    const target = txns[0]!

    await caller.ledger.updateTransactionHousehold({
      transactionId: target.id,
      category: 'בילויים',
      notes: 'ארוחת ערב משפחתית',
      excluded: true,
    })

    // Partial update (e.g. toggling oneOff from CashFlowView) must not wipe category, notes, or excluded
    await caller.ledger.updateTransactionHousehold({
      transactionId: target.id,
      oneOff: true,
    })

    const afterPartial = (await caller.ledger.listTransactions({})).find(
      (t) => t.id === target.id,
    )!
    expect(afterPartial.household).toEqual({
      category: 'בילויים',
      notes: 'ארוחת ערב משפחתית',
      excluded: true,
      oneOff: true,
    })

    // Explicit empty string clears category and notes while preserving excluded & oneOff
    await caller.ledger.updateTransactionHousehold({
      transactionId: target.id,
      category: '',
      notes: '',
    })

    const afterClear = (await caller.ledger.listTransactions({})).find(
      (t) => t.id === target.id,
    )!
    expect(afterClear.household).toEqual({
      excluded: true,
      oneOff: true,
    })
  })

  it('uses the USD quote for dollar symbols without rewriting source amounts', async () => {
    const { caller } = setup({
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            exchangeRates: [
              {
                key: 'USD',
                currentExchangeRate: 3.6,
                unit: 1,
                lastUpdate: '2026-12-20T15:30:00Z',
              },
            ],
          }),
        ),
    })
    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'dollar-symbol',
        accounts: [
          { accountNumber: '12345', currency: '$', balance: 100, txns: [] },
        ],
      }),
    )
    const month = { month: '2026-12' }
    expect(
      (await caller.cashflow.getMonthlyCashFlow(month)).untranslatedCurrencies,
    ).toContain('USD')
    await caller.fx.syncBoiRates()
    const cf = await caller.cashflow.getMonthlyCashFlow(month)
    expect(cf.untranslatedCurrencies).toEqual([])
    expect(cf.forwardCash.checkingBalance).toBe(360)
    expect((await caller.ledger.listAccounts())[0]).toMatchObject({
      currency: '$',
      balance: 100,
    })
  })

  it('keeps Jerusalem month boundaries across filtered ledger pages', async () => {
    const { caller } = setup()
    const dates = [
      '2026-11-30T21:59:59Z',
      '2026-11-30T22:00:00Z',
      '2026-12-15',
      '2026-12-31T22:00:00Z',
    ]
    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'month-boundaries',
        accounts: [
          {
            accountNumber: '12345',
            currency: 'ILS',
            balance: 100,
            txns: dates.map((date, i) => ({
              identifier: 'edge-' + i,
              type: 'normal' as const,
              date,
              processedDate: date,
              description: 'Fixture ' + i,
              originalAmount: -10,
              chargedAmount: -10,
              originalCurrency: 'ILS',
              chargedCurrency: 'ILS',
              status: 'completed' as const,
            })),
          },
        ],
      }),
    )
    const opts = { month: '2026-12', limit: 1, search: 'Fixture' }
    const first = await caller.ledger.listTransactionsPage(opts)
    expect(first.page.map((t) => t.description)).toEqual(['Fixture 2'])
    expect(first.nextCursor).not.toBeNull()
    const last = await caller.ledger.listTransactionsPage({
      ...opts,
      cursor: first.nextCursor,
    })
    expect(last.page.map((t) => t.description)).toEqual(['Fixture 1'])
    expect(last.isDone).toBe(true)
    await expect(
      caller.ledger.listTransactionsPage({ month: '2026-13' }),
    ).rejects.toThrow()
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

  it('tests a draft Flex report in memory without saving credentials or importing it', async () => {
    const calls: Array<string> = []
    const {backend, caller, secretStore, dbPath} = setup({
      fetchFn: (url) => {
        const params = new URL(String(url)).searchParams
        calls.push(params.get('q')!)
        return Promise.resolve(new Response(calls.length === 1
          ? '<Status>Success</Status><ReferenceCode>123</ReferenceCode>'
          : SAMPLE_IBKR_XML))
      },
    })
    const before = backend.backendDb.getRevision()
    expect(await caller.investments.testIbkrConnection({flexQueryId:'456',flexToken:'draft'})).toEqual({status:'ok'})
    expect(calls).toEqual(['456','123'])
    expect(backend.backendDb.getRevision()).toBe(before)
    expect(await caller.investments.getIbkrConnection()).toBeNull()
    expect(await secretStore.get(IBKR_FLEX_TOKEN_SECRET_KEY)).toBeNull()
    expect(fs.readdirSync(path.join(path.dirname(dbPath),'blobs'))).toEqual([])
  })

  it('keeps saved IBKR settings intact on rejection and hides provider errors', async () => {
    const tokens: Array<string | null> = []
    const {caller,secretStore} = setup({fetchFn: url => {
      tokens.push(new URL(String(url)).searchParams.get('t'))
      return Promise.resolve(new Response('<Status>Fail</Status><ErrorMessage>private</ErrorMessage>'))
    }})
    const test = caller.investments.testIbkrConnection
    expect(await test({flexQueryId:'1',flexToken:''})).toEqual({status:'missing'})
    await caller.investments.saveIbkrConnection({label:'Demo',flexQueryId:'1',flexToken:'original',enabled:false})
    const before = await caller.investments.getIbkrConnection()
    for(const flexToken of ['', 'replacement']) {
      expect(await test({flexQueryId:'2',flexToken})).toEqual({status:'request'})
    }
    expect(tokens).toEqual(['original','replacement'])
    expect(await caller.investments.getIbkrConnection()).toEqual(before)
    expect(await secretStore.get(IBKR_FLEX_TOKEN_SECRET_KEY)).toBe('original')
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
      .prepare("SELECT * FROM provider_connections WHERE provider = 'ibkr'")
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

  it('enforces defineQuery/defineMutation/defineAction & endpoint constraints, atomic rollback, and onRevision commit notifications', async () => {
    const { backend, caller, secretStore } = setup({
      fetchFn: async () =>
        new Response(JSON.stringify({ category: 'מתנות' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    })

    const inspectRulesQuery = defineQuery((ctx) => {
      const raw = ctx as unknown as Record<string, unknown>
      const rows = ctx.db.select().from(categoryRules).all()
      const countBuilder = ctx.db.$count(categoryRules)
      const forbiddenProps = [
        '$client',
        'session',
        'insert',
        'update',
        'delete',
        'run',
        'all',
        'get',
        'values',
        'transaction',
      ] as const
      const blockedProps: Array<string> = []
      for (const prop of forbiddenProps) {
        try {
          void (ctx.db as unknown as Record<string, unknown>)[prop]
        } catch {
          blockedProps.push(prop)
        }
      }
      return {
        householdId: ctx.householdId,
        ruleCount: rows.length,
        hasCountBuilder: Boolean(countBuilder),
        hasFetch: 'fetch' in raw,
        hasSecrets: 'secrets' in raw,
        blockedProps,
      }
    })

    const writeThenFailMutation = defineMutation((ctx, input: { id: string }) => {
      const raw = ctx as unknown as Record<string, unknown>
      expect('fetch' in raw).toBe(false)
      expect('secrets' in raw).toBe(false)
      const now = Date.now()
      ctx.db
        .insert(categoryRules)
        .values({
          id: input.id,
          householdId: ctx.householdId,
          matchKey: 'rollback-test',
          sampleDescription: 'rollback-test',
          category: 'בדיקה',
          createdAt: now,
          updatedAt: now,
        })
        .run()
      throw new Error('forced rollback')
    })

    const writeAsyncRejectedMutation = defineMutation((ctx) => {
      const now = Date.now()
      ctx.db
        .insert(categoryRules)
        .values({
          id: 'async-rule',
          householdId: ctx.householdId,
          matchKey: 'async-test',
          sampleDescription: 'async-test',
          category: 'בדיקה',
          createdAt: now,
          updatedAt: now,
        })
        .run()
      return Promise.resolve('nope') as unknown as string
    })

    const fetchCategoryAction = defineAction(async (ctx) => {
      const raw = ctx as unknown as Record<string, unknown>
      expect('db' in raw).toBe(false)
      expect('backendDb' in raw).toBe(false)
      expect('runQuery' in raw).toBe(false)
      expect('runMutation' in raw).toBe(false)

      await ctx.secrets.set('test:key', 'secret-val')
      const res = await ctx.fetch('https://example.test/category')
      const body = (await res.json()) as { category: string }
      return {
        category: body.category,
        secret: await ctx.secrets.get('test:key'),
      }
    })

    const insertRuleMutation = defineMutation(
      (ctx, input: { category: string }) => {
        const now = Date.now()
        ctx.db
          .insert(categoryRules)
          .values({
            id: 'action-rule-1',
            householdId: ctx.householdId,
            matchKey: 'action-merchant',
            sampleDescription: 'action-merchant',
            category: input.category,
            createdAt: now,
            updatedAt: now,
          })
          .run()
      },
    )

    const countRulesQuery = defineQuery(
      (ctx) => ctx.db.select().from(categoryRules).all().length,
    )

    // Build a small test router using endpoint + defineQuery/defineMutation/defineAction
    const testRouter = router({
      readInspect: endpoint.query(({ ctx }) => {
        const raw = ctx as unknown as Record<string, unknown>
        expect(Object.keys(raw).sort()).toEqual([
          'runAction',
          'runMutation',
          'runQuery',
        ])
        expect('db' in raw).toBe(false)
        expect('backendDb' in raw).toBe(false)
        expect('fetch' in raw).toBe(false)
        expect('secrets' in raw).toBe(false)
        return ctx.runQuery(inspectRulesQuery)
      }),

      writeThenFail: endpoint
        .input(z.object({ id: z.string() }))
        .mutation(({ ctx, input }) =>
          ctx.runMutation(writeThenFailMutation, input),
        ),

      writeAsyncRejected: endpoint.mutation(({ ctx }) =>
        ctx.runMutation(writeAsyncRejectedMutation),
      ),

      composeAction: endpoint.mutation(async ({ ctx }) => {
        const beforeCount = ctx.runQuery(countRulesQuery)
        const { category, secret } = await ctx.runAction(fetchCategoryAction)
        ctx.runMutation(insertRuleMutation, { category })
        const afterCount = ctx.runQuery(countRulesQuery)
        return {
          beforeCount,
          afterCount,
          secret,
        }
      }),
    })

    const testCaller = testRouter.createCaller(backend.createContext())

    // Subscribe to sync.onRevision via callTRPCProcedure (same path as Electron IPC)
    const abortController = new AbortController()
    const stream = (await callTRPCProcedure({
      router: backend.router,
      path: 'sync.onRevision',
      getRawInput: async () => undefined,
      ctx: backend.createContext(),
      type: 'subscription',
      signal: abortController.signal,
      batchIndex: 0,
    })) as AsyncIterable<{ revision: number; domains?: ReadonlyArray<string> }>
    const iter = stream[Symbol.asyncIterator]()
    const receivedEvents: Array<{
      revision: number
      domains?: ReadonlyArray<string>
    }> = []
    const readerDone = (async () => {
      while (true) {
        const next = await iter.next()
        if (next.done) break
        receivedEvents.push(next.value)
      }
    })()

    // 1. query: read-only allowlist, no fetch/secrets, blocks writes/$client/session, does not advance revision
    const revStart = backend.backendDb.getRevision()
    const inspect = await testCaller.readInspect()
    expect(inspect.householdId).toBeTruthy()
    expect(inspect.ruleCount).toBe(0)
    expect(inspect.hasCountBuilder).toBe(true)
    expect(inspect.hasFetch).toBe(false)
    expect(inspect.hasSecrets).toBe(false)
    expect(inspect.blockedProps).toEqual([
      '$client',
      'session',
      'insert',
      'update',
      'delete',
      'run',
      'all',
      'get',
      'values',
      'transaction',
    ])
    expect(backend.backendDb.getRevision()).toBe(revStart)

    // 2. mutation rollback: throws -> SQLite rolls back and revision does NOT advance
    await expect(
      testCaller.writeThenFail({ id: 'should-rollback' }),
    ).rejects.toThrow('forced rollback')
    expect(backend.backendDb.getRevision()).toBe(revStart)
    expect((await testCaller.readInspect()).ruleCount).toBe(0)

    // 3. mutation async guard: Promise return is rejected and rolled back
    await expect(testCaller.writeAsyncRejected()).rejects.toThrow(
      'Mutation handlers must be synchronous',
    )
    expect(backend.backendDb.getRevision()).toBe(revStart)
    expect((await testCaller.readInspect()).ruleCount).toBe(0)

    // 4. action: composes secrets + fetch + runQuery + runMutation -> commits 1 revision
    const actionRes = await testCaller.composeAction()
    expect(actionRes).toEqual({
      beforeCount: 0,
      afterCount: 1,
      secret: 'secret-val',
    })
    expect(await secretStore.get('test:key')).toBe('secret-val')
    const revAfterAction = backend.backendDb.getRevision()
    expect(revAfterAction).toBe(revStart + 1)

    // 5. Bulk ingestion in a single atomic mutation emits exactly 1 more revision
    const txns = Array.from({ length: 100 }, (_, i) => ({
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
        batchId: 'bulk-100',
        accounts: [{ accountNumber: '12-345-67890', balance: 5000, txns }],
      }),
    )
    const revAfterBulk = backend.backendDb.getRevision()
    expect(revAfterBulk).toBe(revAfterAction + 1)

    // 6. Assistant mutations emit domain-scoped commit event ('assistant')
    await caller.assistant.appendTurn({
      userMessageId: 'rev-u1',
      assistantMessageId: 'rev-a1',
      prompt: 'בדיקת דומיין',
    })
    const revAfterAssistant = backend.backendDb.getRevision()
    expect(revAfterAssistant).toBe(revAfterBulk + 1)

    // Allow microtasks to flush to the async iterator, then abort cleanly
    await new Promise((resolve) => setTimeout(resolve, 10))
    abortController.abort()
    await readerDone

    expect(receivedEvents).toEqual([
      { revision: revAfterAction },
      { revision: revAfterBulk },
      { revision: revAfterAssistant, domains: ['assistant'] },
    ])
  })

  it('preserves normalized rows and household annotations when raw_ingestion_batches are pruned, and sets household_earmark_id to null on earmark deletion', async () => {
    const { backend, caller } = setup()

    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'prune-test-batch',
        accounts: [
          {
            accountNumber: '12-345-67890',
            currency: 'ILS',
            balance: 15000,
            txns: [
              {
                type: 'normal',
                identifier: 'prune-tx-1',
                date: '2026-12-05',
                processedDate: '2026-12-05',
                originalAmount: -250,
                originalCurrency: 'ILS',
                chargedAmount: -250,
                chargedCurrency: 'ILS',
                description: 'שופרסל דיל',
                status: 'completed',
              },
            ],
          },
        ],
      }),
    )

    const earmark = await caller.cashflow.upsertEarmark({
      name: 'חופשה',
      monthlyContribution: 500,
      startMonth: '2026-12',
    })
    const [tx] = await caller.ledger.listTransactions({})
    await caller.ledger.updateTransactionHousehold({
      transactionId: tx.id,
      category: 'חופשה',
      notes: 'שמירה חשובה',
      oneOff: true,
      earmarkId: earmark.id,
    })

    // Prune all raw_ingestion_batches rows directly in SQLite
    backend.backendDb.sqlite.exec('DELETE FROM raw_ingestion_batches')

    // Normalized accounts, transactions, and household overlays MUST survive with null batch IDs
    const accountsAfter = await caller.ledger.listAccounts()
    expect(accountsAfter).toHaveLength(1)
    const txnsAfter = await caller.ledger.listTransactions({})
    expect(txnsAfter).toHaveLength(1)
    expect(txnsAfter[0].household).toEqual({
      category: 'חופשה',
      notes: 'שמירה חשובה',
      oneOff: true,
      earmarkId: earmark.id,
    })

    // Deleting cashflow_earmarks directly via SQL sets household_earmark_id to NULL via FK ON DELETE SET NULL
    backend.backendDb.sqlite.exec('DELETE FROM cashflow_earmarks')
    const txnsAfterEarmarkDel = await caller.ledger.listTransactions({})
    expect(txnsAfterEarmarkDel).toHaveLength(1)
    expect(txnsAfterEarmarkDel[0].household?.earmarkId).toBeUndefined()
    expect(txnsAfterEarmarkDel[0].household?.notes).toBe('שמירה חשובה')
  })

  it('reconciles IBKR closed positions and removed cash balances on newer snapshots without letting older snapshots delete newer state', async () => {
    const { caller } = setup()

    const snapshotV1 = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-12-01" toDate="2026-12-20" period="Last30CalendarDays" whenGenerated="2026-12-20;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <CashReport>
        <CashReportCurrency accountId="U1234567" currency="USD" endingCash="2500.00" reportDate="2026-12-20" />
        <CashReportCurrency accountId="U1234567" currency="EUR" endingCash="500.00" reportDate="2026-12-20" />
      </CashReport>
      <OpenPositions>
        <OpenPosition accountId="U1234567" symbol="VWRA" assetCategory="STK" currency="USD" position="100" markPrice="120" positionValue="12000.00" reportDate="2026-12-20" />
        <OpenPosition accountId="U1234567" symbol="AAPL" assetCategory="STK" currency="USD" position="10" markPrice="200" positionValue="2000.00" reportDate="2026-12-20" />
      </OpenPositions>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

    await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: snapshotV1,
    })

    let overview = await caller.investments.getPortfolioOverview()
    expect(overview.positions.map((p) => p.symbol).sort()).toEqual(['AAPL', 'VWRA'])
    expect(overview.cashBalances.map((c) => c.currency).sort()).toEqual(['EUR', 'USD'])

    // Older snapshot missing AAPL and EUR must NOT delete newer positions/cash
    const olderSnapshot = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-11-01" toDate="2026-12-10" period="Last30CalendarDays" whenGenerated="2026-12-10;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <CashReport>
        <CashReportCurrency accountId="U1234567" currency="USD" endingCash="1000.00" reportDate="2026-12-10" />
      </CashReport>
      <OpenPositions>
        <OpenPosition accountId="U1234567" symbol="VWRA" assetCategory="STK" currency="USD" position="90" markPrice="115" positionValue="10350.00" reportDate="2026-12-10" />
      </OpenPositions>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

    await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: olderSnapshot,
    })

    overview = await caller.investments.getPortfolioOverview()
    expect(overview.positions.map((p) => p.symbol).sort()).toEqual(['AAPL', 'VWRA'])
    expect(overview.cashBalances.map((c) => c.currency).sort()).toEqual(['EUR', 'USD'])

    // Newer snapshot closes AAPL and removes EUR cash
    const newerSnapshot = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-12-01" toDate="2026-12-25" period="Last30CalendarDays" whenGenerated="2026-12-25;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <CashReport>
        <CashReportCurrency accountId="U1234567" currency="USD" endingCash="4800.00" reportDate="2026-12-25" />
      </CashReport>
      <OpenPositions>
        <OpenPosition accountId="U1234567" symbol="VWRA" assetCategory="STK" currency="USD" position="100" markPrice="125" positionValue="12500.00" reportDate="2026-12-25" />
      </OpenPositions>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

    await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: newerSnapshot,
    })

    overview = await caller.investments.getPortfolioOverview()
    expect(overview.positions.map((p) => p.symbol)).toEqual(['VWRA'])
    expect(overview.cashBalances.map((c) => c.currency)).toEqual(['USD'])
    expect(overview.cashBalances[0].endingCash).toBe(4800)

    // Snapshot with zero open positions and zero cash clears both tables for that account
    const emptySnapshot = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-12-01" toDate="2026-12-27" period="Last30CalendarDays" whenGenerated="2026-12-27;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <CashReport />
      <OpenPositions />
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

    await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: emptySnapshot,
    })

    overview = await caller.investments.getPortfolioOverview()
    expect(overview.positions).toEqual([])
    expect(overview.cashBalances).toEqual([])
  })

  it('deletes removed tranches in upsertEquityGrant including when tranches is empty', async () => {
    const { caller } = setup()

    await caller.investments.upsertEquityGrant({
      grantId: 'GRANT-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 300,
      vestedShares: 100,
      unvestedShares: 200,
      soldShares: 0,
      tranches: [
        { grantId: 'GRANT-1', vestDate: '2026-01-01', shares: 100, status: 'vested' },
        { grantId: 'GRANT-1', vestDate: '2027-01-01', shares: 100, status: 'unvested' },
        { grantId: 'GRANT-1', vestDate: '2028-01-01', shares: 100, status: 'unvested' },
      ],
    })

    let grant = (await caller.investments.getPortfolioOverview()).equityGrants[0]
    expect(grant.tranches).toHaveLength(3)

    // Omitting tranches preserves existing rows
    await caller.investments.upsertEquityGrant({
      grantId: 'GRANT-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 300,
      vestedShares: 100,
      unvestedShares: 200,
      soldShares: 0,
    })
    grant = (await caller.investments.getPortfolioOverview()).equityGrants[0]
    expect(grant.tranches).toHaveLength(3)

    // Submitting a subset removes omitted vest dates and updates kept ones
    await caller.investments.upsertEquityGrant({
      grantId: 'GRANT-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 200,
      vestedShares: 100,
      unvestedShares: 100,
      soldShares: 0,
      tranches: [
        { grantId: 'GRANT-1', vestDate: '2026-01-01', shares: 100, status: 'vested' },
        { grantId: 'GRANT-1', vestDate: '2027-01-01', shares: 100, status: 'vested' },
      ],
    })
    grant = (await caller.investments.getPortfolioOverview()).equityGrants[0]
    expect(grant.tranches.map((t) => t.vestDate).sort()).toEqual([
      '2026-01-01',
      '2027-01-01',
    ])
    expect(
      grant.tranches.find((t) => t.vestDate === '2027-01-01')?.status,
    ).toBe('vested')

    // Submitting an empty array deletes all tranches for the grant
    await caller.investments.upsertEquityGrant({
      grantId: 'GRANT-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 200,
      vestedShares: 200,
      unvestedShares: 0,
      soldShares: 0,
      tranches: [],
    })
    grant = (await caller.investments.getPortfolioOverview()).equityGrants[0]
    expect(grant.tranches).toEqual([])
  })

  it('immediately reclassifies non-override transactions when a category rule is deleted', async () => {
    const { caller } = setup()

    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'batch-rule-del',
        accounts: [
          {
            accountNumber: '12-345-67890',
            currency: 'ILS',
            balance: 10000,
            txns: [
              {
                type: 'normal',
                identifier: 'shuf-1',
                date: '2026-12-01',
                processedDate: '2026-12-01',
                originalAmount: -100,
                originalCurrency: 'ILS',
                chargedAmount: -100,
                chargedCurrency: 'ILS',
                description: 'שופרסל דיל רעננה',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'shuf-2',
                date: '2026-12-02',
                processedDate: '2026-12-02',
                originalAmount: -80,
                originalCurrency: 'ILS',
                chargedAmount: -80,
                chargedCurrency: 'ILS',
                description: 'שופרסל דיל רעננה',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'unk-1',
                date: '2026-12-03',
                processedDate: '2026-12-03',
                originalAmount: -50,
                originalCurrency: 'ILS',
                chargedAmount: -50,
                chargedCurrency: 'ILS',
                description: 'חנות אנונימית בעמ',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'unk-2',
                date: '2026-12-04',
                processedDate: '2026-12-04',
                originalAmount: -60,
                originalCurrency: 'ILS',
                chargedAmount: -60,
                chargedCurrency: 'ILS',
                description: 'חנות אנונימית בעמ',
                status: 'completed',
              },
            ],
          },
        ],
      }),
    )

    const initialTxns = await caller.ledger.listTransactions({})
    const shuf1 = initialTxns.find((t) => t.chargedAmount === -100)!
    const unk1 = initialTxns.find((t) => t.chargedAmount === -50)!

    await caller.ledger.updateTransactionHousehold({
      transactionId: shuf1.id,
      category: 'קניות ובית',
      applyToSimilar: true,
    })
    await caller.ledger.updateTransactionHousehold({
      transactionId: unk1.id,
      category: 'פנאי וחופשות',
      applyToSimilar: true,
    })

    const rules = await caller.ledger.listCategoryRules()
    expect(rules).toHaveLength(2)

    for (const rule of rules) {
      await caller.ledger.deleteCategoryRule({ ruleId: rule.id })
    }

    const afterTxns = await caller.ledger.listTransactions({})
    const shuf1After = afterTxns.find((t) => t.id === shuf1.id)!
    const shuf2After = afterTxns.find((t) => t.chargedAmount === -80)!
    const unk2After = afterTxns.find((t) => t.chargedAmount === -60)!

    // Manual override on shuf1 is preserved, while stale rule source is cleared
    expect(shuf1After.household?.category).toBe('קניות ובית')
    expect(shuf1After.autoCategorySource).toBe('heuristic')

    // Non-override shuf2 immediately reverts to heuristic ('מזון וסופר')
    expect(shuf2After.household).toBeUndefined()
    expect(shuf2After.autoCategory).toBe('מזון וסופר')
    expect(shuf2After.autoCategorySource).toBe('heuristic')

    // Non-override unknown merchant reverts to uncategorized
    expect(unk2After.household).toBeUndefined()
    expect(unk2After.autoCategory).toBeUndefined()
    expect(unk2After.autoCategorySource).toBeUndefined()
  })

  it('computes SQL-backed monthly spending summary across >150 rows with refund netting and income/transfer exclusion', async () => {
    const { caller } = setup()

    // Create 160 grocery transactions of -10 ILS each (= 1600 ILS) in 2026-12
    const bulkGroceries = Array.from({ length: 160 }, (_, idx) => ({
      type: 'normal' as const,
      identifier: `groc-${idx}`,
      date: `2026-12-${String((idx % 28) + 1).padStart(2, '0')}`,
      processedDate: `2026-12-${String((idx % 28) + 1).padStart(2, '0')}`,
      originalAmount: -10,
      originalCurrency: 'ILS',
      chargedAmount: -10,
      chargedCurrency: 'ILS',
      description: `שופרסל סניף ${idx}`,
      status: 'completed' as const,
    }))

    await caller.sync.ingestBankBatch(
      makeBankPayload({
        batchId: 'batch-monthly-summary',
        accounts: [
          {
            accountNumber: '12-345-67890',
            currency: 'ILS',
            balance: 20000,
            txns: [
              ...bulkGroceries,
              // Refund of +100 ILS in groceries -> net groceries = 1500 ILS
              {
                type: 'normal',
                identifier: 'groc-refund',
                date: '2026-12-15',
                processedDate: '2026-12-15',
                originalAmount: 100,
                originalCurrency: 'ILS',
                chargedAmount: 100,
                chargedCurrency: 'ILS',
                description: 'שופרסל זיכוי',
                status: 'completed',
              },
              // Income (should be excluded from spending)
              {
                type: 'normal',
                identifier: 'salary-dec',
                date: '2026-12-01',
                processedDate: '2026-12-01',
                originalAmount: 15000,
                originalCurrency: 'ILS',
                chargedAmount: 15000,
                chargedCurrency: 'ILS',
                description: 'משכורת חודשית',
                status: 'completed',
              },
              // Transfer / credit-card settlement (excluded from spending)
              {
                type: 'normal',
                identifier: 'cc-settle',
                date: '2026-12-10',
                processedDate: '2026-12-10',
                originalAmount: -4500,
                originalCurrency: 'ILS',
                chargedAmount: -4500,
                chargedCurrency: 'ILS',
                description: 'חיוב כרטיס אשראי ישראכרט',
                status: 'completed',
              },
              // Uncategorized expense (-75.5) and uncategorized deposit (+500)
              {
                type: 'normal',
                identifier: 'uncat-exp',
                date: '2026-12-12',
                processedDate: '2026-12-12',
                originalAmount: -75.5,
                originalCurrency: 'ILS',
                chargedAmount: -75.5,
                chargedCurrency: 'ILS',
                description: 'עסק מקומי קטן',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'uncat-inc',
                date: '2026-12-12',
                processedDate: '2026-12-12',
                originalAmount: 500,
                originalCurrency: 'ILS',
                chargedAmount: 500,
                chargedCurrency: 'ILS',
                description: 'הפקדה כללית',
                status: 'completed',
              },
              // Previous month transaction (must not be counted in 2026-12)
              {
                type: 'normal',
                identifier: 'nov-exp',
                date: '2026-11-28',
                processedDate: '2026-11-28',
                originalAmount: -999,
                originalCurrency: 'ILS',
                chargedAmount: -999,
                chargedCurrency: 'ILS',
                description: 'שופרסל נובמבר',
                status: 'completed',
              },
            ],
          },
        ],
      }),
    )

    const summary = await caller.ledger.getMonthlySpendingSummary({
      month: '2026-12',
    })
    expect(summary.monthKey).toBe('2026-12')
    expect(summary.monthLabel).toContain('2026')
    expect(summary.totalSpent).toBe(1575.5)
    expect(summary.uncategorizedSpent).toBe(75.5)
    expect(summary.topCategories).toEqual([
      { category: 'מזון וסופר', amount: 1500, count: 161 },
      { category: 'ללא קטגוריה', amount: 75.5, count: 1 },
    ])
  })

  it('stores raw bank payloads in blobs/ without duplicating raw_accounts_json in SQLite', async () => {
    const { backend, caller } = setup()
    await caller.sync.ingestBankBatch(makeBankPayload({ batchId: 'no-dup-json-1' }))
    const row = backend.backendDb.sqlite
      .prepare(
        'SELECT raw_blob_path, raw_accounts_json FROM raw_ingestion_batches WHERE batch_id = ?',
      )
      .get('no-dup-json-1') as {
      raw_blob_path: string | null
      raw_accounts_json: string | null
    }
    expect(row.raw_blob_path).toBeTruthy()
    expect(row.raw_accounts_json).toBeNull()
  })

  it('creates a consistent pre-migration SQLite backup only when pending migrations exist and retains at most 5 backups', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-backup-test-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
    const migrationsDir = path.join(dir, 'migrations')
    const metaDir = path.join(migrationsDir, 'meta')
    fs.mkdirSync(metaDir, { recursive: true })

    const writeMigrations = (
      entries: Array<{ idx: number; when: number; tag: string; sql: string }>,
    ) => {
      for (const entry of entries) {
        fs.writeFileSync(
          path.join(migrationsDir, `${entry.tag}.sql`),
          entry.sql,
          'utf8',
        )
      }
      fs.writeFileSync(
        path.join(metaDir, '_journal.json'),
        JSON.stringify({
          version: '7',
          dialect: 'sqlite',
          entries: entries.map(({ idx, when, tag }) => ({
            idx,
            version: '6',
            when,
            tag,
            breakpoints: true,
          })),
        }),
        'utf8',
      )
    }

    const listBackups = () =>
      fs
        .readdirSync(dir)
        .filter(
          (name) =>
            name.startsWith('famfin.db.pre-migration-') && name.endsWith('.bak'),
        )
        .sort()

    const m0 = {
      idx: 0,
      when: 1_700_000_000_000,
      tag: '0000_init',
      sql: 'CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT NOT NULL);',
    }
    writeMigrations([m0])

    // 1. Fresh DB creation should NOT create a pre-migration backup
    const db0 = createBackendDb({ dbPath, migrationsFolder: migrationsDir })
    db0.sqlite.prepare("INSERT INTO items (label) VALUES ('before-upgrade')").run()
    db0.close()
    expect(listBackups()).toEqual([])

    // 2. Reopening with no pending migrations should NOT create a backup
    const db0Again = createBackendDb({ dbPath, migrationsFolder: migrationsDir })
    db0Again.close()
    expect(listBackups()).toEqual([])

    // 3. Adding a new migration creates a readable pre-migration backup with the old schema & data
    const m1 = {
      idx: 1,
      when: 1_700_000_001_000,
      tag: '0001_add_notes',
      sql: 'ALTER TABLE items ADD COLUMN notes TEXT;',
    }
    writeMigrations([m0, m1])

    const db1 = createBackendDb({ dbPath, migrationsFolder: migrationsDir })
    const upgradedCols = db1.sqlite
      .prepare('PRAGMA table_info(items)')
      .all() as Array<{ name: string }>
    expect(upgradedCols.map((c) => c.name)).toEqual(['id', 'label', 'notes'])
    db1.close()

    const backupsAfterM1 = listBackups()
    expect(backupsAfterM1).toHaveLength(1)

    const backupSqlite = new Database(path.join(dir, backupsAfterM1[0]!), {
      readonly: true,
    })
    try {
      const backupCols = backupSqlite
        .prepare('PRAGMA table_info(items)')
        .all() as Array<{ name: string }>
      expect(backupCols.map((c) => c.name)).toEqual(['id', 'label'])
      const rows = backupSqlite
        .prepare('SELECT label FROM items')
        .all() as Array<{ label: string }>
      expect(rows).toEqual([{ label: 'before-upgrade' }])
    } finally {
      backupSqlite.close()
    }

    // 4. Applying 6 more migrations sequentially keeps at most the latest 5 backups
    const allMigrations = [m0, m1]
    for (let i = 2; i <= 7; i++) {
      allMigrations.push({
        idx: i,
        when: 1_700_000_000_000 + i * 1_000,
        tag: `000${i}_step_${i}`,
        sql: `CREATE TABLE step_${i} (id INTEGER PRIMARY KEY);`,
      })
      writeMigrations(allMigrations)
      const dbStep = createBackendDb({ dbPath, migrationsFolder: migrationsDir })
      dbStep.close()
    }

    const finalBackups = listBackups()
    expect(finalBackups).toHaveLength(5)
    expect(finalBackups).not.toContain(backupsAfterM1[0])
  })

  it('unifies FamFin data directory resolution with safe fallback to legacy @famfin/desktop', () => {
    const homeDir = '/Users/demo'
    const canonicalDir = path.join(
      homeDir,
      'Library',
      'Application Support',
      'FamFin',
    )
    const legacyDir = path.join(
      homeDir,
      'Library',
      'Application Support',
      '@famfin',
      'desktop',
    )

    // Fresh user: resolves canonical FamFin directory
    expect(
      resolveFamFinDataDir({
        platform: 'darwin',
        homeDir,
        existsSync: () => false,
      }),
    ).toBe(canonicalDir)

    // Existing legacy DB without canonical DB: preserves legacy directory
    expect(
      resolveFamFinDbPath({
        platform: 'darwin',
        homeDir,
        existsSync: (p) => p === path.join(legacyDir, 'famfin.db'),
      }),
    ).toBe(path.join(legacyDir, 'famfin.db'))

    // Canonical DB exists: always prefers canonical directory even if legacy also exists
    expect(
      resolveFamFinDbPath({
        platform: 'darwin',
        homeDir,
        existsSync: (p) =>
          p === path.join(canonicalDir, 'famfin.db') ||
          p === path.join(legacyDir, 'famfin.db'),
      }),
    ).toBe(path.join(canonicalDir, 'famfin.db'))
  })

  it('throws typed TRPCError codes for domain error conditions', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-trpc-codes-'))
    const backend = createLocalBackend({
      dbPath: path.join(dir, 'famfin.db'),
      migrationsFolder: DEFAULT_MIGRATIONS_FOLDER,
      secretStore: new InMemoryBackendSecretStore(),
    })

    const expectTrpcCode = async (
      fn: () => Promise<unknown>,
      expectedCode: TRPCError['code'],
    ) => {
      try {
        await fn()
        expect.fail(`Expected TRPCError with code ${expectedCode}`)
      } catch (err) {
        expect(err).toBeInstanceOf(TRPCError)
        expect((err as TRPCError).code).toBe(expectedCode)
      }
    }

    try {
      const caller = backend.createCaller()

      // NOT_FOUND
      await expectTrpcCode(
        () =>
          caller.ledger.updateTransactionHousehold({
            transactionId: 'missing-tx-id',
            category: 'מזון',
          }),
        'NOT_FOUND',
      )
      await expectTrpcCode(
        () => caller.sources.deleteBatch({ batchRowId: 'missing-batch-id' }),
        'NOT_FOUND',
      )
      await expectTrpcCode(
        () => caller.cashflow.deleteEarmark({ earmarkId: 'missing-earmark' }),
        'NOT_FOUND',
      )

      // BAD_REQUEST
      await expectTrpcCode(
        () => caller.pension.uploadMasleka({ files: [] }),
        'BAD_REQUEST',
      )
      await expectTrpcCode(
        () =>
          caller.cashflow.setCategoryTarget({
            category: '   ',
            targetAmount: 1000,
          }),
        'BAD_REQUEST',
      )

      // PRECONDITION_FAILED
      await expectTrpcCode(
        () => caller.investments.triggerIbkrSync({ force: true }),
        'PRECONDITION_FAILED',
      )

      // CONFLICT: undoing a proposal that is not in applied state
      await expectTrpcCode(
        () =>
          caller.proposals.undo({
            proposalId: 'prop-not-applied',
            resolution: { status: 'dismissed', updatedAt: Date.now() },
          }),
        'CONFLICT',
      )
    } finally {
      backend.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
