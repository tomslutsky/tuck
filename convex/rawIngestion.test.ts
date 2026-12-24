/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import schema from './schema'
import type { api } from './_generated/api'

const modules = import.meta.glob([
  './**/*.ts',
  './_generated/*.js',
  '!./**/*.test.ts',
])

const TEST_TOKEN = 'test-only-ingest-token-not-real-0123456789'

function makeSamplePayload(overrides?: Record<string, unknown>) {
  return {
    batchId: 'batch-fictional-001',
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider: 'hapoalim',
      mode: 'fixture',
    },
    coverage: {
      startDate: '2026-11-24',
      scrapedAt: '2026-12-24T09:00:00.000Z',
      futureMonthsToScrape: 1,
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: '00-000-HAP-1001',
        balance: 24850.4,
        balanceDate: '2026-12-14',
        currency: 'ILS',
        savingsAccount: false,
        txns: [
          {
            type: 'normal',
            identifier: 'FX-10001',
            date: '2026-11-26T00:00:00.000Z',
            processedDate: '2026-11-26T00:00:00.000Z',
            originalAmount: 14200,
            originalCurrency: 'ILS',
            chargedAmount: 14200,
            chargedCurrency: 'ILS',
            description: 'משכורת לדוגמה בע"מ',
            memo: 'העברה חודשית פיקטיבית',
            status: 'completed',
          },
        ],
      },
      {
        accountNumber: '0000-0000-0000-4242',
        balance: -1840.25,
        balanceDate: '2026-12-22',
        cardFrame: 18000,
        cardType: 'bankIssued',
        currency: 'ILS',
        txns: [
          {
            type: 'installments',
            identifier: 'FX-20001',
            date: '2026-12-02T00:00:00.000Z',
            processedDate: '2026-12-22T00:00:00.000Z',
            originalAmount: -1800,
            originalCurrency: 'ILS',
            chargedAmount: -300,
            chargedCurrency: 'ILS',
            description: 'חנות ריהוט לדוגמה',
            memo: 'תשלום 2 מתוך 6',
            status: 'completed',
            installments: {
              number: 2,
              total: 6,
            },
          },
          {
            type: 'normal',
            date: '2026-12-08T00:00:00.000Z',
            processedDate: '2026-12-09T00:00:00.000Z',
            originalAmount: -24.5,
            originalCurrency: 'USD',
            chargedAmount: -89.4,
            chargedCurrency: 'ILS',
            description: 'Example Cloud Demo',
            status: 'pending',
          },
        ],
      },
    ],
    futureDebits: [
      {
        amount: -1840.25,
        amountCurrency: 'ILS',
        chargeDate: '2026-12-26',
        bankAccountNumber: '00-000-HAP-1001',
      },
    ],
    ...overrides,
  }
}

