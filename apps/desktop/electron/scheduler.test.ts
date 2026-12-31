import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectorApi } from '@tuck/collector'

let mockUserDataDir = ''
const mockPowerMonitor = new EventEmitter()

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => {
      if (name === 'userData') return mockUserDataDir
      return os.tmpdir()
    },
    setLoginItemSettings: vi.fn(),
  },
  Notification: {
    isSupported: () => false,
  },
  powerMonitor: mockPowerMonitor,
}))

const { createCompanionScheduler } = await import('./scheduler.ts')

function makeStubCollector(
  runSyncImpl: CollectorApi['runSync'],
): CollectorApi {
  return {
    listProviders: () => [],
    getConfigStatus: async () => ({ configuredProviders: [] }),
    saveProviderCredentials: async () => {},
    testProviderCredentials: async () => ({ ok: true, accountCount: 0 }),
    deleteProviderCredentials: async () => {},
    getBrowserSessionStatus: async (provider) => ({
      provider,
      exists: false,
      profileDir: '/tmp/none',
    }),
    resetBrowserSession: async () => {},
    fetchSyncPlan: async () => ({ generatedAt: 0, providers: [] }),
    runSync: runSyncImpl,
  }
}

describe('createCompanionScheduler orchestration', () => {
  const tempDirs: Array<string> = []

  beforeEach(() => {
    mockUserDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'tuck-scheduler-test-'),
    )
    tempDirs.push(mockUserDataDir)
  })

  afterEach(() => {
    mockPowerMonitor.removeAllListeners()
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('enforces runWithSyncLock mutual exclusion so concurrent triggers do not overlap', async () => {
    const collector = makeStubCollector(async (opts) => ({
      status: 'ingested',
      provider: opts.provider,
      syncKind: 'incremental',
      startDate: '2026-12-01',
      batchId: 'lock-test-batch',
      accountCount: 1,
      transactionCount: 1,
      futureDebitCount: 0,
    }))

    const scheduler = createCompanionScheduler({
      getCollector: () => collector,
      getConnectionsToSync: async () => [
        {
          connectionId: 'conn-1',
          provider: 'hapoalim',
          secretKey: 'hapoalim:conn-1',
        },
      ],
      onSyncProgress: () => {},
      onScheduleUpdated: () => {},
    })

    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const firstTask = scheduler.runWithSyncLock(async () => {
      expect(scheduler.isSyncLocked()).toBe(true)
      await firstGate
      return 'first-done'
    })

    // While first task holds the lock, both runWithSyncLock and runNow must reject
    await expect(
      scheduler.runWithSyncLock(async () => 'overlap'),
    ).rejects.toThrow()
    await expect(scheduler.runNow()).rejects.toThrow()

    releaseFirst()
    expect(await firstTask).toBe('first-done')
    expect(scheduler.isSyncLocked()).toBe(false)
  })

  it('persists multi-connection partial failure summary to disk and still invokes onPostBankSync', async () => {
    const stateTransitions: Array<{
      connectionId: string
      status: 'running' | 'error'
      lastError?: string
    }> = []
    const onPostBankSync = vi.fn(async () => {})

    const collector = makeStubCollector(async (opts) => {
      if (opts.connectionId === 'conn-fail') {
        throw new Error('SMS verification required')
      }
      return {
        status: 'ingested',
        provider: opts.provider,
        syncKind: 'incremental',
        startDate: '2026-12-01',
        batchId: 'partial-ok-batch',
        accountCount: 1,
        transactionCount: 3,
        futureDebitCount: 0,
      }
    })

    const scheduler = createCompanionScheduler({
      getCollector: () => collector,
      getConnectionsToSync: async () => [
        {
          connectionId: 'conn-ok',
          provider: 'hapoalim',
          secretKey: 'hapoalim:conn-ok',
          label: 'הפועלים ראשי',
        },
        {
          connectionId: 'conn-fail',
          provider: 'max',
          secretKey: 'max:conn-fail',
          label: 'מקס משותף',
        },
      ],
      onConnectionSyncState: (connectionId, status, lastError) => {
        stateTransitions.push({ connectionId, status, lastError })
      },
      onPostBankSync,
      onSyncProgress: () => {},
      onScheduleUpdated: () => {},
    })

    const status = await scheduler.runNow()
    expect(onPostBankSync).toHaveBeenCalledTimes(1)
    expect(status.state.isRunning).toBe(false)
    expect(status.state.lastSuccessAt).toBeNull()
    expect(status.state.lastSummary).toMatchObject({
      totalProviders: 2,
      succeeded: 1,
      failed: 1,
      missedCatchUp: false,
      errors: [
        {
          provider: 'max',
          label: 'מקס משותף',
          message: 'SMS verification required',
        },
      ],
    })
    expect(stateTransitions).toEqual([
      { connectionId: 'conn-ok', status: 'running', lastError: undefined },
      { connectionId: 'conn-fail', status: 'running', lastError: undefined },
      {
        connectionId: 'conn-fail',
        status: 'error',
        lastError: 'SMS verification required',
      },
    ])

    // Verify schedule-state.json was persisted and loads cleanly in a fresh scheduler instance
    const reloaded = createCompanionScheduler({
      getCollector: () => collector,
      onSyncProgress: () => {},
      onScheduleUpdated: () => {},
    })
    await reloaded.start()
    try {
      expect(reloaded.getStatus().state.lastSummary).toEqual(
        status.state.lastSummary,
      )
    } finally {
      reloaded.stop()
    }
  })
})
