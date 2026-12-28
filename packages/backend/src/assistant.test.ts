import { describe, expect, it } from 'vitest'
import { createLocalBackend } from './index.ts'

describe('assistant SQLite thread persistence', () => {
  it('creates, appends, finalizes, renames, and cascade-deletes threads in SQLite', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    const caller = backend.createCaller()

    try {
      expect(await caller.assistant.listThreads()).toEqual([])

      const { threadId } = await caller.assistant.appendTurn({
        userMessageId: 'user-1',
        assistantMessageId: 'run-1',
        prompt: 'איך נראה התזרים שלי החודש?',
        model: 'gpt-6.3-astra',
        effort: 'medium',
      })

      await caller.assistant.finalizeMessage({
        threadId,
        messageId: 'run-1',
        status: 'done',
        text: 'התזרים שלך מאוזן.',
        parts: [
          {
            kind: 'tool',
            itemId: 'tool-1',
            toolName: 'get_monthly_cashflow',
            status: 'completed',
            outputSummary: '{"monthKey":"2026-12"}',
          },
          {
            kind: 'message',
            itemId: 'msg-1',
            text: 'התזרים שלך מאוזן.',
            phase: 'final_answer',
            done: true,
          },
        ],
        durationMs: 3200,
        providerSessionId: 'codex-thread-abc',
      })

      const threads = await caller.assistant.listThreads()
      expect(threads).toHaveLength(1)
      expect(threads[0].providerSessionId).toBe('codex-thread-abc')
      expect(threads[0].messageCount).toBe(2)

      await caller.assistant.renameThread({
        threadId,
        title: 'בדיקת תזרים דצמבר',
      })

      const detail = await caller.assistant.getThread({ threadId })
      expect(detail?.title).toBe('בדיקת תזרים דצמבר')
      expect(detail?.messages).toHaveLength(2)
      expect(detail?.messages[1].parts).toHaveLength(2)
      expect(detail?.messages[1].durationMs).toBe(3200)

      const delRes = await caller.assistant.deleteThread({ threadId })
      expect(delRes).toEqual({
        deleted: true,
        providerSessionId: 'codex-thread-abc',
      })
      expect(await caller.assistant.listThreads()).toEqual([])
      expect(await caller.assistant.getThread({ threadId })).toBeNull()
    } finally {
      backend.close()
    }
  })
})
