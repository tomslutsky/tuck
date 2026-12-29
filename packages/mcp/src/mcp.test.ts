import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createBackendDb,
  createLocalBackend,
  createReadOnlyBackend,
} from '@famfin/backend'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createBackendReadAdapter, redactSensitiveText } from './adapter.ts'
import { createFamFinMcpServer } from './server.ts'

describe('@famfin/mcp read-only server & privacy boundary', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  async function createSeededTempDb() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-mcp-test-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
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

  it('exposes all 7 read-only tools and leaks zero account numbers, grant IDs, memos, notes, or PII', async () => {
    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const server = createFamFinMcpServer(adapter)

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
        'propose_cashflow_targets',
        'propose_category_rule',
        'propose_data_sync',
        'propose_earmark_change',
        'propose_equity_grant_update',
        'propose_settings_update',
        'propose_transaction_updates',
        'search_transactions',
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

  it('validates and builds read-only transaction update proposals without mutating SQLite or leaking PII', async () => {
    const dbPath = await createSeededTempDb()
    const readOnly = createReadOnlyBackend({ dbPath })
    const adapter = createBackendReadAdapter(readOnly.runQuery)
    const server = createFamFinMcpServer(adapter)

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

      expect(proposal.kind).toBe('famfin.proposal/v1')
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
    const server = createFamFinMcpServer(adapter)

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
    const adapter = createBackendReadAdapter(readOnly.runQuery)

    try {
      const prop = adapter.proposeCategoryRule({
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
})
