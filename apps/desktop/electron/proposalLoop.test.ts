import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLocalBackend, createReadOnlyBackend } from '@tuck/backend'
import {
  createBackendProposalAdapter,
  createBackendReadAdapter,
  createTuckMcpServer,
} from '@tuck/mcp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, describe, expect, it } from 'vitest'
import { createClaudeStreamParser } from './claudeDriver.ts'
import { mapAppServerNotification } from './codexDriver.ts'

describe('3-layer assistant proposal loop (MCP -> Driver Parser -> SQLite apply/undo)', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('pipes real MCP propose_transaction_updates & propose_category_rule through Claude/Codex parsers into apply and undo', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-proposal-loop-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'tuck.db')

    const backend = createLocalBackend({ dbPath })
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'proposal-loop-batch-001',
      source: {
        collector: 'test',
        collectorVersion: '1.0.0',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-11-20T10:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-678901',
          currency: 'ILS',
          balance: 30_000,
          txns: [
            {
              type: 'normal',
              identifier: 'loop-tx-1',
              date: '2026-11-10',
              processedDate: '2026-11-10',
              originalAmount: -1_850,
              originalCurrency: 'ILS',
              chargedAmount: -1_850,
              description: 'KYOTO HOTEL BOOKING',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'loop-tx-2',
              date: '2026-11-12',
              processedDate: '2026-11-12',
              originalAmount: -95,
              originalCurrency: 'ILS',
              chargedAmount: -95,
              description: 'WOLT TEL AVIV',
              status: 'completed',
            },
          ],
        },
      ],
    })

    const readOnly = createReadOnlyBackend({ dbPath })
    const mcpServer = createTuckMcpServer(
      createBackendReadAdapter(readOnly.runQuery),
      createBackendProposalAdapter(readOnly.runQuery),
    )
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()
    const mcpClient = new Client({
      name: 'tuck-proposal-loop-test',
      version: '1.0.0',
    })
    await Promise.all([
      mcpServer.connect(serverTransport),
      mcpClient.connect(clientTransport),
    ])

    try {
      const txnsInitial = await caller.ledger.listTransactions({})
      const hotelTx = txnsInitial.find((t) =>
        t.description.includes('KYOTO HOTEL'),
      )!
      const woltTx = txnsInitial.find((t) => t.description.includes('WOLT'))!

      // --- Path A: MCP propose_transaction_updates -> Claude stream parser -> proposals.apply -> proposals.undo ---
      const txPropMcpRes = await mcpClient.callTool({
        name: 'propose_transaction_updates',
        arguments: {
          reason: 'סימון מלון קיוטו כחד-פעמי',
          updates: [
            {
              transactionId: hotelTx.id,
              oneOff: true,
              category: 'חופשה',
            },
          ],
        },
      })
      expect(txPropMcpRes.isError).toBeFalsy()
      const txPropRawText = (
        txPropMcpRes.content as Array<{ text: string }>
      )[0]!.text

      const claudeParser = createClaudeStreamParser('run-loop-1')
      claudeParser.feedLine(
        JSON.stringify({
          type: 'assistant',
          message: {
            id: 'msg-loop-1',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_loop_tx',
                name: 'mcp__tuck__propose_transaction_updates',
                input: { reason: 'סימון מלון קיוטו כחד-פעמי' },
              },
            ],
          },
        }),
      )
      const claudeEvents = claudeParser.feedLine(
        JSON.stringify({
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'toolu_loop_tx',
                content: [{ type: 'text', text: txPropRawText }],
              },
            ],
          },
        }),
      )

      const claudeToolEvent = claudeEvents[0]
      expect(claudeToolEvent?.type).toBe('tool_call')
      if (
        claudeToolEvent?.type !== 'tool_call' ||
        claudeToolEvent.proposal?.action !== 'batch_update_transactions'
      ) {
        throw new Error('Expected batch_update_transactions proposal from Claude parser')
      }

      const appliedTx = await caller.proposals.execute({
        proposal: claudeToolEvent.proposal,
      })
      expect(appliedTx.resolution.status).toBe('applied')

      const hotelAfterApply = (await caller.ledger.listTransactions({})).find(
        (t) => t.id === hotelTx.id,
      )!
      expect(hotelAfterApply.household?.oneOff).toBe(true)
      expect(hotelAfterApply.household?.category).toBe('חופשה')

      const undoneTx = await caller.proposals.undo({
        proposalId: claudeToolEvent.proposal.proposalId,
        resolution: appliedTx.resolution,
      })
      expect(undoneTx.resolution.status).toBe('reverted')

      const hotelAfterUndo = (await caller.ledger.listTransactions({})).find(
        (t) => t.id === hotelTx.id,
      )!
      expect(hotelAfterUndo.household?.oneOff).toBeFalsy()
      expect(hotelAfterUndo.household?.category).toBeUndefined()

      // --- Path B: MCP propose_category_rule -> Codex notification mapper -> proposals.execute -> proposals.undo ---
      const rulePropMcpRes = await mcpClient.callTool({
        name: 'propose_category_rule',
        arguments: {
          reason: 'סיווג Wolt כמסעדות',
          mode: 'upsert',
          transactionId: woltTx.id,
          category: 'מסעדות',
        },
      })
      expect(rulePropMcpRes.isError).toBeFalsy()
      const rulePropRawText = (
        rulePropMcpRes.content as Array<{ text: string }>
      )[0]!.text

      const codexEvent = mapAppServerNotification(
        'item/completed',
        {
          threadId: 'thread-loop-1',
          turnId: 'turn-loop-1',
          item: {
            id: 'call-loop-rule',
            type: 'mcpToolCall',
            server: 'tuck',
            tool: 'propose_category_rule',
            status: 'completed',
            result: { content: [{ type: 'text', text: rulePropRawText }] },
          },
        },
        'run-loop-2',
      )

      expect(codexEvent?.type).toBe('tool_call')
      if (
        codexEvent?.type !== 'tool_call' ||
        codexEvent.proposal?.action !== 'upsert_category_rule'
      ) {
        throw new Error('Expected upsert_category_rule proposal from Codex mapper')
      }

      const appliedRule = await caller.proposals.execute({
        proposal: codexEvent.proposal,
      })
      expect(appliedRule.resolution.status).toBe('applied')
      expect(await caller.ledger.listCategoryRules()).toHaveLength(1)
      expect(
        (await caller.ledger.listTransactions({})).find(
          (t) => t.id === woltTx.id,
        )?.autoCategory,
      ).toBe('מסעדות')

      const undoneRule = await caller.proposals.undo({
        proposalId: codexEvent.proposal.proposalId,
        resolution: appliedRule.resolution,
      })
      expect(undoneRule.resolution.status).toBe('reverted')
      expect(await caller.ledger.listCategoryRules()).toHaveLength(0)
    } finally {
      await mcpClient.close()
      await mcpServer.close()
      readOnly.close()
      backend.close()
    }
  })
})
