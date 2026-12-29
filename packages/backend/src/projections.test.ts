import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  compareScenarios,
  createLocalBackend,
  createReadOnlyBackend,
  deleteScenario,
  ingestRawBankPayload,
  listScenarios,
  updateCashflowSettings,
  updatePlanningProfile,
  upsertScenario,
} from './index.ts'

describe('Scenarios & deterministic projection engine (Slice B)', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reproduces the PRD stay vs. move worked example (year-1 diff and months to target)', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      // Starting checking 20,000, emergency floor 20,000 => 0 uncommitted liquid wealth
      // Income 20,000, operating spending 16,000 => 4,000/mo baseline surplus
      backend.runMutation(ingestRawBankPayload, {
        transport: 'local-collector',
        rawPayload: {
          batchId: 'proj-test-bank-001',
          source: {
            collector: 'test',
            collectorVersion: '1.0.0',
            provider: 'hapoalim',
            mode: 'fixture',
          },
          coverage: {
            startDate: '2026-11-01',
            scrapedAt: '2026-11-01T10:00:00.000Z',
            combineInstallments: false,
          },
          accounts: [
            {
              accountNumber: '100-1',
              currency: 'ILS',
              balance: 20000,
              txns: [],
            },
          ],
        },
      })

      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 20000,
        expectedSalaryDay: 10,
        expectedMonthlyIncome: 20000,
        variableBudget: 16000,
      })
      backend.runMutation(updatePlanningProfile, {
        currentMonthlyRent: 6700,
      })

      // Move: rent 8,500 (+1,800), arnona -500/mo => +1,300/mo housing delta + 6,000 move cost
      backend.runMutation(upsertScenario, {
        name: 'דירה חדשה — 8,500 ₪',
        kind: 'rental',
        createdBy: 'assistant',
        params: {
          version: 1,
          targetRentIls: 8500,
          monthlyArnonaDeltaIls: -500,
          moveDate: '2026-12-01',
          oneOffMoveCostIls: 6000,
        },
      })

      const cmp = backend.runQuery(compareScenarios, {
        asOfDate: '2026-11-15',
        horizonMonths: 60,
        targetAmountIls: 120000,
      })

      expect(cmp.baseline.steadyStateMonthlySurplusIls).toBe(4000)
      expect(cmp.baseline.milestone?.monthsToTarget).toBe(30)

      expect(cmp.scenarios).toHaveLength(1)
      const move = cmp.scenarios[0]!
      expect(move.monthlyHousingDeltaIls).toBe(1300)
      expect(move.steadyStateMonthlySurplusIls).toBe(2700)
      // 12 * (-1,300) - 6,000 = -21,600
      expect(move.year1DiffVsBaselineIls).toBe(-21600)
      // 126,000 / 2,700 = 46.67 => closes on month 47
      expect(move.milestone?.monthsToTarget).toBe(47)
    } finally {
      backend.close()
    }
  })

  it('detects a 90-day cash floor breach from a signing-day refundable deposit without burning net worth', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      backend.runMutation(ingestRawBankPayload, {
        transport: 'local-collector',
        rawPayload: {
          batchId: 'proj-test-bank-002',
          source: {
            collector: 'test',
            collectorVersion: '1.0.0',
            provider: 'hapoalim',
            mode: 'fixture',
          },
          coverage: {
            startDate: '2027-05-01',
            scrapedAt: '2027-05-20T10:00:00.000Z',
            combineInstallments: false,
          },
          accounts: [
            {
              accountNumber: '100-2',
              currency: 'ILS',
              balance: 21600,
              txns: [],
            },
          ],
          futureDebits: [
            {
              amount: 4700,
              amountCurrency: 'ILS',
              chargeDate: '2027-06-02',
            },
          ],
        },
      })

      backend.runMutation(updateCashflowSettings, {
        emergencyFloor: 10000,
        expectedSalaryDay: 10,
        expectedMonthlyIncome: 25000,
        variableBudget: 18000,
      })

      const cmp = backend.runQuery(compareScenarios, {
        asOfDate: '2027-05-21',
        adHocScenario: {
          name: 'דירה א׳ עם פיקדון',
          params: {
            version: 1,
            monthlyRentDeltaIls: 0,
            moveDate: '2027-06-03',
            newDepositIls: 8000,
            newDepositDate: '2027-06-03',
          },
        },
      })

      // Stay: 21,600 - 4,700 (June 2) = 16,900 (>= 10,000 floor)
      expect(cmp.baseline.cashFloor90d.breachesFloor).toBe(false)
      expect(cmp.baseline.cashFloor90d.lowestBalanceIls).toBe(16900)
      expect(cmp.baseline.cashFloor90d.lowestBalanceDate).toBe('2027-06-02')

      // Apt A: 16,900 - 8,000 (June 3 deposit) = 8,900 (-1,100 below floor!)
      const aptA = cmp.scenarios[0]!
      expect(aptA.cashFloor90d.breachesFloor).toBe(true)
      expect(aptA.cashFloor90d.lowestBalanceIls).toBe(8900)
      expect(aptA.cashFloor90d.lowestBalanceDate).toBe('2027-06-03')
      expect(aptA.cashFloor90d.minMarginAboveFloorIls).toBe(-1100)

      // Refundable deposit is tracked separately: spendable liquid is 8k lower, totalLiquidNetIls stays equal
      expect(aptA.tiedUpDepositIls).toBe(8000)
      const lastPoint = aptA.series.at(-1)!
      expect(lastPoint.totalLiquidNetIls - lastPoint.spendableLiquidNetIls).toBe(
        8000,
      )
    } finally {
      backend.close()
    }
  })

  it('deduplicates upsertScenario by name and allows read-only scenario queries via createReadOnlyBackend', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-proj-test-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')

    const mainBackend = createLocalBackend({ dbPath })
    const readOnly = createReadOnlyBackend({ dbPath })

    try {
      const first = mainBackend.runMutation(upsertScenario, {
        name: 'דירה בגבעתיים',
        createdBy: 'assistant',
        params: { version: 1, monthlyRentDeltaIls: 1200 },
      })
      const second = mainBackend.runMutation(upsertScenario, {
        name: 'דירה בגבעתיים',
        createdBy: 'assistant',
        params: { version: 1, monthlyRentDeltaIls: 1500 },
      })
      expect(second.id).toBe(first.id)
      expect(second.params.monthlyRentDeltaIls).toBe(1500)

      const listed = readOnly.runQuery(listScenarios)
      expect(listed).toHaveLength(1)
      expect(listed[0]?.createdBy).toBe('assistant')

      const del = mainBackend.runMutation(deleteScenario, {
        name: 'דירה בגבעתיים',
      })
      expect(del.deleted).toBe(true)
      expect(readOnly.runQuery(listScenarios)).toHaveLength(0)

      // Direct delete of non-existent scenario returns deleted: false
      expect(mainBackend.runMutation(deleteScenario, { id: 'missing' })).toEqual(
        { deleted: false },
      )
    } finally {
      readOnly.close()
      mainBackend.close()
    }
  })
})
