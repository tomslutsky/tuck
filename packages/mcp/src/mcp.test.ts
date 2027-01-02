import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createBackendDb,
  createLocalBackend,
  createReadOnlyBackend,
} from '@tuck/backend'
import { TUCK_SNAPSHOT_SCHEMA, parseTuckSnapshot } from '@tuck/shared'
import { mobileSnapshotSchema } from '@tuck/shared/mobile'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createBackendProposalAdapter,
  createBackendReadAdapter,
  redactSensitiveText,
} from './adapter.ts'
import { buildMobileSnapshot } from './mobile.ts'
import { createTuckMcpServer } from './server.ts'
import { buildTuckSnapshot } from './snapshotBuilder.ts'
import type { TuckReadAdapter } from './server.ts'

describe('@tuck/mcp read-only server & privacy boundary', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  async function createSeededTempDb() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-mcp-test-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'tuck.db')
    const backend = createLocalBackend({ dbPath })
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'mcp-test-batch-001',
      source: {
        collector: 'test',
        collectorVersion: '1.0.0',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-11-15T10:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-678901',
          currency: 'ILS',
          balance: 24500,
          txns: [
            {
              type: 'normal',
              date: '2026-11-10T00:00:00.000Z',
              processedDate: '2026-11-10T00:00:00.000Z',
              originalAmount: -420.5,
              originalCurrency: '₪',
              chargedAmount: -420.5,
              chargedCurrency: '₪',
              description: 'שופרסל דיל 312345678 person@example.com',
              memo: 'SECRET-MEMO-99887766',
              status: 'completed',
            },
            {
              type: 'normal',
              date: '2026-11-12T00:00:00.000Z',
              processedDate: '2026-11-12T00:00:00.000Z',
              originalAmount: 18500,
              originalCurrency: 'ILS',
              chargedAmount: 18500,
              description: 'משכורת חודשית',
              status: 'completed',
            },
          ],
        },
      ],
    })

    await caller.cashflow.upsertEarmark({
      name: 'ביטוח רכב',
      monthlyContribution: 400,
      startMonth: '2026-11',
      notes: 'PRIVATE-EARMARK-NOTE-XYZ',
    })

    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'GRANT-SECRET-776655',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 100,
      vestedShares: 40,
      unvestedShares: 60,
      soldShares: 0,
      trusteeName: 'PRIVATE-TRUSTEE-NAME',
      notes: 'PRIVATE-GRANT-NOTE',
      tranches: [
        {
          grantId: 'GRANT-SECRET-776655',
          vestDate: '2026-06-01',
          shares: 40,
          status: 'vested',
        },
      ],
    })

    backend.close()
    return dbPath
  }

  it('redacts IDs, account numbers, IBANs, phone numbers, and emails from text', () => {
    expect(
      redactSensitiveText(
        'העברה אל 12-345-678901 ת.ז 312345678 טל 052-123-4567 a@b.co.il',
      ),
    ).toBe(
      'העברה אל [REDACTED-ACCT] ת.ז [REDACTED-ID] טל [REDACTED-PHONE] [REDACTED-EMAIL]',
    )
  })

  it('exposes all read-only and proposal tools when proposalAdapter is provided and leaks zero PII', async () => {
    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)
    const server = createTuckMcpServer(adapter, proposalAdapter)

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test-client', version: '1.0.0' })

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ])

    try {
      const { tools } = await client.listTools()
      const toolNames = tools.map((t) => t.name).sort()
      expect(toolNames).toEqual([
        'compare_scenarios',
        'get_household_overview',
        'get_investments_and_equity',
        'get_monthly_cashflow',
        'get_net_wealth',
        'get_pension_overview',
        'list_accounts',
        'list_category_rules',
        'list_earmarks',
        'list_recurring_charges',
        'propose_cashflow_targets',
        'propose_category_rule',
        'propose_data_sync',
        'propose_earmark_change',
        'propose_equity_grant_update',
        'propose_settings_update',
        'propose_transaction_updates',
        'search_transactions',
        'simulate_israeli_tax',
      ])
      for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint).toBe(true)
        expect(tool.annotations?.destructiveHint).toBe(false)
      }

      const callJson = async (
        name: string,
        args: Record<string, unknown> = {},
      ) => {
        const res = await client.callTool({ name, arguments: args })
        const raw = (res.content as Array<{ text: string }>)[0].text
        return { raw, data: JSON.parse(raw) }
      }

      const allCalls = await Promise.all([
        callJson('get_household_overview'),
        callJson('get_monthly_cashflow', { month: '2026-11' }),
        callJson('list_accounts'),
        callJson('list_earmarks'),
        callJson('get_investments_and_equity'),
        callJson('get_pension_overview'),
        callJson('search_transactions', {
          startDate: '2026-11-01',
          endDate: '2026-11-30',
        }),
        callJson('get_net_wealth', { asOfDate: '2026-11-15' }),
        callJson('compare_scenarios', { asOfDate: '2026-11-15' }),
        callJson('simulate_israeli_tax', {
          baseAnnualGrossIls: 650000,
          ordinaryIncomeDeltaIls: 50000,
          capitalGainsDeltaIls: 150000,
        }),
      ])

      const combinedOutput = allCalls.map((c) => c.raw).join('\n')

      // Strict privacy assertions: NONE of these secrets/identifiers may appear anywhere
      const forbiddenTokens = [
        '12-345-678901',
        '678901',
        '8901',
        '312345678',
        'person@example.com',
        'SECRET-MEMO-99887766',
        'PRIVATE-EARMARK-NOTE-XYZ',
        'GRANT-SECRET-776655',
        'PRIVATE-TRUSTEE-NAME',
        'PRIVATE-GRANT-NOTE',
      ]
      for (const forbidden of forbiddenTokens) {
        expect(combinedOutput).not.toContain(forbidden)
      }

      // Functional assertions still hold
      const accountsData = allCalls[2].data
      expect(accountsData.accounts).toHaveLength(1)
      expect(accountsData.accounts[0].accountAlias).toBe('account #1')
      expect(accountsData.accounts[0].balance).toBe(24500)

      const searchData = allCalls[6].data
      expect(searchData.matchedCount).toBe(2)
      expect(searchData.totalsByCurrency.ILS.outflows).toBe(420.5)
      expect(searchData.transactions[0].id).toBeTruthy()
      expect(allCalls[3].data.earmarks[0].id).toBeTruthy()
    } finally {
      await client.close()
      await server.close()
      readOnly.close()
    }
  })

  it('registers ONLY read tools when proposalAdapter is omitted (cloud-relay / standalone read-only mode) and registers propose_* tools when provided', async () => {
    const readOnlyToolNames = [
      'compare_scenarios',
      'get_household_overview',
      'get_investments_and_equity',
      'get_monthly_cashflow',
      'get_net_wealth',
      'get_pension_overview',
      'list_accounts',
      'list_category_rules',
      'list_earmarks',
      'list_recurring_charges',
      'search_transactions',
      'simulate_israeli_tax',
    ]

    // Verify pure async read adapter works with zero SQLite/backend dependency
    const mockAsyncReadAdapter: TuckReadAdapter = {
      getHouseholdOverview: async () => ({ ok: true }),
      getNetWealth: async () => ({ ok: true }),
      compareScenarios: async () => ({ ok: true }),
      simulateIsraeliTax: async () => ({ ok: true }),
      getMonthlyCashFlow: async () => ({ ok: true }),
      listAccounts: async () => [],
      listEarmarks: async () => [],
      listCategoryRules: async () => [],
      listRecurringCharges: async () => ({
        summary: {
          activeCount: 0,
          monthlyTotalIls: 0,
          annualTotalIls: 0,
          priceIncreaseCount: 0,
        },
        items: [],
      }),
      getInvestmentsAndEquity: async () => ({ ok: true }),
      getPensionOverview: async () => ({ ok: true }),
      searchTransactions: async () => ({ transactions: [] }),
    }

    const readOnlyServer = createTuckMcpServer(mockAsyncReadAdapter)
    const [roClientTransport, roServerTransport] =
      InMemoryTransport.createLinkedPair()
    const roClient = new Client({
      name: 'test-client-read-only',
      version: '1.0.0',
    })
    await Promise.all([
      readOnlyServer.connect(roServerTransport),
      roClient.connect(roClientTransport),
    ])

    try {
      const { tools } = await roClient.listTools()
      const names = tools.map((t) => t.name).sort()
      expect(names).toEqual(readOnlyToolNames)
      expect(names.some((name) => name.startsWith('propose_'))).toBe(false)

      const res = await roClient.callTool({
        name: 'get_household_overview',
        arguments: {},
      })
      expect(
        JSON.parse((res.content as Array<{ text: string }>)[0]!.text),
      ).toEqual({ ok: true })
    } finally {
      await roClient.close()
      await readOnlyServer.close()
    }

    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const readAdapter = createBackendReadAdapter(readOnly.runQuery)
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)
    const fullServer = createTuckMcpServer(readAdapter, proposalAdapter)
    const [fullClientTransport, fullServerTransport] =
      InMemoryTransport.createLinkedPair()
    const fullClient = new Client({
      name: 'test-client-with-proposals',
      version: '1.0.0',
    })
    await Promise.all([
      fullServer.connect(fullServerTransport),
      fullClient.connect(fullClientTransport),
    ])

    try {
      const { tools } = await fullClient.listTools()
      const names = tools.map((t) => t.name).sort()
      expect(names.filter((name) => name.startsWith('propose_'))).toEqual([
        'propose_cashflow_targets',
        'propose_category_rule',
        'propose_data_sync',
        'propose_earmark_change',
        'propose_equity_grant_update',
        'propose_settings_update',
        'propose_transaction_updates',
      ])
      expect(names).toHaveLength(readOnlyToolNames.length + 7)
    } finally {
      await fullClient.close()
      await fullServer.close()
      readOnly.close()
    }
  })

  it('validates and builds read-only transaction update proposals without mutating SQLite or leaking PII', async () => {
    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)
    const server = createTuckMcpServer(adapter, proposalAdapter)

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test-client-proposal', version: '1.0.0' })

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ])

    try {
      const searchRes = await client.callTool({
        name: 'search_transactions',
        arguments: { startDate: '2026-11-01', endDate: '2026-11-30' },
      })
      const searchData = JSON.parse(
        (searchRes.content as Array<{ text: string }>)[0].text,
      )
      const shufersalTx = searchData.transactions.find((t: { description: string }) =>
        t.description.includes('שופרסל'),
      )
      expect(shufersalTx).toBeDefined()

      const earmarksRes = await client.callTool({
        name: 'list_earmarks',
        arguments: {},
      })
      const earmarkId = JSON.parse(
        (earmarksRes.content as Array<{ text: string }>)[0].text,
      ).earmarks[0].id

      const proposalRes = await client.callTool({
        name: 'propose_transaction_updates',
        arguments: {
          reason: 'סימון הוצאה כחד-פעמית ושיוך למעטפה',
          updates: [
            {
              transactionId: shufersalTx.id,
              oneOff: true,
              category: 'חופשה',
              earmarkId,
              notes: 'טיול יפן 312345678',
            },
          ],
        },
      })
      expect(proposalRes.isError).toBeFalsy()
      const rawProposal = (proposalRes.content as Array<{ text: string }>)[0].text
      const proposal = JSON.parse(rawProposal)

      expect(proposal.kind).toBe('tuck.proposal/v1')
      expect(proposal.action).toBe('batch_update_transactions')
      expect(proposal.proposalId).toBeTruthy()
      expect(proposal.itemCount).toBe(1)
      expect(proposal.totalAmountIls).toBe(-420.5)
      expect(proposal.warnings).toBeUndefined()
      expect(proposal.items[0].chargedCurrency).toBe('ILS')
      expect(proposal.items[0].accountAlias).toBe('account #1')
      expect(proposal.items[0].before.oneOff).toBe(false)
      expect(proposal.items[0].after.oneOff).toBe(true)
      expect(proposal.items[0].after.category).toBe('חופשה')
      expect(proposal.items[0].after.earmarkId).toBe(earmarkId)
      expect(proposal.items[0].after.earmarkName).toBe('ביטוח רכב')
      expect(proposal.items[0].after.notes).toBe('טיול יפן [REDACTED-ID]')

      // Privacy check on proposal output
      expect(rawProposal).not.toContain('12-345-678901')
      expect(rawProposal).not.toContain('312345678')
      expect(rawProposal).not.toContain('person@example.com')

      // Validation errors return isError=true
      const badTxRes = await client.callTool({
        name: 'propose_transaction_updates',
        arguments: {
          reason: 'בדיקה',
          updates: [{ transactionId: 'non-existent-id', oneOff: true }],
        },
      })
      expect(badTxRes.isError).toBe(true)

      const badEarmarkRes = await client.callTool({
        name: 'propose_transaction_updates',
        arguments: {
          reason: 'בדיקה',
          updates: [
            { transactionId: shufersalTx.id, earmarkId: 'missing-earmark' },
          ],
        },
      })
      expect(badEarmarkRes.isError).toBe(true)

      // Domain-scoped read-only proposals: category rule, targets, earmark, settings, sync, equity grant
      const rulePropRes = await client.callTool({
        name: 'propose_category_rule',
        arguments: {
          reason: 'סיווג קבוע לשופרסל',
          mode: 'upsert',
          transactionId: shufersalTx.id,
          category: 'מזון וסופר',
        },
      })
      expect(rulePropRes.isError).toBeFalsy()
      const rulePropRaw = (rulePropRes.content as Array<{ text: string }>)[0].text
      const ruleProp = JSON.parse(rulePropRaw)
      expect(ruleProp.action).toBe('upsert_category_rule')
      expect(ruleProp.affectedCount).toBe(1)
      expect(rulePropRaw).not.toContain('312345678')
      expect(rulePropRaw).not.toContain('person@example.com')

      const targetsPropRes = await client.callTool({
        name: 'propose_cashflow_targets',
        arguments: {
          reason: 'יעד מזון',
          updates: [{ category: 'מזון וסופר', targetAmount: 3200 }],
        },
      })
      expect(targetsPropRes.isError).toBeFalsy()
      expect(
        JSON.parse((targetsPropRes.content as Array<{ text: string }>)[0].text)
          .action,
      ).toBe('set_category_targets')

      const earmarkPropRes = await client.callTool({
        name: 'propose_earmark_change',
        arguments: {
          reason: 'עדכון מעטפת ביטוח',
          operation: 'override_month',
          earmarkId,
          monthKey: '2026-11',
          overrideAmount: 0,
        },
      })
      expect(earmarkPropRes.isError).toBeFalsy()
      const earmarkPropRaw = (earmarkPropRes.content as Array<{ text: string }>)[0].text
      expect(JSON.parse(earmarkPropRaw).action).toBe('set_earmark_override')
      expect(earmarkPropRaw).not.toContain('PRIVATE-EARMARK-NOTE-XYZ')

      const settingsPropRes = await client.callTool({
        name: 'propose_settings_update',
        arguments: {
          reason: 'עדכון רצפת מזומן ושכ״ד',
          emergencyFloor: 25000,
          currentMonthlyRent: 7200,
        },
      })
      expect(settingsPropRes.isError).toBeFalsy()
      const settingsProp = JSON.parse(
        (settingsPropRes.content as Array<{ text: string }>)[0].text,
      )
      expect(settingsProp.action).toBe('update_household_settings')
      expect(settingsProp.diffs).toHaveLength(2)

      const syncPropRes = await client.callTool({
        name: 'propose_data_sync',
        arguments: {
          reason: 'רענון שערים ובנק הפועלים',
          targets: ['boi_fx', 'hapoalim'],
        },
      })
      expect(syncPropRes.isError).toBeFalsy()
      const syncProp = JSON.parse(
        (syncPropRes.content as Array<{ text: string }>)[0].text,
      )
      expect(syncProp.action).toBe('run_data_sync')
      expect(syncProp.items).toHaveLength(2)

      const invRes = await client.callTool({
        name: 'get_investments_and_equity',
        arguments: {},
      })
      const grantRowId = JSON.parse(
        (invRes.content as Array<{ text: string }>)[0].text,
      ).equityGrants[0].grantRowId
      expect(grantRowId).toBeTruthy()

      const eqPropRes = await client.callTool({
        name: 'propose_equity_grant_update',
        arguments: {
          reason: 'עדכון מחיר הענקה 102',
          grantRowId,
          grantPrice: 142,
          grantPriceCurrency: 'USD',
        },
      })
      expect(eqPropRes.isError).toBeFalsy()
      const eqPropRaw = (eqPropRes.content as Array<{ text: string }>)[0].text
      const eqProp = JSON.parse(eqPropRaw)
      expect(eqProp.action).toBe('update_equity_grant')
      expect(eqProp.grantAlias).toBe('grant #1')
      expect(eqPropRaw).not.toContain('GRANT-SECRET-776655')
    } finally {
      await client.close()
      await server.close()
      readOnly.close()
    }
  })

  it('strictly opens SQLite readonly with zero write tools registered', async () => {
    const dbPath = await createSeededTempDb()
    const roDb = createBackendDb({ dbPath, readonly: true })
    try {
      expect(roDb.sqlite.readonly).toBe(true)
      expect(() =>
        roDb.writeTransaction(() => {
          // should never run
        }),
      ).toThrow('read-only')
      expect(() =>
        roDb.sqlite.exec("DELETE FROM households WHERE id = 'none'"),
      ).toThrow(/readonly/i)
    } finally {
      roDb.close()
    }

    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)
    const server = createTuckMcpServer(adapter, proposalAdapter)

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test-client-ro-invariant', version: '1.0.0' })

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ])

    try {
      const { tools } = await client.listTools()
      const names = tools.map((t) => t.name)
      expect(names).not.toContain('upsert_scenario')
      expect(names).not.toContain('delete_scenario')
      expect(names).toContain('compare_scenarios')
      for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint).toBe(true)
        expect(tool.annotations?.destructiveHint).toBe(false)
      }

      // Ad-hoc scenario comparison still works read-only without mutating DB
      const cmpRes = await client.callTool({
        name: 'compare_scenarios',
        arguments: {
          asOfDate: '2026-11-15',
          adHocScenario: {
            name: 'דירה לדוגמה',
            kind: 'rental',
            params: { version: 1, monthlyRentDeltaIls: 1300, oneOffMoveCostIls: 6000 },
          },
        },
      })
      const cmp = JSON.parse(
        (cmpRes.content as Array<{ text: string }>)[0].text,
      )
      expect(cmp.scenarios).toHaveLength(1)
      expect(cmp.scenarios[0].name).toBe('דירה לדוגמה')
    } finally {
      await client.close()
      await server.close()
      readOnly.close()
    }
  })

  it('preserves normalized matchKey without redacting it in propose_category_rule while redacting sampleDescription', async () => {
    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)

    try {
      const prop = proposalAdapter.proposeCategoryRule({
        reason: 'סיווג חנות',
        mode: 'upsert',
        matchKey: '  WOLT TEL AVIV 9876543  ',
        category: 'מסעדות',
      })
      expect(prop.action).toBe('upsert_category_rule')
      expect(prop.matchKey).toBe('wolt tel aviv')
      expect(prop.matchKey).not.toContain('[REDACTED')
      expect(prop.sampleDescription).toContain('[REDACTED-ID]')
    } finally {
      readOnly.close()
    }
  })

  it('finds transactions older than the newest 500 rows via SQL filtering', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-mcp-sql-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'tuck.db')
    const backend = createLocalBackend({ dbPath })
    const caller = backend.createCaller()

    const txns = [
      {
        type: 'normal' as const,
        identifier: 'OLD-TX-1',
        date: '2025-01-10',
        processedDate: '2025-01-10',
        originalAmount: -320,
        originalCurrency: 'ILS',
        chargedAmount: -320,
        chargedCurrency: 'ILS',
        description: 'Ancient Hardware Store',
        status: 'completed' as const,
      },
      {
        type: 'normal' as const,
        identifier: 'OLD-TX-2',
        date: '2025-01-15',
        processedDate: '2025-01-15',
        originalAmount: -180,
        originalCurrency: 'ILS',
        chargedAmount: -180,
        chargedCurrency: 'ILS',
        description: 'Ancient Hardware Store',
        status: 'completed' as const,
      },
    ]

    for (let i = 0; i < 520; i++) {
      const day = String((i % 28) + 1).padStart(2, '0')
      const month = String(((Math.floor(i / 28) % 10) + 1)).padStart(2, '0')
      txns.push({
        type: 'normal' as const,
        identifier: `NEW-TX-${i}`,
        date: `2026-${month}-${day}`,
        processedDate: `2026-${month}-${day}`,
        originalAmount: -25,
        originalCurrency: 'ILS',
        chargedAmount: -25,
        chargedCurrency: 'ILS',
        description: `Daily Coffee ${i}`,
        status: 'completed' as const,
      })
    }

    await caller.sync.ingestBankBatch({
      batchId: 'mcp-sql-520-batch',
      source: {
        collector: 'test',
        collectorVersion: '1.0.0',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2025-01-01',
        scrapedAt: '2026-12-01T10:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-678901',
          currency: 'ILS',
          balance: 10000,
          txns,
        },
      ],
    })
    backend.close()

    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    try {
      const res = adapter.searchTransactions({
        startDate: '2025-01-01',
        endDate: '2025-01-31',
        search: 'ancient hardware',
      })
      expect(res.matchedCount).toBe(2)
      expect(res.returnedCount).toBe(2)
      expect(res.truncated).toBe(false)
      expect(res.totalsByCurrency.ILS?.outflows).toBe(500)
      expect(res.transactions.map((t) => t.date)).toEqual([
        '2025-01-15',
        '2025-01-10',
      ])
    } finally {
      readOnly.close()
    }
  })

  it('assigns deterministic grant aliases across get_net_wealth, get_investments_and_equity, and propose_equity_grant_update, and redacts spaced cards/IBANs/names/descriptions', async () => {
    expect(
      redactSensitiveText(
        'Card 4580 1234 5678 9012 IBAN IL62 0108 0000 0009 9999 999',
      ),
    ).toBe('Card [REDACTED-CARD] IBAN [REDACTED-IBAN]')

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-mcp-alias-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'tuck.db')
    const backend = createLocalBackend({ dbPath })
    const caller = backend.createCaller()

    await caller.sync.ingestBatch({
      schema: 'tuck.batch/v1',
      kind: 'market/v1',
      payload: {
        provider: 'test-market',
        fxRates: [
          // Inverse ILS -> USD rate to verify get_household_overview derives FX from getNetWealth
          {
            fromCurrency: 'ILS',
            toCurrency: 'USD',
            rate: 0.25,
            reportDate: '2026-11-15',
          },
        ],
        symbolPrices: [
          {
            symbol: 'ACME',
            price: 100,
            currency: 'USD',
            reportDate: '2026-11-15',
          },
        ],
      },
    })

    await caller.sync.ingestBatch({
      schema: 'tuck.batch/v1',
      kind: 'brokerage/v1',
      payload: {
        provider: 'ibkr',
        coverageStart: '2026-11-01',
        coverageEnd: '2026-11-15',
        fxRates: [],
        accounts: [
          {
            accountNumber: 'U-999',
            baseCurrency: 'USD',
            cashBalances: [],
            positions: [
              {
                symbol: 'OPT1',
                description: 'Option for 4580 1234 5678 9012',
                currency: 'USD',
                quantity: 1,
                multiplier: 100,
                marketValue: 500,
                asOfDate: '2026-11-15',
                restrictionStatus: 'sellable',
              },
              {
                symbol: 'ACME',
                description: 'Locked 102 should not double count',
                currency: 'USD',
                quantity: 10,
                marketValue: 1000,
                asOfDate: '2026-11-15',
                restrictionStatus: 'locked_102',
              },
            ],
            activities: [],
          },
        ],
      },
    })

    // Insert GRANT-Z (heldVested=10) BEFORE GRANT-A (heldVested=0).
    // Sorted order: GRANT-A => grant #1, GRANT-Z => grant #2.
    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'GRANT-Z-HELD',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 10,
      vestedShares: 10,
      unvestedShares: 0,
      soldShares: 0,
      grantPrice: 50,
      grantPriceCurrency: 'USD',
    })
    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'GRANT-A-UNVESTED',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 20,
      vestedShares: 0,
      unvestedShares: 20,
      soldShares: 0,
    })

    await caller.cashflow.upsertEarmark({
      name: 'חופשה 4580 1234 5678 9012',
      monthlyContribution: 500,
      startMonth: '2026-11',
    })
    await caller.planning.upsertScenario({
      name: 'דירה IL62 0108 0000 0009 9999 999',
      kind: 'rental',
      params: { version: 1, monthlyRentDeltaIls: 1000 },
    })
    backend.close()

    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const proposalAdapter = createBackendProposalAdapter(readOnly.runQuery)
    try {
      const inv = adapter.getInvestmentsAndEquity()
      const net = adapter.getNetWealth({ asOfDate: '2026-11-15' })
      const overview = adapter.getHouseholdOverview()
      const earmarks = adapter.listEarmarks()
      const cmp = adapter.compareScenarios({ asOfDate: '2026-11-15' })

      // GRANT-Z-HELD is grant #2 everywhere (GRANT-A-UNVESTED is grant #1 even though netWealth filters it out)
      const heldGrantInv = inv.equityGrants.find((g) => g.heldVestedShares === 10)!
      expect(heldGrantInv.grantAlias).toBe('grant #2')
      expect(net.equity.grants).toHaveLength(1)
      expect(net.equity.grants[0]?.grantAlias).toBe('grant #2')

      const prop = proposalAdapter.proposeEquityGrantUpdate({
        reason: 'עדכון מחיר הענקה',
        grantRowId: heldGrantInv.grantRowId,
        grantPrice: 60,
      })
      expect(prop.grantAlias).toBe('grant #2')

      // get_household_overview derives directly from getNetWealth (inverse FX 1/0.25=4, locked_102 excluded)
      expect(overview.fxRatesToIls.USD?.rate).toBe(4)
      expect(overview.netWorthIls.brokeragePositionsIls).toBe(2000) // $500 * 4 (locked_102 excluded)
      expect(overview.netWorthIls.vestedEquityIls).toBe(4000) // 10 * $100 * 4
      expect(overview.netWorthIls.totalIls).toBe(6000)

      // Redaction of position description, earmark name, and scenario name
      const optPos = inv.positions.find((p) => p.symbol === 'OPT1')
      expect(optPos?.description).toBe('Option for [REDACTED-CARD]')
      expect(earmarks[0]?.name).toBe('חופשה [REDACTED-CARD]')
      expect(cmp.scenarios[0]?.name).toBe('דירה [REDACTED-IBAN]')
    } finally {
      readOnly.close()
    }
  })

  it('reserves dated installments and recurring bills only once in the phone budget', async () => {
    const backend = createLocalBackend({ dbPath: await createSeededTempDb() })
    try {
      const txn = (day: string, description: string, amount: number) => ({
        type: 'normal' as const,
        originalCurrency: 'ILS',
        chargedCurrency: 'ILS',
        date: day + 'T12:00:00Z',
        processedDate: day + 'T12:00:00Z',
        originalAmount: amount,
        chargedAmount: amount,
        description,
        status: 'completed' as const,
      })
      await backend.createCaller().sync.ingestBankBatch({
        batchId: 'mobile-plan',
        source: {
          collector: 'test',
          collectorVersion: '1',
          provider: 'max',
          mode: 'fixture',
        },
        coverage: {
          startDate: '2026-07-01',
          scrapedAt: '2026-11-15T12:00:00Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: '7777888899990000',
            currency: 'ILS',
            txns: [
              ...['08', '09', '10'].flatMap((m) => [
                txn('2026-' + m + '-20', 'Netflix', -50),
                {
                  ...txn('2026-' + m + '-14', 'מוצר חיסכון', -70),
                  category: 'חיסכון והשקעות',
                },
                txn(
                  '2026-' + (Number(m) - 1).toString().padStart(2, '0') + '-29',
                  'מנוי אחר',
                  -45,
                ),
                txn('2026-' + m + '-05', 'Spotify', -30),
              ]),
              txn('2026-11-05', 'Spotify', -30),
              {
                ...txn('2026-11-25', 'אופניים', -200),
                type: 'installments',
                installments: { number: 2, total: 3 },
                status: 'pending',
              },
            ],
          },
        ],
      })
      const data = buildMobileSnapshot(backend, {
        now: new Date('2026-11-15T12:00:00Z'),
      })
      const plan = data.months[0].plan!
      expect(plan.fixed).toHaveLength(4)
      expect(plan.fixed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            amount: 200,
            paid: false,
            source: 'scheduled',
          }),
          expect.objectContaining({
            amount: 45,
            source: 'estimated',
            priorUnconfirmed: true,
            date: '2026-11-29',
          }),
          expect.objectContaining({ amount: 30, paid: true }),
          expect.objectContaining({ amount: 50, paid: false }),
        ]),
      )
      expect(plan.savings).toBe(400)
      expect(plan.averageToDate).toBe(0)
      expect(plan.daily[15]).toBe(420.5)
      const transactionId = data.transactions.find(
        (t) => t.description === 'Spotify' && t.date.startsWith('2026-11'),
      )!.id
      const classify = async (
        spendingKind: 'fixed' | 'variable' | null,
        oneOff = false,
      ) => {
        await backend
          .createCaller()
          .ledger.updateTransactionHousehold({
            transactionId,
            spendingKind,
            oneOff,
          })
        return buildMobileSnapshot(backend, {
          now: new Date('2026-11-15T12:00:00Z'),
        }).months[0]
      }
      const variable = await classify('variable')
      expect(variable.plan?.daily[15]).toBe(450.5)
      expect(variable.plan?.fixed).toHaveLength(3)
      expect((await classify('fixed')).plan?.daily[15]).toBe(420.5)
      const once = await classify(null, true)
      expect(once.oneOff).toBe(30)
      expect(once.plan?.fixed).toHaveLength(3)
      expect((await classify(null)).plan).toEqual(plan)
      expect(plan.forecast?.[30]).toBe(420.5)
      expect(plan.categories.reduce((sum, c) => sum + c.amount, 0)).toBe(420.5)
    } finally {
      backend.close()
    }
  })

  it('links only reconciled card cycles and exposes only card suffixes to mobile', async () => {
    const backend = createLocalBackend({ dbPath: await createSeededTempDb() })
    try {
      const txn = (amount: number, day: string, billing: string) => ({
        type: 'normal' as const,
        originalCurrency: 'ILS',
        chargedCurrency: 'ILS',
        status: 'completed' as const,
        date: '2026-11-' + day + 'T10:00:00Z',
        processedDate: billing + 'T10:00:00Z',
        originalAmount: amount,
        chargedAmount: amount,
        description: 'בדיקה',
      })
      await backend.createCaller().sync.ingestBankBatch({
        batchId: 'mobile-link',
        source: {
          collector: 'test',
          collectorVersion: '1',
          provider: 'max',
          mode: 'fixture',
        },
        coverage: {
          startDate: '2026-11-01',
          scrapedAt: '2026-11-15T12:00:00Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: '7777888899990000',
            balance: -85,
            currency: 'ILS',
            txns: [
              txn(-100, '04', '2026-11-20'),
              txn(15, '07', '2026-11-20'),
              txn(-99, '10', '2026-12-20'),
            ],
          },
          {
            accountNumber: '1122',
            balance: -40,
            currency: 'ILS',
            txns: [txn(-39.99, '08', '2026-11-20')],
          },
        ],
      })
      const data = buildMobileSnapshot(backend, {
        now: new Date('2026-11-15T12:00:00Z'),
      })
      const [linked, unlinked] = data.months[0].debits
      expect(linked).toMatchObject({
        source: 'reconciled',
        lastFour: '0000',
        amount: 85,
        date: '2026-11-20',
      })
      expect(linked.transactionIds).toHaveLength(2)
      expect(unlinked).toMatchObject({
        source: 'open',
        date: null,
        lastFour: '1122',
      })
      expect(unlinked.transactionIds).toBeUndefined()
      expect(
        data.transactions
          .filter((t) => linked.transactionIds!.includes(t.id))
          .map((t) => t.lastFour),
      ).toEqual(['0000', '0000'])
      expect(
        data.transactions
          .filter((t) => t.account.startsWith('hapoalim'))
          .every((t) => !t.lastFour),
      ).toBe(true)
      expect(JSON.stringify(data)).not.toMatch(/7777888899990000|678901/)
    } finally {
      backend.close()
    }
  })

  it('projects covered desktop months and a redacted ledger across Jerusalem rollover', async () => {
    const dbPath = await createSeededTempDb()
    const backend = createLocalBackend({ dbPath })
    try {
      await backend.createCaller().sync.ingestBankBatch({
        batchId: 'mobile-card',
        source: {
          collector: 'test',
          collectorVersion: '1',
          provider: 'max',
          mode: 'fixture',
        },
        coverage: {
          startDate: '2026-10-01',
          scrapedAt: '2026-11-13T12:00:00Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: '7777888899990000',
            currency: 'ILS',
            txns: [
              {
                type: 'installments',
                installments: { number: 2, total: 3 },
                date: '2026-10-31T22:00:00Z',
                processedDate: '2026-11-01T00:00:00Z',
                originalAmount: -18,
                originalCurrency: 'USD',
                chargedAmount: -18,
                chargedCurrency: 'USD',
                description: 'חנות לדוגמה',
                status: 'pending',
              },
            ],
          },
        ],
        futureDebits: [
          { amount: -520, amountCurrency: 'ILS', chargeDate: '2026-12-05' },
        ],
      })
      const mobile = buildMobileSnapshot(backend, {
        now: new Date('2026-11-30T22:00:00Z'),
        transactionMonths: 2,
      })
      const json = JSON.stringify(mobile)
      expect(mobileSnapshotSchema.parse(JSON.parse(json))).toEqual(mobile)
      expect(mobile.months.map((m) => m.key)).toEqual(['2026-11', '2026-10'])
      expect(mobile.months[0]).toMatchObject({
        income: 18500,
        operating: 420.5,
        oneOff: 0,
        debits: [{ date: '2026-12-05', amount: 520 }],
      })
      expect(mobile.months[1].debits).toEqual([])
      expect(mobile.partial).toBe(true)
      expect(mobile.coverage.map((c) => c.date).sort()).toEqual([
        '2026-11-13',
        '2026-11-15',
      ])
      expect(mobile.transactions).toContainEqual(
        expect.objectContaining({
          date: '2026-11-01',
          amount: -18,
          currency: 'USD',
          pending: true,
          installment: '2/3',
        }),
      )
      expect(mobile.wealth).toMatchObject({ asOf: '2026-12-01', total: 23980 })
      expect(json).not.toMatch(
        /7777888899990000|678901|312345678|person@example|SECRET|PRIVATE|annualGrossSalary/,
      )
    } finally {
      backend.close()
    }
  })

  it('builds a validated tuck.snapshot/v1 with zero leaked PII that round-trips for mcp-relay', async () => {
    const dbPath = await createSeededTempDb()
    const backend = createLocalBackend({ dbPath })

    try {
      const snapshot = buildTuckSnapshot(backend, {
        now: new Date('2026-11-15T12:00:00.000Z'),
      })

      // Re-validate after JSON serialization (exact path used by POST /api/snapshot in mcp-relay)
      const serialized = JSON.stringify(snapshot)
      const reparsed = parseTuckSnapshot(JSON.parse(serialized))

      expect(reparsed.schema).toBe(TUCK_SNAPSHOT_SCHEMA)
      expect(reparsed.generatedAt).toBe('2026-11-15T12:00:00.000Z')
      expect(Object.keys(reparsed.monthlyCashflows)).toEqual([
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
      ])
      expect(reparsed.accounts).toHaveLength(1)
      expect(reparsed.accounts[0]?.accountAlias).toBe('account #1')
      expect(reparsed.accounts[0]?.balance).toBe(24500)
      expect(reparsed.earmarks).toHaveLength(1)
      expect(reparsed.investmentsAndEquity.equityGrants).toHaveLength(1)
      expect(reparsed.investmentsAndEquity.equityGrants[0]?.grantAlias).toBe(
        'grant #1',
      )
      expect(reparsed.transactions).toHaveLength(2)
      expect(reparsed.transactions[0]?.accountAlias).toBe('account #1')
      expect(reparsed.netWealth.asOfDate).toBe('2026-11-15')
      expect(reparsed.scenarios.asOfDate).toBe('2026-11-15')

      // Strict privacy boundary: zero raw account/grant numbers, memos, notes, emails, or IDs
      const forbiddenTokens = [
        '12-345-678901',
        '678901',
        '8901',
        '312345678',
        'person@example.com',
        'SECRET-MEMO-99887766',
        'PRIVATE-EARMARK-NOTE-XYZ',
        'GRANT-SECRET-776655',
        'PRIVATE-TRUSTEE-NAME',
        'PRIVATE-GRANT-NOTE',
      ]
      for (const forbidden of forbiddenTokens) {
        expect(serialized).not.toContain(forbidden)
      }
    } finally {
      backend.close()
    }
  })
})
