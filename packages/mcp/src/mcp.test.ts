import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createLocalBackend,
  createReadOnlyBackend,
  createScenarioScopedBackend,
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
              originalCurrency: 'ILS',
              chargedAmount: -420.5,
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
        'list_earmarks',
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
    } finally {
      await client.close()
      await server.close()
      readOnly.close()
    }
  })

  it('exposes scoped scenario write tools only when scenarioWriter is provided', async () => {
    const dbPath = await createSeededTempDb()
    const scoped = createScenarioScopedBackend({ dbPath })
    const adapter = createBackendReadAdapter(scoped.runQuery)
    const server = createFamFinMcpServer(adapter, {
      scenarioWriter: {
        upsertScenario: scoped.upsertScenario,
        deleteScenario: scoped.deleteScenario,
      },
    })

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test-client-rw', version: '1.0.0' })

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ])

    try {
      const { tools } = await client.listTools()
      const names = tools.map((t) => t.name)
      expect(names).toContain('upsert_scenario')
      expect(names).toContain('delete_scenario')

      const upsertedRes = await client.callTool({
        name: 'upsert_scenario',
        arguments: {
          name: 'דירה לדוגמה',
          kind: 'rental',
          params: { version: 1, monthlyRentDeltaIls: 1300, oneOffMoveCostIls: 6000 },
        },
      })
      const upserted = JSON.parse(
        (upsertedRes.content as Array<{ text: string }>)[0].text,
      )
      expect(upserted.name).toBe('דירה לדוגמה')
      expect(upserted.createdBy).toBe('assistant')

      const cmpRes = await client.callTool({
        name: 'compare_scenarios',
        arguments: { asOfDate: '2026-11-15' },
      })
      const cmp = JSON.parse(
        (cmpRes.content as Array<{ text: string }>)[0].text,
      )
      expect(cmp.scenarios).toHaveLength(1)
      expect(cmp.scenarios[0].name).toBe('דירה לדוגמה')

      const delRes = await client.callTool({
        name: 'delete_scenario',
        arguments: { id: upserted.id },
      })
      const del = JSON.parse(
        (delRes.content as Array<{ text: string }>)[0].text,
      )
      expect(del.deleted).toBe(true)
    } finally {
      await client.close()
      await server.close()
      scoped.close()
    }
  })
})
