import { describe, expect, it } from 'vitest'
import {
  deriveSyncPlanUrl,
  fetchSyncPlan,
  uploadRawIngestion,
  validateIngestEndpointUrl,
} from './client.ts'
import { buildFixtureScrapeResult } from './fixture.ts'
import { sanitizeScraperResultToPayload } from './payload.ts'

describe('URL validation and sync-plan URL derivation', () => {
  it('derives /api/v1/sync-plan from /api/v1/raw-ingestions with optional provider', () => {
    expect(
      deriveSyncPlanUrl(
        'https://demo.convex.site/api/v1/raw-ingestions',
      ).toString(),
    ).toBe('https://demo.convex.site/api/v1/sync-plan')

    expect(
      deriveSyncPlanUrl(
        'https://demo.convex.site/api/v1/raw-ingestions/',
        'hapoalim',
      ).toString(),
    ).toBe('https://demo.convex.site/api/v1/sync-plan?provider=hapoalim')

    expect(
      deriveSyncPlanUrl(
        'http://127.0.0.1:3211/api/v1/raw-ingestions',
        'max',
      ).toString(),
    ).toBe('http://127.0.0.1:3211/api/v1/sync-plan?provider=max')
  })

  it('enforces HTTPS for non-local hosts and rejects embedded credentials', () => {
    expect(() =>
      validateIngestEndpointUrl('http://demo.convex.site/api/v1/raw-ingestions'),
    ).toThrow(/Refusing insecure HTTP/)
    expect(() =>
      validateIngestEndpointUrl(
        'https://user:pass@demo.convex.site/api/v1/raw-ingestions',
      ),
    ).toThrow(/embedded credentials/)
    expect(() => validateIngestEndpointUrl('ftp://demo.convex.site')).toThrow(
      /Unsupported ingestion URL protocol/,
    )
  })
})

describe('fetchSyncPlan', () => {
  it('fetches and validates sync-plan with Bearer auth and redirect: error', async () => {
    let capturedUrl = ''
    let capturedInit: RequestInit | undefined

    const mockFetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      capturedUrl = String(input)
      capturedInit = init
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
    }) as typeof fetch

    const plan = await fetchSyncPlan({
      ingestUrl: 'https://demo.convex.site/api/v1/raw-ingestions',
      token: 'secret-token-123',
      provider: 'hapoalim',
      fetchFn: mockFetch,
    })

    expect(capturedUrl).toBe(
      'https://demo.convex.site/api/v1/sync-plan?provider=hapoalim',
    )
    expect(capturedInit?.method).toBe('GET')
    expect(capturedInit?.redirect).toBe('error')
    expect(
      (capturedInit?.headers as Record<string, string>).authorization,
    ).toBe('Bearer secret-token-123')
    expect(plan.providers).toHaveLength(1)
    expect(plan.providers[0].recommendedSync).toEqual({
      kind: 'backfill',
      startDate: '2025-12-24',
      futureMonthsToScrape: 0,
      overlapDays: 14,
    })
  })

  it('rejects malformed sync-plan responses and redirects', async () => {
    const badShapeFetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      )) as unknown as typeof fetch

    await expect(
      fetchSyncPlan({
        ingestUrl: 'https://demo.convex.site/api/v1/raw-ingestions',
        token: 'tok',
        fetchFn: badShapeFetch,
      }),
    ).rejects.toThrow(/unexpected response shape/)

    const redirectFetch = (() =>
      Promise.resolve(
        new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example/steal' },
        }),
      )) as unknown as typeof fetch

    await expect(
      fetchSyncPlan({
        ingestUrl: 'https://demo.convex.site/api/v1/raw-ingestions',
        token: 'tok',
        fetchFn: redirectFetch,
      }),
    ).rejects.toThrow(/Refusing to follow HTTP 302 redirect/)
  })
})

describe('uploadRawIngestion', () => {
  it('refuses redirects and validates response shape', async () => {
    const payload = sanitizeScraperResultToPayload({
      batchId: 'batch-client-001',
      provider: 'hapoalim',
      mode: 'fixture',
      collectorVersion: '6.13.3',
      startDate: '2026-11-24',
      scrapedAt: '2026-12-24T09:00:00.000Z',
      combineInstallments: false,
      scrapeResult: buildFixtureScrapeResult(
        'hapoalim',
        new Date('2026-11-24T00:00:00.000Z'),
      ),
    })

    const redirectFetch = (() =>
      Promise.resolve(
        new Response(null, {
          status: 307,
          headers: { location: 'https://evil.example/ingest' },
        }),
      )) as unknown as typeof fetch

    await expect(
      uploadRawIngestion({
        ingestUrl: 'https://demo.convex.site/api/v1/raw-ingestions',
        token: 'tok',
        payload,
        fetchFn: redirectFetch,
      }),
    ).rejects.toThrow(/Refusing to follow HTTP 307 redirect/)
  })
})
