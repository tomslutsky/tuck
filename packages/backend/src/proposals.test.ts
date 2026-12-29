import { describe, expect, it } from 'vitest'
import { FAMFIN_PROPOSAL_KIND } from '@famfin/shared'
import { createLocalBackend } from './index.ts'

describe('atomic proposals.apply & proposals.undo', () => {
  async function createSeededBackend() {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'proposals-test-batch-1',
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
          balance: 20000,
          txns: [
            {
              type: 'normal',
              date: '2026-11-05T00:00:00.000Z',
              processedDate: '2026-11-05T00:00:00.000Z',
              originalAmount: -120,
              originalCurrency: 'ILS',
              chargedAmount: -120,
              description: 'WOLT TEL AVIV',
              status: 'completed',
            },
            {
              type: 'normal',
              date: '2026-11-08T00:00:00.000Z',
              processedDate: '2026-11-08T00:00:00.000Z',
              originalAmount: -85,
              originalCurrency: 'ILS',
              chargedAmount: -85,
              description: 'WOLT TEL AVIV',
              status: 'completed',
            },
          ],
        },
      ],
    })

    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'GRANT-TEST-001',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 100,
      vestedShares: 40,
      unvestedShares: 60,
      soldShares: 0,
      grantPrice: 100,
      grantPriceCurrency: 'USD',
      section102LockupDate: '2027-01-01',
    })

    return { backend, caller }
  }

  it('applies and undoes merchant category rules (create + delete) and reclassifies transactions', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      const applyRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'upsert_category_rule',
          proposalId: 'prop-rule-1',
          reason: 'סיווג Wolt כמסעדות',
          summary: 'יצירת כלל עבור WOLT',
          mode: 'create',
          matchKey: 'wolt tel aviv',
          sampleDescription: 'WOLT TEL AVIV',
          category: 'מסעדות',
          excluded: false,
          previousCategory: null,
          previousExcluded: null,
          affectedCount: 2,
          sampleTransactions: [],
        },
      })
      expect(applyRes.alreadyApplied).toBe(false)
      expect(applyRes.resolution.status).toBe('applied')

      const rulesAfter = await caller.ledger.listCategoryRules()
      expect(rulesAfter).toHaveLength(1)
      expect(rulesAfter[0].category).toBe('מסעדות')

      const txnsAfter = await caller.ledger.listTransactions({})
      expect(txnsAfter.every((t) => t.autoCategory === 'מסעדות')).toBe(true)

      // Delete rule via proposal, then undo delete
      const delRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'delete_category_rule',
          proposalId: 'prop-rule-del-1',
          reason: 'מחיקת כלל Wolt',
          summary: 'מחיקת כלל',
          ruleId: rulesAfter[0].id,
          matchKey: 'wolt tel aviv',
          sampleDescription: 'WOLT TEL AVIV',
          category: 'מסעדות',
          excluded: false,
          affectedCount: 2,
          sampleTransactions: [],
        },
      })
      expect(await caller.ledger.listCategoryRules()).toHaveLength(0)

      await caller.proposals.undo({
        proposalId: 'prop-rule-del-1',
        resolution: delRes.resolution,
      })
      const restoredRules = await caller.ledger.listCategoryRules()
      expect(restoredRules).toHaveLength(1)
      expect(restoredRules[0].id).toBe(rulesAfter[0].id)

      // Undo original create
      await caller.proposals.undo({
        proposalId: 'prop-rule-1',
        resolution: applyRes.resolution,
      })
      expect(await caller.ledger.listCategoryRules()).toHaveLength(0)
    } finally {
      backend.close()
    }
  })

  it('applies and undoes batch category targets with selectedKeys', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      await caller.cashflow.setCategoryTarget({
        category: 'מזון וסופר',
        targetAmount: 3000,
      })

      const applyRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'set_category_targets',
          proposalId: 'prop-targets-1',
          reason: 'עדכון יעדי חודש',
          summary: 'עדכון 2 יעדים',
          items: [
            {
              category: 'מזון וסופר',
              currentTarget: 3000,
              proposedTarget: 3500,
              avg3m: 3400,
              currentMonthSpend: 2100,
            },
            {
              category: 'מסעדות',
              currentTarget: null,
              proposedTarget: 1200,
              avg3m: 1400,
              currentMonthSpend: 800,
            },
          ],
        },
        selectedKeys: ['מזון וסופר'],
      })

      const cfAfter = await caller.cashflow.getMonthlyCashFlow({
        month: '2026-11',
      })
      expect(cfAfter.settings.categoryTargets['מזון וסופר']).toBe(3500)
      expect(cfAfter.settings.categoryTargets['מסעדות']).toBeUndefined()

      await caller.proposals.undo({
        proposalId: 'prop-targets-1',
        resolution: applyRes.resolution,
      })
      const cfReverted = await caller.cashflow.getMonthlyCashFlow({
        month: '2026-11',
      })
      expect(cfReverted.settings.categoryTargets['מזון וסופר']).toBe(3000)
    } finally {
      backend.close()
    }
  })

  it('applies and undoes earmark create, month override, and delete (preserving transaction links)', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      // Create earmark
      const createRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'upsert_earmark',
          proposalId: 'prop-em-create',
          reason: 'מעטפת חופשה',
          summary: 'יצירת מעטפת חופשה',
          mode: 'create',
          before: null,
          after: {
            name: 'חופשה',
            monthlyContribution: 1500,
            targetAmount: 18000,
            targetDate: '2027-08-01',
            initialBalance: 0,
            startMonth: '2026-11',
            status: 'active',
            notes: null,
          },
        },
      })
      const earmarks = await caller.cashflow.listEarmarks()
      expect(earmarks).toHaveLength(1)
      const earmarkId = earmarks[0].id

      // Link a transaction to the earmark
      const [tx] = await caller.ledger.listTransactions({})
      await caller.ledger.updateTransactionHousehold({
        transactionId: tx.id,
        earmarkId,
      })

      // Month override + undo
      const ovRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'set_earmark_override',
          proposalId: 'prop-em-ov',
          reason: 'הקפאת הפקדה בנובמבר',
          summary: 'עצירת הפקדה',
          earmarkId,
          earmarkName: 'חופשה',
          monthKey: '2026-11',
          regularMonthlyContribution: 1500,
          beforeAmount: null,
          afterAmount: 0,
        },
      })
      expect(
        (await caller.cashflow.listEarmarks())[0].monthOverrides['2026-11'],
      ).toBe(0)

      await caller.proposals.undo({
        proposalId: 'prop-em-ov',
        resolution: ovRes.resolution,
      })
      expect(
        (await caller.cashflow.listEarmarks())[0].monthOverrides['2026-11'],
      ).toBeUndefined()

      // Delete earmark + undo restores both earmark AND linked transaction
      const delRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'delete_earmark',
          proposalId: 'prop-em-del',
          reason: 'מחיקת מעטפה',
          summary: 'מחיקת מעטפה',
          earmarkId,
          earmarkName: 'חופשה',
          monthlyContribution: 1500,
          accruedBalance: 1500,
          linkedTransactionCount: 1,
        },
      })
      expect(await caller.cashflow.listEarmarks()).toHaveLength(0)
      expect(
        (await caller.ledger.listTransactions({})).find((t) => t.id === tx.id)
          ?.household?.earmarkId,
      ).toBeUndefined()

      await caller.proposals.undo({
        proposalId: 'prop-em-del',
        resolution: delRes.resolution,
      })
      expect(await caller.cashflow.listEarmarks()).toHaveLength(1)
      expect(
        (await caller.ledger.listTransactions({})).find((t) => t.id === tx.id)
          ?.household?.earmarkId,
      ).toBe(earmarkId)

      // Undo create removes earmark
      await caller.proposals.undo({
        proposalId: 'prop-em-create',
        resolution: createRes.resolution,
      })
      expect(await caller.cashflow.listEarmarks()).toHaveLength(0)
    } finally {
      backend.close()
    }
  })

  it('applies and undoes household cashflow + planning settings and equity grant updates', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      const settingsRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'update_household_settings',
          proposalId: 'prop-settings-1',
          reason: 'עדכון רצפת מזומן ושכ״ד',
          summary: 'עדכון 2 הגדרות',
          diffs: [
            {
              key: 'emergencyFloor',
              label: 'רצפת מזומן לחירום',
              section: 'cashflow',
              before: 0,
              after: 25000,
              unit: 'ils',
            },
            {
              key: 'currentMonthlyRent',
              label: 'שכר דירה חודשי נוכחי',
              section: 'planning',
              before: null,
              after: 7200,
              unit: 'ils',
            },
          ],
          cashflowPatch: { emergencyFloor: 25000 },
          planningPatch: { currentMonthlyRent: 7200 },
        },
      })

      const cf = await caller.cashflow.getMonthlyCashFlow({ month: '2026-11' })
      const profile = await caller.planning.getProfile()
      expect(cf.settings.emergencyFloor).toBe(25000)
      expect(profile.currentMonthlyRent).toBe(7200)

      await caller.proposals.undo({
        proposalId: 'prop-settings-1',
        resolution: settingsRes.resolution,
      })
      expect(
        (await caller.cashflow.getMonthlyCashFlow({ month: '2026-11' }))
          .settings.emergencyFloor,
      ).toBe(0)
      expect((await caller.planning.getProfile()).currentMonthlyRent).toBeNull()

      // Equity grant update + undo
      const portfolio = await caller.investments.getPortfolioOverview()
      const grant = portfolio.equityGrants[0]
      const eqRes = await caller.proposals.execute({
        proposal: {
          kind: FAMFIN_PROPOSAL_KIND,
          action: 'update_equity_grant',
          proposalId: 'prop-eq-1',
          reason: 'עדכון מחיר הענקה',
          summary: 'עדכון מענק ACME',
          grantRowId: grant.id,
          grantAlias: 'grant #1',
          employerSymbol: 'ACME',
          grantType: 'rsu',
          diffs: [
            {
              key: 'grantPrice',
              label: 'מחיר הענקה',
              before: 100,
              after: 142.5,
              unit: 'currency',
              currency: 'USD',
            },
          ],
          patch: { grantPrice: 142.5, notes: 'עודכן מהנאמן' },
        },
      })
      const updatedGrant = (
        await caller.investments.getPortfolioOverview()
      ).equityGrants[0]
      expect(updatedGrant.grantPrice).toBe(142.5)
      expect(updatedGrant.notes).toBe('עודכן מהנאמן')

      await caller.proposals.undo({
        proposalId: 'prop-eq-1',
        resolution: eqRes.resolution,
      })
      const revertedGrant = (
        await caller.investments.getPortfolioOverview()
      ).equityGrants[0]
      expect(revertedGrant.grantPrice).toBe(100)
      expect(revertedGrant.notes).toBeUndefined()
    } finally {
      backend.close()
    }
  })

  it('prevents double-apply via persisted message idempotency and rejects run_data_sync on backend', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      const [tx] = await caller.ledger.listTransactions({})
      const { threadId } = await caller.assistant.appendTurn({
        userMessageId: 'u-idem',
        assistantMessageId: 'a-idem',
        prompt: 'סמן כחד פעמי',
      })

      const proposal = {
        kind: FAMFIN_PROPOSAL_KIND,
        action: 'batch_update_transactions' as const,
        proposalId: 'prop-idem-1',
        reason: 'חד-פעמי',
        summary: 'חד-פעמי',
        totalAmountIls: -120,
        currencyTotals: { ILS: -120 },
        itemCount: 1,
        items: [
          {
            transactionId: tx.id,
            date: tx.date,
            description: tx.description,
            provider: tx.provider,
            accountAlias: 'account #1',
            chargedAmount: tx.chargedAmount,
            chargedCurrency: 'ILS',
            amountIls: tx.chargedAmount,
            before: {
              category: 'לא מסווג',
              categorySource: 'uncategorized' as const,
              oneOff: false,
              excluded: false,
              earmarkId: null,
              earmarkName: null,
              notes: null,
            },
            after: {
              category: 'לא מסווג',
              categorySource: 'uncategorized' as const,
              oneOff: true,
              excluded: false,
              earmarkId: null,
              earmarkName: null,
              notes: null,
            },
            patch: { oneOff: true },
          },
        ],
      }

      await caller.assistant.finalizeMessage({
        threadId,
        messageId: 'a-idem',
        status: 'done',
        text: 'מוכן לאישור',
        parts: [
          {
            kind: 'tool',
            itemId: 't-idem',
            toolName: 'propose_transaction_updates',
            status: 'completed',
            proposal,
          },
        ],
      })

      const first = await caller.proposals.execute({
        threadId,
        messageId: 'a-idem',
        proposal,
      })
      expect(first.alreadyApplied).toBe(false)

      const second = await caller.proposals.execute({
        threadId,
        messageId: 'a-idem',
        proposal,
      })
      expect(second.alreadyApplied).toBe(true)

      await expect(
        caller.proposals.execute({
          proposal: {
            kind: FAMFIN_PROPOSAL_KIND,
            action: 'run_data_sync',
            proposalId: 'prop-sync-1',
            reason: 'רענון שערים',
            summary: 'רענון',
            items: [{ targetId: 'boi_fx', kind: 'boi_fx', label: 'בנק ישראל' }],
          },
        }),
      ).rejects.toThrow('run_data_sync')
    } finally {
      backend.close()
    }
  })

  it('enforces exact-once apply & undo via proposal_executions even when threadId/messageId are omitted, and normalizes rule matchKey server-side', async () => {
    const { backend, caller } = await createSeededBackend()
    try {
      // 1. Server-side normalizeMerchantKey in applyProposal + exact-once apply without threadId/messageId
      const ruleProposal = {
        kind: FAMFIN_PROPOSAL_KIND,
        action: 'upsert_category_rule' as const,
        proposalId: 'prop-streaming-rule-1',
        reason: 'סיווג Wolt כמסעדות',
        summary: 'יצירת כלל עבור WOLT',
        mode: 'create' as const,
        matchKey: '  WOLT TEL AVIV #998877  ',
        sampleDescription: 'WOLT TEL AVIV',
        category: 'מסעדות',
        excluded: false,
        previousCategory: null,
        previousExcluded: null,
        affectedCount: 2,
        sampleTransactions: [],
      }

      const firstApply = await caller.proposals.execute({
        proposal: ruleProposal,
      })
      expect(firstApply.alreadyApplied).toBe(false)

      const rules = await caller.ledger.listCategoryRules()
      expect(rules).toHaveLength(1)
      expect(rules[0].matchKey).toBe('wolt tel aviv')
      const txns = await caller.ledger.listTransactions({})
      expect(txns.every((t) => t.autoCategory === 'מסעדות')).toBe(true)

      // Calling execute a second time without threadId/messageId is a no-op
      const secondApply = await caller.proposals.execute({
        proposal: ruleProposal,
      })
      expect(secondApply.alreadyApplied).toBe(true)
      expect(await caller.ledger.listCategoryRules()).toHaveLength(1)

      // 2. Delete rule, then double-click Undo without threadId/messageId -> never crashes with UNIQUE constraint
      const delProposal = {
        kind: FAMFIN_PROPOSAL_KIND,
        action: 'delete_category_rule' as const,
        proposalId: 'prop-streaming-del-1',
        reason: 'מחיקת כלל Wolt',
        summary: 'מחיקת כלל',
        ruleId: rules[0].id,
        matchKey: 'wolt tel aviv',
        sampleDescription: 'WOLT TEL AVIV',
        category: 'מסעדות',
        excluded: false,
        affectedCount: 2,
        sampleTransactions: [],
      }

      const delApply = await caller.proposals.execute({
        proposal: delProposal,
      })
      expect(delApply.alreadyApplied).toBe(false)
      expect(await caller.ledger.listCategoryRules()).toHaveLength(0)

      const firstUndo = await caller.proposals.undo({
        proposalId: delProposal.proposalId,
        resolution: delApply.resolution,
      })
      expect(firstUndo.alreadyUndone).toBe(false)
      expect(firstUndo.resolution.status).toBe('reverted')
      expect(await caller.ledger.listCategoryRules()).toHaveLength(1)

      // Second undo (double-click) is guarded by proposal_executions status !== 'applied'
      const secondUndo = await caller.proposals.undo({
        proposalId: delProposal.proposalId,
        resolution: delApply.resolution,
      })
      expect(secondUndo.alreadyUndone).toBe(true)
      expect(secondUndo.resolution.status).toBe('reverted')
      expect(await caller.ledger.listCategoryRules()).toHaveLength(1)

      // Attempting to re-apply an already undone proposalId is rejected
      await expect(
        caller.proposals.execute({ proposal: delProposal }),
      ).rejects.toThrow('already undone')
    } finally {
      backend.close()
    }
  })
})
