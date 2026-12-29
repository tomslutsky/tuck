import { describe, expect, it } from 'vitest'
import {
  acknowledgeVisitDiff,
  createLocalBackend,
  getVisitDiff,
  ingestRawBankPayload,
  storeGlobalBoiRates,
  updateCashflowSettings,
  updatePlanningProfile,
  upsertScenario,
} from './index.ts'

const TEST_AS_OF_DATE = '2026-11-15'

function ingestBankState(
  backend: ReturnType<typeof createLocalBackend>,
  options: {
    batchId: string
    balance: number
    txns?: Array<{
      identifier: string
      date: string
      description: string
      chargedAmount: number
      category?: string
    }>
    futureDebits?: Array<{
      amount: number
      amountCurrency: string
      chargeDate?: string
    }>
  },
) {
  backend.runMutation(ingestRawBankPayload, {
    transport: 'local-collector',
    rawPayload: {
      batchId: options.batchId,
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
          accountNumber: '100-1',
          currency: 'ILS',
          balance: options.balance,
          txns: (options.txns ?? []).map((t) => ({
            type: 'normal' as const,
            identifier: t.identifier,
            date: t.date,
            processedDate: t.date,
            originalAmount: t.chargedAmount,
            originalCurrency: 'ILS',
            chargedAmount: t.chargedAmount,
            chargedCurrency: 'ILS',
            description: t.description,
            status: 'completed' as const,
            category: t.category,
          })),
        },
      ],
      ...(options.futureDebits ? { futureDebits: options.futureDebits } : {}),
    },
  })
}

