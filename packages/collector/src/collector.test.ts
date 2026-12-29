import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from './collector.ts'
import { buildFixtureScrapeResult } from './fixture.ts'
import { PersistentHapoalim } from './hapoalim.ts'
import { InMemorySecretStore } from './keychain.ts'
import type { CreateCollectorOptions, LocalSyncTarget } from './collector.ts'
import type { PersistentHapoalimOptions } from './hapoalim.ts'
import type { SyncProgressEvent } from './index.ts'

describe('createCollector', () => {
  let tempProfileDir: string

  beforeEach(async () => {
    tempProfileDir = await mkdtemp(
      path.join(os.tmpdir(), 'famfin-collector-test-'),
    )
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    await rm(tempProfileDir, { recursive: true, force: true })
  })

  it('lists providers and manages provider credentials', async () => {
    const store = new InMemorySecretStore()
    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
    })

    const providers = collector.listProviders()
    const hapoalim = providers.find((p) => p.id === 'hapoalim')
    const leumi = providers.find((p) => p.id === 'leumi')
    expect(hapoalim).toMatchObject({
      id: 'hapoalim',
      supportsPersistentSession: true,
      supportsManualLogin: true,
    })
    expect(leumi).toMatchObject({
      id: 'leumi',
      supportsPersistentSession: false,
      supportsManualLogin: false,
    })

    expect(await collector.getConfigStatus()).toEqual({
      configuredProviders: [],
    })

    await collector.saveProviderCredentials('hapoalim', {
      userCode: 'demo-user',
      password: 'demo-password',
    })

    expect(await collector.getConfigStatus()).toEqual({
      configuredProviders: ['hapoalim'],
    })

    await collector.deleteProviderCredentials('hapoalim')

    expect(await collector.getConfigStatus()).toEqual({
      configuredProviders: [],
    })
  })

  it('runs fixture dry-run without localSyncTarget and emits progress events', async () => {
    const store = new InMemorySecretStore()
    const events: Array<SyncProgressEvent> = []
    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
    })

    const result = await collector.runSync({
      provider: 'hapoalim',
      mode: 'fixture',
      dryRun: true,
      batchId: 'fixture-dry-001',
      onProgress: (event) => events.push(event),
    })

    expect(result).toEqual({
      status: 'dry-run',
      provider: 'hapoalim',
      syncKind: 'manual_import',
      startDate: '2026-11-24',
      batchId: 'fixture-dry-001',
      accountCount: 2,
      transactionCount: 4,
      futureDebitCount: 1,
    })
    expect(events.map((e) => e.stage)).toEqual([
      'planning',
      'scraping',
      'completed',
    ])
  })

  it('ingests fixture batch through localSyncTarget', async () => {
    const store = new InMemorySecretStore()
    const events: Array<SyncProgressEvent> = []
    const ingestBankBatch = vi.fn<LocalSyncTarget['ingestBankBatch']>(
      (payload) => ({
        status: 'ingested',
        batchId: payload.batchId,
        receivedAt: 1735030800000,
        accountCount: payload.accounts.length,
        transactionCount: payload.accounts.reduce(
          (sum, acc) => sum + acc.txns.length,
          0,
        ),
      }),
    )
    const computeSyncPlan = vi.fn<LocalSyncTarget['computeSyncPlan']>()

    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
      localSyncTarget: {
        computeSyncPlan,
        ingestBankBatch,
      },
    })

    const result = await collector.runSync({
      provider: 'max',
      mode: 'fixture',
      batchId: 'fixture-local-001',
      onProgress: (event) => events.push(event),
    })

    expect(result).toEqual({
      status: 'ingested',
      provider: 'max',
      syncKind: 'manual_import',
      startDate: '2026-11-24',
      batchId: 'fixture-local-001',
      accountCount: 2,
      transactionCount: 4,
      futureDebitCount: 1,
      receivedAt: 1735030800000,
    })
    expect(computeSyncPlan).not.toHaveBeenCalled()
    expect(ingestBankBatch).toHaveBeenCalledTimes(1)
    expect(events.map((e) => e.stage)).toEqual([
      'planning',
      'scraping',
      'uploading',
      'completed',
    ])
  })

  it('resolves auto backfill plan from localSyncTarget, uses persistent Hapoalim profile, and emits progress', async () => {
    const store = new InMemorySecretStore()
    const events: Array<SyncProgressEvent> = []
    let capturedHapoalimOptions: PersistentHapoalimOptions | undefined

    const computeSyncPlan = vi.fn<LocalSyncTarget['computeSyncPlan']>(() => ({
      generatedAt: 1735030800000,
      providers: [
        {
          provider: 'hapoalim',
          lastSuccessfulSyncAt: null,
          earliestCoveredDate: null,
          latestCoveredDate: null,
          batchCount: 0,
          recommendedSync: {
            kind: 'backfill',
            startDate: '2025-12-24',
            futureMonthsToScrape: 0,
            overlapDays: 14,
          },
        },
      ],
    }))
    const ingestBankBatch = vi.fn<LocalSyncTarget['ingestBankBatch']>(
      (payload) => ({
        status: 'ingested',
        batchId: payload.batchId,
        receivedAt: 1735030900000,
        accountCount: payload.accounts.length,
        transactionCount: payload.accounts.reduce(
          (sum, acc) => sum + acc.txns.length,
          0,
        ),
      }),
    )

    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
      localSyncTarget: {
        computeSyncPlan,
        ingestBankBatch,
      },
      createHapoalimScraperFn: (hapoalimOptions) => {
        capturedHapoalimOptions = hapoalimOptions
        let progressCb:
          | ((
              company: unknown,
              event: { type: ScraperProgressTypes },
            ) => void)
          | undefined
        return {
          onProgress: (cb) => {
            progressCb = cb as typeof progressCb
          },
          scrape: () => {
            progressCb?.('hapoalim', { type: ScraperProgressTypes.LoggingIn })
            hapoalimOptions.onWaitingForSms?.()
            progressCb?.('hapoalim', {
              type: ScraperProgressTypes.LoginSuccess,
            })
            return Promise.resolve(
              buildFixtureScrapeResult('hapoalim', hapoalimOptions.startDate),
            )
          },
        }
      },
    })

    await collector.saveProviderCredentials('hapoalim', {
      userCode: 'demo-code',
      password: 'demo-password',
    })

    const plan = await collector.fetchSyncPlan('hapoalim')
    expect(plan.providers[0]?.recommendedSync.kind).toBe('backfill')

    const result = await collector.runSync({
      provider: 'hapoalim',
      mode: 'auto',
      batchId: 'auto-sync-001',
      onProgress: (event) => events.push(event),
    })

    expect(result).toMatchObject({
      status: 'ingested',
      provider: 'hapoalim',
      syncKind: 'backfill',
      startDate: '2025-12-24',
      batchId: 'auto-sync-001',
    })
    expect(capturedHapoalimOptions).toMatchObject({
      userDataDir: path.join(tempProfileDir, 'hapoalim'),
      showBrowser: false,
    })
    expect(events.map((e) => e.stage)).toEqual([
      'planning',
      'opening_browser',
      'logging_in',
      'scraping',
      'uploading',
      'completed',
    ])
  })

  it('supports explicit incremental and backfill modes via localSyncTarget', async () => {
    const store = new InMemorySecretStore()
    const computeSyncPlan = vi.fn<LocalSyncTarget['computeSyncPlan']>()
    const ingestBankBatch = vi.fn<LocalSyncTarget['ingestBankBatch']>(
      (payload) => ({
        status: 'duplicate',
        batchId: payload.batchId,
        receivedAt: 1735030950000,
        accountCount: payload.accounts.length,
        transactionCount: payload.accounts.reduce(
          (sum, acc) => sum + acc.txns.length,
          0,
        ),
      }),
    )

    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
      localSyncTarget: {
        computeSyncPlan,
        ingestBankBatch,
      },
      createScraperFn: ((options: { startDate: Date }) => ({
        onProgress: () => {},
        scrape: () =>
          Promise.resolve(buildFixtureScrapeResult('max', options.startDate)),
      })) as unknown as CreateCollectorOptions['createScraperFn'],
    })

    await collector.saveProviderCredentials('max', {
      username: 'demo-user',
      password: 'demo-password',
    })

    const incremental = await collector.runSync({
      provider: 'max',
      mode: 'incremental',
      batchId: 'inc-sync-001',
    })
    expect(incremental).toMatchObject({
      status: 'duplicate',
      provider: 'max',
      syncKind: 'incremental',
      startDate: '2026-11-24',
      batchId: 'inc-sync-001',
    })

    const backfill = await collector.runSync({
      provider: 'max',
      mode: 'backfill',
      batchId: 'backfill-sync-001',
    })
    expect(backfill).toMatchObject({
      status: 'duplicate',
      provider: 'max',
      syncKind: 'backfill',
      startDate: '2025-12-24',
      batchId: 'backfill-sync-001',
    })
    expect(computeSyncPlan).not.toHaveBeenCalled()
  })

  it('throws clear errors when localSyncTarget is missing or reports a conflict', async () => {
    const store = new InMemorySecretStore()
    const collectorWithoutTarget = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
    })

    await expect(collectorWithoutTarget.fetchSyncPlan('hapoalim')).rejects.toThrow(
      /Local sync target is not configured/,
    )

    const failedEvents: Array<SyncProgressEvent> = []
    await expect(
      collectorWithoutTarget.runSync({
        provider: 'hapoalim',
        mode: 'fixture',
        batchId: 'missing-target-001',
        onProgress: (event) => failedEvents.push(event),
      }),
    ).rejects.toThrow(/Local sync target is not configured/)
    expect(failedEvents.at(-1)?.stage).toBe('failed')

    const conflictCollector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      localSyncTarget: {
        computeSyncPlan: () => ({ generatedAt: 0, providers: [] }),
        ingestBankBatch: (payload) => ({
          status: 'conflict',
          batchId: payload.batchId,
          receivedAt: 0,
          accountCount: 0,
          transactionCount: 0,
        }),
      },
    })

    await expect(
      conflictCollector.runSync({
        provider: 'max',
        mode: 'fixture',
        batchId: 'conflict-batch-001',
      }),
    ).rejects.toThrow(/Batch ID conflict/)
  })
})

