import { afterEach, describe, expect, it } from 'vitest'
import { createLocalBackend, listRecurringCharges } from './index.ts'
import type { RawIngestionPayload } from '@tuck/shared'
import type { LocalBackend } from './index.ts'

describe('Recurring charges & subscriptions detection', () => {
  const backends: Array<LocalBackend> = []

  function boot() {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    backends.push(backend)
    return backend
  }

  afterEach(() => {
    while (backends.length > 0) {
      backends.pop()?.close()
    }
  })

  function buildCardBatch(
    batchId: string,
    txns: Array<{
      id: string
      date: string
      amount: number
      description: string
      currency?: string
    }>,
  ): RawIngestionPayload {
    return {
      batchId,
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2025-10-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '1234',
          currency: 'ILS',
          accountKind: 'card',
          txns: txns.map((t) => ({
            type: 'normal',
            identifier: t.id,
            date: t.date,
            processedDate: t.date,
            originalAmount: t.amount,
            originalCurrency: t.currency ?? 'ILS',
            chargedAmount: t.amount,
            chargedCurrency: t.currency ?? 'ILS',
            description: t.description,
            status: 'completed',
          })),
        },
      ],
    }
  }

  it('recognizes a recent stable schedule without looking ahead in replays', async () => {
    const backend = boot()
    const dates = ['2026-04-15', '2026-06-23', '2026-08-05', '2026-09-20', '2026-10-20', '2026-11-20']
    await backend.createCaller().sync.ingestBankBatch(
      buildCardBatch('schedule-change', dates.map((date, i) => ({
        id: String(i), date: date + 'T10:00:00Z', amount: -120, description: 'מרכז הספורט',
      }))),
    )
    const charges = (asOfDate: string) =>
      backend.runQuery(listRecurringCharges, { asOfDate, operatingOnly: true }).items
    expect(charges('2026-11-15')).toHaveLength(0)
    expect(charges('2026-11-21')[0]?.nextExpectedDate).toBe('2026-12-20')
  })

  it('detects monthly subscriptions and computes totals accurately', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-monthly-1', [
        { id: 'sp-1', date: '2026-09-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-2', date: '2026-10-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-3', date: '2026-11-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-4', date: '2026-12-10', amount: -29.9, description: 'SPOTIFY AB' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      displayName: 'SPOTIFY AB',
      cadence: 'monthly',
      latestAmountIls: 29.9,
      previousAmountIls: 29.9,
      monthlyEquivalentIls: 29.9,
      annualEquivalentIls: 358.8,
      priceIncreased: false,
      lastChargedDate: '2026-12-10',
      nextExpectedDate: '2027-01-10',
      chargeCount: 4,
      status: 'active',
    })
    expect(result.items[0].recentCharges).toHaveLength(4)
    expect(result.summary).toMatchObject({
      activeCount: 1,
      subscriptionCount: 1,
      fixedBillCount: 0,
      monthlyTotalIls: 29.9,
      subscriptionsMonthlyIls: 29.9,
      fixedBillsMonthlyIls: 0,
      annualTotalIls: 358.8,
      priceIncreaseCount: 0,
    })
  })

  it('flags a price jump when latest charge increases by >= ₪5 and >= 5%', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-jump-1', [
        { id: 'nf-1', date: '2026-09-05', amount: -54.9, description: 'NETFLIX.COM' },
        { id: 'nf-2', date: '2026-10-05', amount: -54.9, description: 'NETFLIX.COM' },
        { id: 'nf-3', date: '2026-11-05', amount: -54.9, description: 'NETFLIX.COM' },
        // +15% jump (+₪8.24)
        { id: 'nf-4', date: '2026-12-05', amount: -63.14, description: 'NETFLIX.COM' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      displayName: 'NETFLIX.COM',
      kind: 'subscription',
      cadence: 'monthly',
      latestAmountIls: 63.14,
      previousAmountIls: 54.9,
      priceChangeIls: 8.24,
      priceChangePct: 15.01,
      priceIncreased: true,
      priceIncreasedSince: '2026-12-05',
      status: 'active',
    })
    expect(result.summary.priceIncreaseCount).toBe(1)
  })

  it('detects bi-monthly Israeli utilities (ארנונה / חשמל) with accurate monthly & annual equivalents', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-bimonthly-1', [
        { id: 'ar-1', date: '2026-06-15', amount: -900, description: 'עיריית תל אביב ארנונה' },
        { id: 'ar-2', date: '2026-08-15', amount: -900, description: 'עיריית תל אביב ארנונה' },
        { id: 'ar-3', date: '2026-10-15', amount: -900, description: 'עיריית תל אביב ארנונה' },
        { id: 'ar-4', date: '2026-12-15', amount: -900, description: 'עיריית תל אביב ארנונה' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      kind: 'fixed_bill',
      cadence: 'bimonthly',
      latestAmountIls: 900,
      monthlyEquivalentIls: 450,
      annualEquivalentIls: 5400,
      status: 'active',
      nextExpectedDate: '2027-02-15',
    })
  })

  it('does not flag a settled price change from 6 months ago (e.g. moving apartments) as a recent price increase', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-settled-rent', [
        { id: 'r-1', date: '2026-01-01', amount: -6000, description: 'שכירות דירה' },
        { id: 'r-2', date: '2026-02-01', amount: -6000, description: 'שכירות דירה' },
        { id: 'r-3', date: '2026-03-01', amount: -6000, description: 'שכירות דירה' },
        { id: 'r-4', date: '2026-04-01', amount: -6000, description: 'שכירות דירה' },
        { id: 'r-5', date: '2026-05-01', amount: -6000, description: 'שכירות דירה' },
        { id: 'r-6', date: '2026-06-01', amount: -6000, description: 'שכירות דירה' },
        // Moved apartments 6 months ago — paid ₪8,000 for 6 consecutive months
        { id: 'r-7', date: '2026-07-01', amount: -8000, description: 'שכירות דירה' },
        { id: 'r-8', date: '2026-08-01', amount: -8000, description: 'שכירות דירה' },
        { id: 'r-9', date: '2026-09-01', amount: -8000, description: 'שכירות דירה' },
        { id: 'r-10', date: '2026-10-01', amount: -8000, description: 'שכירות דירה' },
        { id: 'r-11', date: '2026-11-01', amount: -8000, description: 'שכירות דירה' },
        { id: 'r-12', date: '2026-12-01', amount: -8000, description: 'שכירות דירה' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      kind: 'fixed_bill',
      latestAmountIls: 8000,
      priceIncreased: false,
      priceIncreasedSince: null,
    })
    expect(result.summary.priceIncreaseCount).toBe(0)
    expect(result.summary.fixedBillCount).toBe(1)
    expect(result.summary.fixedBillsMonthlyIls).toBe(8000)
  })

  it('does not false-positive on irregular grocery/restaurant spending', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-irregular-1', [
        // Frequent irregular supermarket visits
        { id: 'sh-1', date: '2026-10-02', amount: -320, description: 'שופרסל דיל' },
        { id: 'sh-2', date: '2026-10-09', amount: -185, description: 'שופרסל דיל' },
        { id: 'sh-3', date: '2026-10-14', amount: -410, description: 'שופרסל דיל' },
        { id: 'sh-4', date: '2026-11-01', amount: -290, description: 'שופרסל דיל' },
        { id: 'sh-5', date: '2026-11-11', amount: -150, description: 'שופרסל דיל' },
        { id: 'sh-6', date: '2026-12-03', amount: -375, description: 'שופרסל דיל' },
        // Only 2 visits ~30 days apart but wildly varying restaurant amounts
        { id: 'rs-1', date: '2026-11-05', amount: -45, description: 'מסעדת השף' },
        { id: 'rs-2', date: '2026-12-05', amount: -380, description: 'מסעדת השף' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(0)
    expect(result.summary.activeCount).toBe(0)
  })

  it('marks overdue monthly subscriptions (> 50 days since last charge) as possibly_cancelled and excludes them from active totals', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-cancelled-1', [
        { id: 'gym-1', date: '2026-07-01', amount: -250, description: 'HOLMES PLACE' },
        { id: 'gym-2', date: '2026-08-01', amount: -250, description: 'HOLMES PLACE' },
        { id: 'gym-3', date: '2026-09-01', amount: -250, description: 'HOLMES PLACE' },
        { id: 'gym-4', date: '2026-10-01', amount: -250, description: 'HOLMES PLACE' },
        // Last charged 2026-10-01 -> 80 days before 2026-12-20 (> 50 days)
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      displayName: 'HOLMES PLACE',
      cadence: 'monthly',
      status: 'possibly_cancelled',
    })
    expect(result.summary).toEqual({
      activeCount: 0,
      subscriptionCount: 0,
      fixedBillCount: 0,
      monthlyTotalIls: 0,
      subscriptionsMonthlyIls: 0,
      fixedBillsMonthlyIls: 0,
      annualTotalIls: 0,
      priceIncreaseCount: 0,
      dismissedCount: 0,
    })
  })

  it('ignores 2-occurrence bi-monthly coincidences (e.g. travel insurance or two car registrations)', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-bimonthly-false-pos', [
        // Two trips 2 months apart
        { id: 'tr-1', date: '2026-07-23', amount: -138, description: 'הראל-ביטוחי חו"ל' },
        { id: 'tr-2', date: '2026-09-23', amount: -602, description: 'הראל-ביטוחי חו"ל' },
        // Two household cars renewed 2 months apart
        { id: 'car-1', date: '2026-09-09', amount: -1107, description: 'משרד התחבורה - רשיונות רכב' },
        { id: 'car-2', date: '2026-11-09', amount: -1365, description: 'משרד התחבורה - רשיונות רכב' },
        // Two random store visits 30 days apart with different amounts
        { id: 'st-1', date: '2026-11-10', amount: -85, description: 'חנות צעצועים' },
        { id: 'st-2', date: '2026-12-10', amount: -240, description: 'חנות צעצועים' },
        // Genuine brand-new monthly subscription (2 identical charges)
        { id: 'sub-1', date: '2026-11-15', amount: -49.9, description: 'CLAUDE.AI SUBSCRIPTION' },
        { id: 'sub-2', date: '2026-12-15', amount: -49.9, description: 'CLAUDE.AI SUBSCRIPTION' },
      ]),
    )

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      displayName: 'CLAUDE.AI SUBSCRIPTION',
      kind: 'subscription',
      cadence: 'monthly',
    })
  })

  it('excludes installment purchases, wildly varying retail spend, and USD FX-only drift', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'rec-hardening',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-08-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '1234',
          currency: 'ILS',
          accountKind: 'card',
          txns: [
            // Installment purchase (4 monthly payments of ₪450) -> MUST be excluded
            ...[1, 2, 3, 4].map((n) => ({
              type: 'installments' as const,
              identifier: `ikea-${n}`,
              date: `2026-${String(8 + n).padStart(2, '0')}-05`,
              processedDate: `2026-${String(8 + n).padStart(2, '0')}-05`,
              originalAmount: -450,
              originalCurrency: 'ILS',
              chargedAmount: -450,
              chargedCurrency: 'ILS',
              description: 'איקאה ישראל',
              status: 'completed' as const,
              installments: { number: n, total: 12 },
            })),
            // Wildly varying monthly Wolt food orders -> MUST be excluded
            ...[
              { id: 'w-1', date: '2026-09-10', amount: -75 },
              { id: 'w-2', date: '2026-10-10', amount: -420 },
              { id: 'w-3', date: '2026-11-10', amount: -110 },
              { id: 'w-4', date: '2026-12-10', amount: -340 },
            ].map((t) => ({
              type: 'normal' as const,
              identifier: t.id,
              date: t.date,
              processedDate: t.date,
              originalAmount: t.amount,
              originalCurrency: 'ILS',
              chargedAmount: t.amount,
              chargedCurrency: 'ILS',
              description: 'WOLT TLV',
              status: 'completed' as const,
            })),
            // USD subscription ($20/mo) where ILS charged amount rose due to FX only -> NOT a price increase
            ...[
              { id: 'ai-1', date: '2026-09-15', ils: -70 },
              { id: 'ai-2', date: '2026-10-15', ils: -71 },
              { id: 'ai-3', date: '2026-11-15', ils: -71 },
              { id: 'ai-4', date: '2026-12-15', ils: -78 }, // +10% in ILS, still $20 USD
            ].map((t) => ({
              type: 'normal' as const,
              identifier: t.id,
              date: t.date,
              processedDate: t.date,
              originalAmount: -20,
              originalCurrency: 'USD',
              chargedAmount: t.ils,
              chargedCurrency: 'ILS',
              description: 'OPENAI *CHATGPT',
              status: 'completed' as const,
            })),
          ],
        },
      ],
    })

    const result = backend.runQuery(listRecurringCharges, {
      asOfDate: '2026-12-20',
    })

    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      displayName: 'OPENAI *CHATGPT',
      kind: 'subscription',
      cadence: 'monthly',
      priceIncreased: false,
    })
  })

  it('persists recurring kind overrides and dismissals in SQLite and restores dismissed items', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch(
      buildCardBatch('rec-overrides-1', [
        { id: 'sp-1', date: '2026-09-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-2', date: '2026-10-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-3', date: '2026-11-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'sp-4', date: '2026-12-10', amount: -29.9, description: 'SPOTIFY AB' },
        { id: 'nf-1', date: '2026-09-12', amount: -55, description: 'NETFLIX.COM' },
        { id: 'nf-2', date: '2026-10-12', amount: -55, description: 'NETFLIX.COM' },
        { id: 'nf-3', date: '2026-11-12', amount: -55, description: 'NETFLIX.COM' },
        { id: 'nf-4', date: '2026-12-12', amount: -55, description: 'NETFLIX.COM' },
      ]),
    )

    const initial = await caller.ledger.listRecurring({ asOfDate: '2026-12-20' })
    expect(initial.items).toHaveLength(2)
    const spotifyKey = initial.items.find((i) => i.displayName === 'SPOTIFY AB')!.merchantKey
    const netflixKey = initial.items.find((i) => i.displayName === 'NETFLIX.COM')!.merchantKey

    // Override Spotify to fixed_bill and dismiss Netflix
    await caller.ledger.setRecurringOverride({
      merchantKey: spotifyKey,
      kindOverride: 'fixed_bill',
    })
    await caller.ledger.setRecurringOverride({
      merchantKey: netflixKey,
      dismissed: true,
    })

    const afterOverride = await caller.ledger.listRecurring({ asOfDate: '2026-12-20' })
    expect(afterOverride.items).toHaveLength(1)
    expect(afterOverride.items[0]).toMatchObject({
      displayName: 'SPOTIFY AB',
      kind: 'fixed_bill',
    })
    expect(afterOverride.summary).toMatchObject({
      activeCount: 1,
      subscriptionCount: 0,
      fixedBillCount: 1,
      dismissedCount: 1,
    })

    // Restore dismissed items
    const restored = await caller.ledger.restoreDismissedRecurring()
    expect(restored.restoredCount).toBe(1)

    const afterRestore = await caller.ledger.listRecurring({ asOfDate: '2026-12-20' })
    expect(afterRestore.items).toHaveLength(2)
    expect(afterRestore.summary.dismissedCount).toBe(0)
    // Kind override on Spotify should still be preserved
    expect(
      afterRestore.items.find((i) => i.displayName === 'SPOTIFY AB')?.kind,
    ).toBe('fixed_bill')
  })
})
