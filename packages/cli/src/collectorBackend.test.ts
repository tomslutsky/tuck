import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createLocalBackend } from '@tuck/backend'
import { InMemorySecretStore, createCollector } from '@tuck/collector'
import { afterEach, describe, expect, it } from 'vitest'

describe('Collector -> SQLite backend integration', () => {
  const tempDirs: Array<string> = []

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  it('runs fixture backfill, transitions computeSyncPlan to incremental, and deduplicates re-ingested batches cleanly', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'tuck-collector-backend-'))
    tempDirs.push(dir)

    const dbPath = path.join(dir, 'tuck.db')
    const profileBaseDir = path.join(dir, 'profiles')
    const backend = createLocalBackend({ dbPath })
    const caller = backend.createCaller()

    try {
      const collector = createCollector({
        secretStore: new InMemorySecretStore(),
        profileBaseDir,
        now: () => new Date('2026-12-31T10:00:00.000Z'),
        localSyncTarget: {
          computeSyncPlan: (provider, connectionId) =>
            caller.sync.computePlan({ provider, connectionId }),
          ingestBankBatch: (payload) => caller.sync.ingestBankBatch(payload),
        },
      })

      // 1. Before any sync, backend recommends backfill
      const planBefore = await collector.fetchSyncPlan('hapoalim')
      expect(planBefore.providers[0]?.recommendedSync.kind).toBe('backfill')

      // 2. Run fixture sync wired directly to real SQLite backend
      const firstRun = await collector.runSync({
        provider: 'hapoalim',
        mode: 'fixture',
        batchId: 'collector-e2e-001',
      })
      expect(firstRun).toMatchObject({
        status: 'ingested',
        provider: 'hapoalim',
        batchId: 'collector-e2e-001',
        accountCount: 2,
        transactionCount: 4,
      })

      // 3. computeSyncPlan transitions from backfill -> incremental
      const planAfter = await collector.fetchSyncPlan('hapoalim')
      expect(planAfter.providers[0]?.recommendedSync.kind).toBe('incremental')
      expect(planAfter.providers[0]?.batchCount).toBe(1)

      const txnsAfterFirst = await caller.ledger.listTransactions({
        provider: 'hapoalim',
      })
      expect(txnsAfterFirst).toHaveLength(4)

      const cashflowBeforeDup = await caller.cashflow.getMonthlyCashFlow({
        month: '2026-12',
      })
      expect(cashflowBeforeDup.income.actual).toBe(14_200)
      expect(cashflowBeforeDup.spending.operating).toBeGreaterThan(0)

      // 4. Re-ingesting the exact same batchId returns duplicate with zero extra rows
      const dupRun = await collector.runSync({
        provider: 'hapoalim',
        mode: 'fixture',
        batchId: 'collector-e2e-001',
      })
      expect(dupRun.status).toBe('duplicate')
      expect(
        await caller.ledger.listTransactions({ provider: 'hapoalim' }),
      ).toHaveLength(4)

      // 5. Re-ingesting overlapping data with a new batchId deduplicates cleanly in ledger & cashflow
      const overlapRun = await collector.runSync({
        provider: 'hapoalim',
        mode: 'fixture',
        batchId: 'collector-e2e-002',
      })
      expect(overlapRun.status).toBe('ingested')
      expect(
        await caller.ledger.listTransactions({ provider: 'hapoalim' }),
      ).toHaveLength(4)

      const cashflowAfterOverlap = await caller.cashflow.getMonthlyCashFlow({
        month: '2026-12',
      })
      expect(cashflowAfterOverlap.income.actual).toBe(
        cashflowBeforeDup.income.actual,
      )
      expect(cashflowAfterOverlap.spending.operating).toBe(
        cashflowBeforeDup.spending.operating,
      )
    } finally {
      backend.close()
    }
  })
})