describe('PersistentHapoalim smart login', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('injects --user-data-dir into browser args and succeeds immediately when already on homepage', async () => {
    const scraper = new PersistentHapoalim({
      companyId: 'hapoalim' as PersistentHapoalimOptions['companyId'],
      startDate: new Date('2026-11-24T00:00:00.000Z'),
      userDataDir: '/tmp/famfin-test-hapoalim-profile',
    })

    const opts = (scraper as unknown as { options: { args?: Array<string>; showBrowser?: boolean } }).options
    expect(opts.showBrowser).toBe(true)
    expect(opts.args).toContain(
      `--user-data-dir=${path.resolve('/tmp/famfin-test-hapoalim-profile')}`,
    )

    const evaluate = vi.fn((fn: (allowed: Array<string>) => boolean, allowed: Array<string>) => {
      vi.stubGlobal(
        'location',
        new URL('https://login.bankhapoalim.co.il/ng-portals/rb/he/homepage'),
      )
      return Promise.resolve(fn(allowed))
    })
    const waitForFunction = vi.fn()
    Object.assign(scraper, { page: { evaluate, waitForFunction } })
    vi.spyOn(scraper, 'navigateTo').mockResolvedValue()

    const result = await scraper.login({
      userCode: 'demo-user',
      password: 'demo-password',
    })

    expect(result).toEqual({ success: true })
    expect(waitForFunction).not.toHaveBeenCalled()
  })
})
