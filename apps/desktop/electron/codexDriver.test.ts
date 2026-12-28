import { describe, expect, it } from 'vitest'
import {
  buildTurnPromptText,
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
})