describe('POST /api/v1/raw-ingestions', () => {
  beforeEach(() => {
    vi.stubEnv('FAMFIN_INGEST_TOKEN', TEST_TOKEN)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('exposes no public Convex API functions for raw ingestion', () => {
    const exposed: 'rawIngestion' extends keyof typeof api ? true : false =
      false
    expect(exposed).toBe(false)
  })

  it('fails closed with 503 when FAMFIN_INGEST_TOKEN is not configured', async () => {
    vi.stubEnv('FAMFIN_INGEST_TOKEN', '')
    const t = convexTest(schema, modules)

    const response = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(makeSamplePayload()),
    })

    expect(response.status).toBe(503)
  })

  it('rejects missing or invalid bearer tokens with 401', async () => {
    const t = convexTest(schema, modules)

    const missingAuth = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(makeSamplePayload()),
    })
    expect(missingAuth.status).toBe(401)

    const wrongToken = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer wrong-token-value',
      },
      body: JSON.stringify(makeSamplePayload()),
    })
    expect(wrongToken.status).toBe(401)
    const batch = await t.run((ctx) =>
      ctx.db.query('rawIngestionBatches').first(),
    )
    expect(batch).toBeNull()
  })

  it('keeps the endpoint write-only (rejects GET)', async () => {
    const t = convexTest(schema, modules)
    const response = await t.fetch('/api/v1/raw-ingestions', {
      method: 'GET',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    })
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
  })

  it('rejects non-JSON content types and payloads with unknown debug/auth keys', async () => {
    const t = convexTest(schema, modules)

    const wrongType = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(makeSamplePayload()),
    })
    expect(wrongType.status).toBe(415)

    const payloadWithExtra = makeSamplePayload({
      debugCookies: 'session=secret',
    })
    const extraFieldRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(payloadWithExtra),
    })
    expect(extraFieldRes.status).toBe(400)

    const payloadWithRawTxn = makeSamplePayload()
    ;(
      payloadWithRawTxn.accounts[0].txns[0] as Record<string, unknown>
    ).rawTransaction = { html: '<secret>' }
    const rawTxnRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(payloadWithRawTxn),
    })
    expect(rawTxnRes.status).toBe(400)

    const invalidJsonRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: '{not-valid-json',
    })
    expect(invalidJsonRes.status).toBe(400)

    const oversizedRes = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(5 * 1024 * 1024),
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: '{}',
    })
    expect(oversizedRes.status).toBe(413)

    const storedCounts = await t.run(async (ctx) => ({
      batches: (await ctx.db.query('rawIngestionBatches').collect()).length,
      accounts: (await ctx.db.query('rawAccountSnapshots').collect()).length,
      txns: (await ctx.db.query('rawTransactions').collect()).length,
    }))
    expect(storedCounts).toEqual({ batches: 0, accounts: 0, txns: 0 })
  })

  it('ingests a valid batch with server receivedAt and deduplicates retries by batchId', async () => {
    const t = convexTest(schema, modules)
    const payload = makeSamplePayload()
    const before = Date.now()

    const firstResponse = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(payload),
    })
    const after = Date.now()

    expect(firstResponse.status).toBe(201)
    const firstBody = (await firstResponse.json()) as {
      status: string
      batchId: string
      batchDocId: string
      receivedAt: number
      accountCount: number
      transactionCount: number
    }
    expect(firstBody.status).toBe('ingested')
    expect(firstBody.batchId).toBe('batch-fictional-001')
    expect(firstBody.accountCount).toBe(2)
    expect(firstBody.transactionCount).toBe(3)
    expect(firstBody.receivedAt).toBeGreaterThanOrEqual(before)
    expect(firstBody.receivedAt).toBeLessThanOrEqual(after)

    // A fresh CLI run has a new collection time even for unchanged data.
    payload.coverage.scrapedAt = '2026-12-24T09:02:00.000Z'
    const retryResponse = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(payload),
    })
    expect(retryResponse.status).toBe(200)
    const retryBody = (await retryResponse.json()) as typeof firstBody
    expect(retryBody.status).toBe('duplicate')
    expect(retryBody.batchDocId).toBe(firstBody.batchDocId)
    expect(retryBody.receivedAt).toBe(firstBody.receivedAt)

    // Conflicting retry with same batchId but altered payload -> 409 conflict
    const modifiedPayload = makeSamplePayload()
    modifiedPayload.accounts[0].balance = 99999
    const conflictResponse = await t.fetch('/api/v1/raw-ingestions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify(modifiedPayload),
    })
    expect(conflictResponse.status).toBe(409)

    // Inspect stored documents directly in mock DB
    const stored = await t.run(async (ctx) => ({
      batches: await ctx.db.query('rawIngestionBatches').collect(),
      accounts: await ctx.db.query('rawAccountSnapshots').collect(),
      txns: await ctx.db.query('rawTransactions').collect(),
    }))

    expect(stored.batches).toHaveLength(1)
    expect(stored.batches[0]).toMatchObject({
      batchId: 'batch-fictional-001',
      receivedAt: firstBody.receivedAt,
      accountCount: 2,
      transactionCount: 3,
      source: {
        collector: 'israeli-bank-scrapers',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-24',
        scrapedAt: '2026-12-24T09:00:00.000Z',
        combineInstallments: false,
      },
    })
    expect(stored.batches[0].futureDebits).toHaveLength(1)

    expect(stored.accounts).toHaveLength(2)
    expect(stored.accounts[0].balance).toBe(24850.4)
    expect(stored.accounts[1].cardType).toBe('bankIssued')

    expect(stored.txns).toHaveLength(3)
    const installmentTxn = stored.txns.find((tx) => tx.type === 'installments')
    expect(installmentTxn).toMatchObject({
      originalAmount: -1800,
      chargedAmount: -300,
      originalCurrency: 'ILS',
      chargedCurrency: 'ILS',
      status: 'completed',
      installments: { number: 2, total: 6 },
    })
    const pendingUsdTxn = stored.txns.find((tx) => tx.status === 'pending')
    expect(pendingUsdTxn).toMatchObject({
      originalAmount: -24.5,
      originalCurrency: 'USD',
      chargedAmount: -89.4,
      chargedCurrency: 'ILS',
    })
  })
})
