import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCollector } from './collector.ts'
import { buildFixtureScrapeResult } from './fixture.ts'
import { PersistentHapoalim } from './hapoalim.ts'
import { InMemorySecretStore } from './keychain.ts'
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

  it('lists providers and manages config & provider credentials', async () => {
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
      hasIngestToken: false,
      ingestUrl: null,
      configuredProviders: [],
    })

    await collector.saveIngestConfig({
      url: 'https://demo.convex.site/api/v1/raw-ingestions',
      token: 'tok-123',
    })
    await collector.saveProviderCredentials('hapoalim', {
      userCode: 'demo-user',
      password: 'demo-password',
    })

    expect(await collector.getConfigStatus()).toEqual({
      hasIngestToken: true,
      ingestUrl: 'https://demo.convex.site/api/v1/raw-ingestions',
      configuredProviders: ['hapoalim'],
    })

    await collector.deleteProviderCredentials('hapoalim')
    await collector.deleteIngestConfig()

    expect(await collector.getConfigStatus()).toEqual({
      hasIngestToken: false,
      ingestUrl: null,
      configuredProviders: [],
    })
  })

  it('runs fixture dry-run without ingest config and emits progress events', async () => {
    const store = new InMemorySecretStore()
    const fetchFn = vi.fn()
    const events: Array<SyncProgressEvent> = []
    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      fetchFn: fetchFn as unknown as typeof fetch,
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
    expect(fetchFn).not.toHaveBeenCalled()
    expect(events.map((e) => e.stage)).toEqual([
      'planning',
      'scraping',
      'completed',
    ])
  })

  it('runs fixture upload through /api/v1/raw-ingestions', async () => {
    const store = new InMemorySecretStore()
    const events: Array<SyncProgressEvent> = []
    const mockFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            status: 'ingested',
            batchId: 'fixture-upload-001',
            batchDocId: 'doc_1',
            receivedAt: 1735030800000,
            accountCount: 2,
            transactionCount: 4,
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      fetchFn: mockFetch as unknown as typeof fetch,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
    })
    await collector.saveIngestConfig({
      url: 'https://demo.convex.site/api/v1/raw-ingestions',
      token: 'ingest-token-abc',
    })

    const result = await collector.runSync({
      provider: 'max',
      mode: 'fixture',
      batchId: 'fixture-upload-001',
      onProgress: (event) => events.push(event),
    })

    expect(result).toEqual({
      status: 'ingested',
      provider: 'max',
      syncKind: 'manual_import',
      startDate: '2026-11-24',
      batchId: 'fixture-upload-001',
      accountCount: 2,
      transactionCount: 4,
      futureDebitCount: 1,
      receivedAt: 1735030800000,
    })
    expect(events.map((e) => e.stage)).toEqual([
      'planning',
      'scraping',
      'uploading',
      'completed',
    ])
  })

  it('resolves auto sync plan from server, uses persistent Hapoalim profile, and emits progress', async () => {
    const store = new InMemorySecretStore()
    const events: Array<SyncProgressEvent> = []
    let capturedHapoalimOptions: PersistentHapoalimOptions | undefined

    const mockFetch = vi.fn((input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      if (url.includes('/api/v1/sync-plan')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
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
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: 'ingested',
            batchId: 'auto-sync-001',
            batchDocId: 'doc_auto_1',
            receivedAt: 1735030900000,
            accountCount: 2,
            transactionCount: 4,
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
      )
    })

    const collector = createCollector({
      secretStore: store,
      profileBaseDir: tempProfileDir,
      fetchFn: mockFetch as unknown as typeof fetch,
      now: () => new Date('2026-12-24T10:00:00.000Z'),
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

    await collector.saveIngestConfig({
      url: 'https://demo.convex.site/api/v1/raw-ingestions',
      token: 'ingest-token-xyz',
    })
    await collector.saveProviderCredentials('hapoalim', {
      userCode: 'demo-code',
      password: 'demo-password',
    })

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