describe('Return-Visit Diff (visitDiff)', () => {
  it('returns hasBaseline=false with empty changes initially, then captures baseline on acknowledge', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      ingestBankState(backend, {
        batchId: 'vdiff-init-001',
        balance: 30000,
        txns: [
          {
            identifier: 'tx-salary-1',
            date: '2026-11-10',
            description: 'משכורת נובמבר',
            chargedAmount: 20000,
            category: 'הכנסות ומשכורת',
          },
          {
            identifier: 'tx-groceries-1',
            date: '2026-11-11',
            description: 'שופרסל שלי',
            chargedAmount: -500,
            category: 'סופר ומכולת',
          },
        ],
      })

      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 15000,
        expectedSalaryDay: 10,
        expectedMonthlyIncome: 20000,
      })

      const initial = backend.runQuery(getVisitDiff, {
        asOfDate: TEST_AS_OF_DATE,
      })
      expect(initial.hasBaseline).toBe(false)
      expect(initial.baseline).toBeNull()
      expect(initial.baselineCapturedAt).toBeNull()
      expect(initial.changes).toEqual([])
      expect(initial.currentSnapshot.monthKey).toBe('2026-11')
      expect(initial.currentSnapshot.monthlyOperatingSpentIls).toBe(500)
      expect(initial.currentSnapshot.monthlyIncomeIls).toBe(20000)
      expect(initial.currentSnapshot.forwardCashFloorIls).toBe(15000)
      expect(initial.currentSnapshot.uncategorizedCount).toBe(0)

      const commitDomains: Array<ReadonlyArray<string> | undefined> = []
      const unsub = backend.backendDb.onCommit((event) => {
        commitDomains.push(event.domains)
      })

      const ack = backend.runMutation(acknowledgeVisitDiff, {
        asOfDate: TEST_AS_OF_DATE,
      })
      unsub()

      expect(ack.capturedAt).toBeGreaterThan(0)
      expect(ack.snapshot).toEqual(initial.currentSnapshot)
      expect(commitDomains).toEqual([['visitDiff']])

      const afterAck = backend.runQuery(getVisitDiff, {
        asOfDate: TEST_AS_OF_DATE,
      })
      expect(afterAck.hasBaseline).toBe(true)
      expect(afterAck.baseline).toEqual(initial.currentSnapshot)
      expect(afterAck.changes).toEqual([])
    } finally {
      backend.close()
    }
  })

  it('filters out trivial noise (< ₪100 spending and < 0.02 FX jitter)', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      ingestBankState(backend, {
        batchId: 'vdiff-noise-001',
        balance: 30000,
        txns: [
          {
            identifier: 'tx-groceries-1',
            date: '2026-11-11',
            description: 'שופרסל שלי',
            chargedAmount: -500,
            category: 'סופר ומכולת',
          },
        ],
      })
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.6,
          reportDate: '2026-11-14',
        },
      ])

      backend.runMutation(acknowledgeVisitDiff, { asOfDate: TEST_AS_OF_DATE })

      // Small ₪45 categorized spend + ₪45 balance change + 0.01 FX jitter
      ingestBankState(backend, {
        batchId: 'vdiff-noise-002',
        balance: 29955,
        txns: [
          {
            identifier: 'tx-groceries-1',
            date: '2026-11-11',
            description: 'שופרסל שלי',
            chargedAmount: -500,
            category: 'סופר ומכולת',
          },
          {
            identifier: 'tx-coffee-1',
            date: '2026-11-12',
            description: 'ארומה קפה',
            chargedAmount: -45,
            category: 'מסעדות וקפה',
          },
        ],
      })
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.61,
          reportDate: '2026-11-15',
        },
      ])

      const diff = backend.runQuery(getVisitDiff, { asOfDate: TEST_AS_OF_DATE })
      expect(diff.hasBaseline).toBe(true)
      expect(diff.changes).toEqual([])
    } finally {
      backend.close()
    }
  })

  it('detects spending jump, new uncategorized transactions, cash floor breach warning, and clears after re-acknowledge', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      ingestBankState(backend, {
        batchId: 'vdiff-spend-001',
        balance: 22000,
        txns: [
          {
            identifier: 'tx-groceries-1',
            date: '2026-11-10',
            description: 'שופרסל שלי',
            chargedAmount: -600,
            category: 'סופר ומכולת',
          },
        ],
      })
      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 20000,
        expectedSalaryDay: 10,
        expectedMonthlyIncome: 20000,
      })

      backend.runMutation(acknowledgeVisitDiff, { asOfDate: TEST_AS_OF_DATE })

      // Large uncategorized expense + balance drops below emergencyFloor (20,000)
      ingestBankState(backend, {
        batchId: 'vdiff-spend-002',
        balance: 18500,
        txns: [
          {
            identifier: 'tx-groceries-1',
            date: '2026-11-10',
            description: 'שופרסל שלי',
            chargedAmount: -600,
            category: 'סופר ומכולת',
          },
          {
            identifier: 'tx-mystery-1',
            date: '2026-11-14',
            description: 'חנות לא מוכרת בעמ',
            chargedAmount: -1400,
          },
          {
            identifier: 'tx-mystery-2',
            date: '2026-11-14',
            description: 'שירות מיוחד בעמ',
            chargedAmount: -350,
          },
        ],
      })

      const diff = backend.runQuery(getVisitDiff, { asOfDate: TEST_AS_OF_DATE })
      expect(diff.hasBaseline).toBe(true)

      const kinds = diff.changes.map((c) => c.kind)
      expect(kinds).toContain('cash_floor')
      expect(kinds).toContain('spending')
      expect(kinds).toContain('uncategorized')

      // Warning cash floor breach should be prioritized first
      expect(diff.changes[0]?.kind).toBe('cash_floor')
      expect(diff.changes[0]?.severity).toBe('warning')
      expect(diff.changes[0]?.linkTo).toBe('/cashflow')

      const spendingChange = diff.changes.find((c) => c.kind === 'spending')
      expect(spendingChange?.headlineHe).toContain('1,750')
      expect(spendingChange?.linkTo).toBe('/cashflow')

      const uncatChange = diff.changes.find((c) => c.kind === 'uncategorized')
      expect(uncatChange?.headlineHe).toContain('2')
      expect(uncatChange?.linkTo).toBe('/transactions')

      // Re-acknowledge clears all changes cleanly
      backend.runMutation(acknowledgeVisitDiff, { asOfDate: TEST_AS_OF_DATE })
      const cleared = backend.runQuery(getVisitDiff, {
        asOfDate: TEST_AS_OF_DATE,
      })
      expect(cleared.hasBaseline).toBe(true)
      expect(cleared.changes).toEqual([])
    } finally {
      backend.close()
    }
  })

  it('detects saved scenario cash floor & ending net worth impacts and FX moves via tRPC caller', async () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      ingestBankState(backend, {
        batchId: 'vdiff-scen-001',
        balance: 35000,
      })
      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 15000,
        expectedSalaryDay: 10,
        expectedMonthlyIncome: 25000,
        variableBudget: 16000,
      })
      backend.runMutation(updatePlanningProfile, {
        currentMonthlyRent: 6500,
      })
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.6,
          reportDate: '2026-11-14',
        },
      ])

      const scenario = backend.runMutation(upsertScenario, {
        name: 'מעבר לדירה גדולה',
        kind: 'rental',
        params: {
          version: 1,
          targetRentIls: 8500,
          moveDate: '2026-12-01',
          oneOffMoveCostIls: 8000,
        },
      })

      const caller = backend.createCaller()
      await caller.visitDiff.acknowledge({ asOfDate: TEST_AS_OF_DATE })

      // Large unexpected future card debit hits scenario 90-day cash floor + USD/ILS jumps by 0.15
      ingestBankState(backend, {
        batchId: 'vdiff-scen-002',
        balance: 26000,
        futureDebits: [
          {
            amount: 5000,
            amountCurrency: 'ILS',
            chargeDate: '2026-12-02',
          },
        ],
      })
      backend.runMutation(storeGlobalBoiRates, [
        {
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.75,
          reportDate: '2026-11-15',
        },
      ])

      const diff = await caller.visitDiff.get({ asOfDate: TEST_AS_OF_DATE })
      expect(diff.hasBaseline).toBe(true)

      const scenarioChange = diff.changes.find((c) => c.kind === 'scenario')
      expect(scenarioChange).toBeDefined()
      expect(scenarioChange?.id).toContain(scenario.id)
      expect(scenarioChange?.headlineHe).toContain('מעבר לדירה גדולה')
      expect(scenarioChange?.linkTo).toBe('/scenarios')

      const fxChange = diff.changes.find((c) => c.kind === 'fx')
      expect(fxChange).toBeDefined()
      expect(fxChange?.headlineHe).toContain('3.75')

      // Re-acknowledge via tRPC clears changes
      await caller.visitDiff.acknowledge({ asOfDate: TEST_AS_OF_DATE })
      const cleared = await caller.visitDiff.get({ asOfDate: TEST_AS_OF_DATE })
      expect(cleared.changes).toEqual([])
    } finally {
      backend.close()
    }
  })
})
