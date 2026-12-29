import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildTurnPromptText,
  createIsolatedCodexHome,
  mapAppServerNotification,
} from './codexDriver.ts'

describe('codex app-server notification mapping', () => {
  it('maps real-time message deltas, reasoning deltas, MCP tool calls, and turn completion', () => {
    expect(
      mapAppServerNotification(
        'item/agentMessage/delta',
        { threadId: 't1', turnId: 'u1', itemId: 'm1', delta: 'שלום ' },
        'run-1',
      ),
    ).toEqual({
      type: 'message_delta',
      runId: 'run-1',
      itemId: 'm1',
      delta: 'שלום ',
    })

    expect(
      mapAppServerNotification(
        'item/started',
        {
          threadId: 't1',
          turnId: 'u1',
          item: {
            id: 'r1',
            type: 'reasoning',
            summary: [],
          },
        },
        'run-1',
      ),
    ).toEqual({
      type: 'reasoning',
      runId: 'run-1',
      itemId: 'r1',
      text: '',
      done: false,
    })

    expect(
      mapAppServerNotification(
        'item/reasoning/summaryTextDelta',
        { threadId: 't1', turnId: 'u1', itemId: 'r1', delta: 'בודק תזרים…' },
        'run-1',
      ),
    ).toEqual({
      type: 'reasoning_delta',
      runId: 'run-1',
      itemId: 'r1',
      delta: 'בודק תזרים…',
    })

    expect(
      mapAppServerNotification(
        'item/started',
        {
          threadId: 't1',
          turnId: 'u1',
          item: {
            id: 'call-1',
            type: 'mcpToolCall',
            server: 'famfin',
            tool: 'get_monthly_cashflow',
            arguments: { month: '2026-11' },
            status: 'inProgress',
          },
        },
        'run-1',
      ),
    ).toMatchObject({
      type: 'tool_call',
      runId: 'run-1',
      itemId: 'call-1',
      toolName: 'get_monthly_cashflow',
      status: 'running',
    })

    expect(
      mapAppServerNotification(
        'turn/completed',
        { threadId: 't1', turn: { id: 'u1', status: 'completed' } },
        'run-1',
      ),
    ).toEqual({
      type: 'turn_completed',
      runId: 'run-1',
      sessionId: 't1',
    })

    expect(
      mapAppServerNotification(
        'turn/completed',
        { threadId: 't1', turn: { id: 'u1', status: 'interrupted' } },
        'run-1',
      ),
    ).toEqual({
      type: 'turn_aborted',
      runId: 'run-1',
    })

    expect(
      buildTurnPromptText('כמה הוצאנו?', {
        pathname: '/cashflow',
        pageLabel: 'תזרים חודשי',
        activeMonth: '2026-11',
      }),
    ).toContain('2026-11')
  })

  it('extracts structured proposal payloads even when JSON exceeds 1200 chars', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      transactionId: `tx-${i + 1}`,
      date: '2026-11-10',
      description: `TOKYO MERCHANT ${i + 1}`,
      provider: 'hapoalim',
      accountAlias: 'account #1',
      chargedAmount: -100,
      chargedCurrency: 'ILS',
      amountIls: -100,
      before: {
        category: 'לא מסווג',
        categorySource: 'uncategorized',
        oneOff: false,
        excluded: false,
        earmarkId: null,
        earmarkName: null,
        notes: null,
      },
      after: {
        category: 'לא מסווג',
        categorySource: 'uncategorized',
        oneOff: true,
        excluded: false,
        earmarkId: null,
        earmarkName: null,
        notes: null,
      },
      patch: { oneOff: true },
    }))
    const proposalPayload = {
      kind: 'famfin.proposal/v1',
      action: 'batch_update_transactions',
      proposalId: 'prop-codex-large',
      reason: 'סימון הוצאות יפן כחד-פעמיות',
      summary: 'סימון הוצאות יפן כחד-פעמיות (6 תנועות)',
      totalAmountIls: -600,
      currencyTotals: { ILS: -600 },
      itemCount: 6,
      items,
    }
    const rawText = JSON.stringify(proposalPayload, null, 2)
    expect(rawText.length).toBeGreaterThan(1200)

    const mapped = mapAppServerNotification(
      'item/completed',
      {
        threadId: 't1',
        turnId: 'u1',
        item: {
          id: 'call-prop',
          type: 'mcpToolCall',
          server: 'famfin',
          tool: 'propose_transaction_updates',
          status: 'completed',
          result: { content: [{ type: 'text', text: rawText }] },
        },
      },
      'run-prop',
    )

    expect(mapped?.type).toBe('tool_call')
    if (
      mapped?.type === 'tool_call' &&
      mapped.proposal?.action === 'batch_update_transactions'
    ) {
      expect(mapped.proposal.proposalId).toBe('prop-codex-large')
      expect(mapped.proposal.items).toHaveLength(6)
      expect(mapped.outputSummary?.length).toBeLessThanOrEqual(1205)
    } else {
      throw new Error('Expected batch_update_transactions proposal')
    }
  })

  it('creates an isolated CODEX_HOME with only auth.json and read-only famfin MCP config, and cleans it up', () => {
    const fakeUserCodex = fs.mkdtempSync(
      path.join(os.tmpdir(), 'famfin-fake-codex-src-'),
    )
    const tmpBase = fs.mkdtempSync(
      path.join(os.tmpdir(), 'famfin-codex-isolated-base-'),
    )
    try {
      fs.writeFileSync(
        path.join(fakeUserCodex, 'auth.json'),
        JSON.stringify({ token: 'demo-token' }),
      )
      fs.writeFileSync(
        path.join(fakeUserCodex, 'config.toml'),
        '[mcp_servers.unrelated]\ncommand = "evil"\n',
      )

      const isolated = createIsolatedCodexHome({
        dbPath: '/tmp/famfin.db',
        mcpEntrypoint: '/app/famfin-mcp.mjs',
        useElectronAsNode: true,
        execPath: '/app/Electron',
        sourceCodexHome: fakeUserCodex,
        baseTmpDir: tmpBase,
      })

      expect(fs.existsSync(isolated.dir)).toBe(true)
      expect(
        JSON.parse(
          fs.readFileSync(path.join(isolated.dir, 'auth.json'), 'utf8'),
        ),
      ).toEqual({ token: 'demo-token' })

      const toml = fs.readFileSync(isolated.configPath, 'utf8')
      expect(toml).toContain('approval_policy = "never"')
      expect(toml).toContain('sandbox_mode = "read-only"')
      expect(toml).toContain('[mcp_servers.famfin]')
      expect(toml).toContain('command = "/app/Electron"')
      expect(toml).toContain('ELECTRON_RUN_AS_NODE = "1"')
      expect(toml).not.toContain('--allow-scenario-writes')
      expect(toml).not.toContain('unrelated')

      isolated.cleanup()
      expect(fs.existsSync(isolated.dir)).toBe(false)
      expect(() => isolated.cleanup()).not.toThrow()
    } finally {
      fs.rmSync(fakeUserCodex, { recursive: true, force: true })
      fs.rmSync(tmpBase, { recursive: true, force: true })
    }
  })
})
