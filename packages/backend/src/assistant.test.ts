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
        provider: 'claude',
        prompt: 'איך נראה התזרים שלי החודש?',
        model: 'sonnet',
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
        providerSessionId: 'claude-session-abc',
      })

      const threads = await caller.assistant.listThreads()
      expect(threads).toHaveLength(1)
      expect(threads[0].provider).toBe('claude')
      expect(threads[0].providerSessionId).toBe('claude-session-abc')
      expect(threads[0].messageCount).toBe(2)

      await caller.assistant.renameThread({
        threadId,
        title: 'בדיקת תזרים דצמבר',
      })

      const detail = await caller.assistant.getThread({ threadId })
      expect(detail?.provider).toBe('claude')
      expect(detail?.title).toBe('בדיקת תזרים דצמבר')
      expect(detail?.messages).toHaveLength(2)
      expect(detail?.messages[1].parts).toHaveLength(2)
      expect(detail?.messages[1].durationMs).toBe(3200)

      const delRes = await caller.assistant.deleteThread({ threadId })
      expect(delRes).toEqual({
        deleted: true,
        providerSessionId: 'claude-session-abc',
      })
      expect(await caller.assistant.listThreads()).toEqual([])
      expect(await caller.assistant.getThread({ threadId })).toBeNull()
    } finally {
      backend.close()
    }
  })

  it('atomically batch-updates transactions with undo and persists proposal resolution in thread parts', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    const caller = backend.createCaller()

    try {
      await caller.sync.ingestBankBatch({
        batchId: 'batch-proposal-test-1',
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
            balance: 10000,
            txns: [
              {
                type: 'normal',
                date: '2026-11-05T00:00:00.000Z',
                processedDate: '2026-11-05T00:00:00.000Z',
                originalAmount: -350,
                originalCurrency: 'ILS',
                chargedAmount: -350,
                description: 'TOKYO HOTEL',
                status: 'completed',
              },
              {
                type: 'normal',
                date: '2026-11-06T00:00:00.000Z',
                processedDate: '2026-11-06T00:00:00.000Z',
                originalAmount: -120,
                originalCurrency: 'ILS',
                chargedAmount: -120,
                description: 'SHINKANSEN',
                status: 'completed',
              },
            ],
          },
        ],
      })

      const txns = await caller.ledger.listTransactions({})
      expect(txns).toHaveLength(2)
      const [tx1, tx2] = txns

      // Atomic rollback on invalid ID
      await expect(
        caller.ledger.batchUpdateTransactions({
          updates: [
            { transactionId: tx1.id, oneOff: true },
            { transactionId: 'missing-id', oneOff: true },
          ],
        }),
      ).rejects.toThrow('Transactions not found')

      const afterFailed = await caller.ledger.listTransactions({})
      expect(afterFailed.every((t) => !t.household?.oneOff)).toBe(true)

      // Apply batch update atomically
      const applyRes = await caller.ledger.batchUpdateTransactions({
        updates: [
          { transactionId: tx1.id, oneOff: true, category: 'חופשה', notes: 'יפן' },
          { transactionId: tx2.id, oneOff: true, excluded: true },
        ],
      })
      expect(applyRes.updatedCount).toBe(2)
      expect(applyRes.previousStates).toHaveLength(2)

      const afterApply = await caller.ledger.listTransactions({})
      const updated1 = afterApply.find((t) => t.id === tx1.id)!
      const updated2 = afterApply.find((t) => t.id === tx2.id)!
      expect(updated1.household?.oneOff).toBe(true)
      expect(updated1.household?.category).toBe('חופשה')
      expect(updated1.household?.notes).toBe('יפן')
      expect(updated2.household?.oneOff).toBe(true)
      expect(updated2.household?.excluded).toBe(true)

      // Persist proposal and resolution in assistant thread
      const { threadId } = await caller.assistant.appendTurn({
        userMessageId: 'user-p1',
        assistantMessageId: 'run-p1',
        prompt: 'סמן הוצאות יפן כחד-פעמיות',
      })

      await caller.assistant.finalizeMessage({
        threadId,
        messageId: 'run-p1',
        status: 'done',
        text: 'הכנתי הצעה לאישור.',
        parts: [
          {
            kind: 'tool',
            itemId: 'tool-p1',
            toolName: 'propose_transaction_updates',
            status: 'completed',
            proposal: {
              kind: 'famfin.proposal/v1',
              action: 'batch_update_transactions',
              proposalId: 'prop-japan-1',
              reason: 'סימון הוצאות יפן כחד-פעמיות',
              summary: 'סימון הוצאות יפן כחד-פעמיות (2 תנועות)',
              totalAmountIls: -470,
              currencyTotals: { ILS: -470 },
              itemCount: 2,
              items: [
                {
                  transactionId: tx1.id,
                  date: tx1.date,
                  description: tx1.description,
                  provider: tx1.provider,
                  accountAlias: 'account #1',
                  chargedAmount: tx1.chargedAmount,
                  chargedCurrency: 'ILS',
                  amountIls: tx1.chargedAmount,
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
                    category: 'חופשה',
                    categorySource: 'household',
                    oneOff: true,
                    excluded: false,
                    earmarkId: null,
                    earmarkName: null,
                    notes: 'יפן',
                  },
                  patch: { oneOff: true, category: 'חופשה', notes: 'יפן' },
                },
              ],
            },
          },
        ],
      })

      const resUpdate = await caller.assistant.updateProposalResolution({
        threadId,
        messageId: 'run-p1',
        proposalId: 'prop-japan-1',
        resolution: {
          status: 'applied',
          updatedAt: Date.now(),
          appliedTransactionIds: [tx1.id, tx2.id],
          previousStates: applyRes.previousStates,
        },
      })
      expect(resUpdate).toEqual({ updated: true })

      const reloaded = await caller.assistant.getThread({ threadId })
      const toolPart = reloaded?.messages[1].parts[0]
      expect(toolPart?.kind).toBe('tool')
      if (toolPart?.kind === 'tool') {
        expect(toolPart.proposal?.proposalId).toBe('prop-japan-1')
        expect(toolPart.proposalResolution?.status).toBe('applied')
        expect(toolPart.proposalResolution?.previousStates).toHaveLength(2)
      }

      // Undo via previousStates restores exact prior overlays
      await caller.ledger.batchUpdateTransactions({
        updates: applyRes.previousStates.map((prev) => ({
          transactionId: prev.transactionId,
          category: prev.householdCategory,
          notes: prev.householdNotes,
          excluded: prev.householdExcluded,
          oneOff: prev.householdOneOff,
          earmarkId: prev.householdEarmarkId,
        })),
      })

      const afterUndo = await caller.ledger.listTransactions({})
      expect(afterUndo.every((t) => t.household === undefined)).toBe(true)
    } finally {
      backend.close()
    }
  })
})
