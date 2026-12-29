import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CLAUDE_ALLOWED_TOOLS,
  CLAUDE_DISALLOWED_TOOLS,
  buildClaudeArgs,
  buildClaudeMcpConfig,
  buildClaudeSubprocessEnv,
  createClaudeStreamParser,
  findClaudeBinary,
  parseClaudeAuthStatusOutput,
  writeTempMcpConfig,
} from './claudeDriver.ts'

describe('claudeDriver', () => {
  describe('stream-json parsing', () => {
    it('maps init, streaming deltas, MCP tool calls, tool results, and completion', () => {
      const parser = createClaudeStreamParser('run-1')

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'system',
            subtype: 'init',
            session_id: 'sess-abc',
          }),
        ),
      ).toEqual([
        {
          type: 'session_started',
          runId: 'run-1',
          sessionId: 'sess-abc',
        },
      ])

      // Start message & streaming thinking + tool_use + text
      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: { type: 'message_start', message: { id: 'msg-1' } },
          }),
        ),
      ).toEqual([])

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: {
              type: 'content_block_start',
              index: 0,
              content_block: {
                type: 'tool_use',
                id: 'toolu_1',
                name: 'mcp__famfin__get_monthly_cashflow',
                input: { month: '2026-11' },
              },
            },
          }),
        ),
      ).toMatchObject([
        {
          type: 'tool_call',
          runId: 'run-1',
          itemId: 'toolu_1',
          server: 'famfin',
          toolName: 'get_monthly_cashflow',
          status: 'running',
        },
      ])

      // Tool result arrives in user message
      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'user',
            message: {
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: 'toolu_1',
                  content: [{ type: 'text', text: '{"netOperating":-4200}' }],
                  is_error: false,
                },
              ],
            },
          }),
        ),
      ).toMatchObject([
        {
          type: 'tool_call',
          runId: 'run-1',
          itemId: 'toolu_1',
          server: 'famfin',
          toolName: 'get_monthly_cashflow',
          status: 'completed',
          outputSummary: '{"netOperating":-4200}',
        },
      ])

      // Text deltas
      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: {
              type: 'content_block_start',
              index: 1,
              content_block: { type: 'text', text: '' },
            },
          }),
        ),
      ).toEqual([])

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: {
              type: 'content_block_delta',
              index: 1,
              delta: { type: 'text_delta', text: 'שלום ' },
            },
          }),
        ),
      ).toEqual([
        {
          type: 'message_delta',
          runId: 'run-1',
          itemId: 'msg-1-text-1',
          delta: 'שלום ',
        },
      ])

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: {
              type: 'content_block_delta',
              index: 1,
              delta: { type: 'text_delta', text: 'משפחה' },
            },
          }),
        ),
      ).toEqual([
        {
          type: 'message_delta',
          runId: 'run-1',
          itemId: 'msg-1-text-1',
          delta: 'משפחה',
        },
      ])

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'stream_event',
            event: { type: 'content_block_stop', index: 1 },
          }),
        ),
      ).toEqual([
        {
          type: 'message',
          runId: 'run-1',
          itemId: 'msg-1-text-1',
          text: 'שלום משפחה',
          done: true,
        },
      ])

      // Final result
      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'result',
            subtype: 'success',
            is_error: false,
            session_id: 'sess-abc',
            result: 'שלום משפחה',
            usage: { input_tokens: 120, output_tokens: 45 },
          }),
        ),
      ).toEqual([
        {
          type: 'turn_completed',
          runId: 'run-1',
          sessionId: 'sess-abc',
          usage: { inputTokens: 120, outputTokens: 45 },
        },
      ])
      expect(parser.hasCompleted()).toBe(true)
      expect(parser.getSessionId()).toBe('sess-abc')
    })

    it('emits turn_failed on error result and marks failed tool results', () => {
      const parser = createClaudeStreamParser('run-err')

      parser.feedLine(
        JSON.stringify({
          type: 'assistant',
          message: {
            id: 'msg-2',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_err',
                name: 'mcp__famfin__list_accounts',
                input: {},
              },
            ],
          },
        }),
      )

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'user',
            message: {
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: 'toolu_err',
                  content: 'Database locked',
                  is_error: true,
                },
              ],
            },
          }),
        ),
      ).toMatchObject([
        {
          type: 'tool_call',
          itemId: 'toolu_err',
          toolName: 'list_accounts',
          status: 'error',
          error: 'Database locked',
        },
      ])

      expect(
        parser.feedLine(
          JSON.stringify({
            type: 'result',
            subtype: 'error_during_execution',
            is_error: true,
            errors: ['Rate limit exceeded'],
          }),
        ),
      ).toEqual([
        {
          type: 'turn_failed',
          runId: 'run-err',
          error: 'Rate limit exceeded',
        },
      ])
    })

    it('extracts structured proposal payloads from large tool_result blocks', () => {
      const parser = createClaudeStreamParser('run-prop')
      parser.feedLine(
        JSON.stringify({
          type: 'assistant',
          message: {
            id: 'msg-prop',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_prop',
                name: 'mcp__famfin__propose_transaction_updates',
                input: { reason: 'יפן', updates: [] },
              },
            ],
          },
        }),
      )

      const items = Array.from({ length: 6 }, (_, i) => ({
        transactionId: `tx-${i + 1}`,
        date: '2026-11-10',
        description: `KYOTO SHOP ${i + 1}`,
        provider: 'hapoalim',
        accountAlias: 'account #1',
        chargedAmount: -150,
        chargedCurrency: 'ILS',
        amountIls: -150,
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
      const rawText = JSON.stringify(
        {
          kind: 'famfin.proposal/v1',
          action: 'batch_update_transactions',
          proposalId: 'prop-claude-large',
          reason: 'סימון הוצאות קיוטו כחד-פעמיות',
          summary: 'סימון הוצאות קיוטו כחד-פעמיות (6 תנועות)',
          totalAmountIls: -900,
          currencyTotals: { ILS: -900 },
          itemCount: 6,
          items,
        },
        null,
        2,
      )
      expect(rawText.length).toBeGreaterThan(1200)

      const events = parser.feedLine(
        JSON.stringify({
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'toolu_prop',
                content: [{ type: 'text', text: rawText }],
              },
            ],
          },
        }),
      )

      expect(events).toHaveLength(1)
      expect(events[0].type).toBe('tool_call')
      if (
        events[0].type === 'tool_call' &&
        events[0].proposal?.action === 'batch_update_transactions'
      ) {
        expect(events[0].proposal.proposalId).toBe('prop-claude-large')
        expect(events[0].proposal.items).toHaveLength(6)
      } else {
        throw new Error('Expected batch_update_transactions proposal')
      }
    })
  })

  describe('MCP config generation and cleanup', () => {
    it('generates read-only famfin MCP config and removes temp file on cleanup', () => {
      const config = buildClaudeMcpConfig({
        dbPath: '/tmp/test-famfin.db',
        mcpEntrypoint: '/app/famfin-mcp.mjs',
        useElectronAsNode: true,
      })

      expect(config).toEqual({
        mcpServers: {
          famfin: {
            command: process.execPath,
            args: ['/app/famfin-mcp.mjs', '--db', '/tmp/test-famfin.db'],
            env: { ELECTRON_RUN_AS_NODE: '1' },
          },
        },
      })

      // Default location is os.tmpdir(), NOT inside famfin-agent-sandbox cwd
      const defaultTemp = writeTempMcpConfig(config)
      try {
        expect(path.dirname(defaultTemp.filePath)).toBe(os.tmpdir())
        expect(defaultTemp.filePath).not.toContain('famfin-agent-sandbox')
        expect(fs.existsSync(defaultTemp.filePath)).toBe(true)
      } finally {
        defaultTemp.cleanup()
        expect(fs.existsSync(defaultTemp.filePath)).toBe(false)
      }

      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-test-'))
      try {
        const temp = writeTempMcpConfig(config, tempDir)
        expect(fs.existsSync(temp.filePath)).toBe(true)
        const parsed = JSON.parse(fs.readFileSync(temp.filePath, 'utf8'))
        expect(parsed).toEqual(config)

        temp.cleanup()
        expect(fs.existsSync(temp.filePath)).toBe(false)
        // Idempotent cleanup
        expect(() => temp.cleanup()).not.toThrow()
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true })
      }
    })
  })

  describe('CLI arguments, tool restrictions, and env allowlist', () => {
    it('passes strict read-only tool restrictions and optional resume/model args', () => {
      const args = buildClaudeArgs({
        prompt: 'כמה הוצאנו החודש?',
        mcpConfigPath: '/tmp/famfin-mcp.json',
        sessionId: 'sess-123',
        model: 'sonnet',
      })

      expect(args).toContain('-p')
      expect(args).toContain('כמה הוצאנו החודש?')
      expect(args).toContain('--output-format')
      expect(args).toContain('stream-json')
      expect(args).toContain('--verbose')
      expect(args).toContain('--mcp-config')
      expect(args).toContain('/tmp/famfin-mcp.json')
      expect(args).toContain('--strict-mcp-config')

      const allowedIdx = args.indexOf('--allowedTools')
      expect(args[allowedIdx + 1]).toBe(CLAUDE_ALLOWED_TOOLS)
      expect(args[allowedIdx + 1]).toBe('mcp__famfin__*')

      const disallowedIdx = args.indexOf('--disallowedTools')
      expect(args[disallowedIdx + 1]).toBe(CLAUDE_DISALLOWED_TOOLS)
      for (const forbidden of [
        'Bash',
        'Edit',
        'Write',
        'MultiEdit',
        'NotebookEdit',
        'WebFetch',
        'WebSearch',
        'Read',
        'Glob',
        'Grep',
        'Agent',
      ]) {
        expect(args[disallowedIdx + 1]?.split(',')).toContain(forbidden)
      }

      const resumeIdx = args.indexOf('--resume')
      expect(args[resumeIdx + 1]).toBe('sess-123')

      const modelIdx = args.indexOf('--model')
      expect(args[modelIdx + 1]).toBe('sonnet')
    })

    it('strictly allowlists subprocess env vars and never leaks secrets', () => {
      const env = buildClaudeSubprocessEnv('/Users/demo/.local/bin/claude', {
        HOME: '/Users/demo',
        PATH: '/usr/bin:/bin',
        ANTHROPIC_API_KEY: 'sk-ant-secret',
        OPENAI_API_KEY: 'sk-openai-secret',
        BANK_PASSWORD: 'secret',
      })

      expect(env.HOME).toBe('/Users/demo')
      expect(env.PATH).toContain('/Users/demo/.local/bin')
      expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
      expect(env).not.toHaveProperty('OPENAI_API_KEY')
      expect(env).not.toHaveProperty('BANK_PASSWORD')
    })

    it('detects claude binary in standard locations and parses auth status', () => {
      const found = findClaudeBinary({
        env: { PATH: '/usr/bin' },
        homeDir: '/Users/demo',
        existsSync: (p) => p === '/Users/demo/.local/bin/claude',
        readdirSync: () => [],
      })
      expect(found).toBe('/Users/demo/.local/bin/claude')

      expect(
        parseClaudeAuthStatusOutput(
          JSON.stringify({
            loggedIn: true,
            email: 'demo@example.com',
            subscriptionType: 'max',
          }),
        ),
      ).toEqual({
        authenticated: true,
        accountSummary: 'demo@example.com (max)',
      })

      expect(
        parseClaudeAuthStatusOutput(JSON.stringify({ loggedIn: false })),
      ).toEqual({
        authenticated: false,
        accountSummary: undefined,
      })
    })
  })
})
