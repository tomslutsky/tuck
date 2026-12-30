import { afterEach, describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  getCardSettlementDiscrepancies,
  matchBankCardSettlement,
} from './index.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

describe('Credit card settlement discrepancy detection', () => {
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

  it('matches Israeli card settlement descriptions and ignores non-card merchants like Max Stock', () => {
    expect(
      matchBankCardSettlement({
        description: 'חיוב כרטיס אשראי מקס איט',
        resolvedCategory: 'העברות וסליקת אשראי',
      }),
    ).toEqual({ matched: true, issuer: 'max' })

    expect(
      matchBankCardSettlement({
        description: 'ישראכרט בע"מ',
        resolvedCategory: 'העברות וסליקת אשראי',
      }),
    ).toEqual({ matched: true, issuer: 'isracard' })

    expect(
      matchBankCardSettlement({
        description: 'כרטיסי אשראי לישראל - כאל',
        resolvedCategory: 'העברות וסליקת אשראי',
      }),
    ).toEqual({ matched: true, issuer: 'visaCal' })

    expect(
      matchBankCardSettlement({
        description: 'אמריקן אקספרס',
        resolvedCategory: 'העברות וסליקת אשראי',
      }),
    ).toEqual({ matched: true, issuer: 'amex' })

    // Max Stock retail store should NOT be treated as a Max credit card settlement
    expect(
      matchBankCardSettlement({
        description: 'מקס סטוק תל אביב',
        resolvedCategory: 'קניות ובית',
      }),
    ).toEqual({ matched: false })

    // Internal bank transfer without card keywords should NOT match
    expect(
      matchBankCardSettlement({
        description: 'העברה עצמית לחיסכון',
        resolvedCategory: 'העברות וסליקת אשראי',
      }),
    ).toEqual({ matched: false })
  })

  it('reports no discrepancy when bank Max debit matches connected Max card processedDate charges', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const bankBatch: RawIngestionPayload = {
      batchId: 'recon-balanced-bank-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-100001',
          currency: 'ILS',
          balance: 25_000,
          accountKind: 'bank',
          txns: [
            {
              type: 'normal',
              identifier: 'bank-max-dec',
              date: '2026-12-10',
              processedDate: '2026-12-10',
              originalAmount: -5_000,
              originalCurrency: 'ILS',
              chargedAmount: -5_000,
              description: 'חיוב כרטיס אשראי מקס איט',
              status: 'completed',
            },
          ],
        },
      ],
    }

    const cardBatch: RawIngestionPayload = {
      batchId: 'recon-balanced-max-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '4580-1111',
          currency: 'ILS',
          accountKind: 'card',
          txns: [
            // Purchase in November, billed (processedDate) on Dec 10
            {
              type: 'normal',
              identifier: 'max-1',
              date: '2026-11-18',
              processedDate: '2026-12-10',
              originalAmount: -3_200,
              originalCurrency: 'ILS',
              chargedAmount: -3_200,
              description: 'שופרסל דיל',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'max-2',
              date: '2026-12-03',
              processedDate: '2026-12-10',
              originalAmount: -1_800,
              originalCurrency: 'ILS',
              chargedAmount: -1_800,
              description: 'חברת החשמל',
              status: 'completed',
            },
          ],
        },
      ],
    }

    await caller.sync.ingestBankBatch(bankBatch)
    await caller.sync.ingestBankBatch(cardBatch)

    const result = await caller.cashflow.getCardDiscrepancies({
      month: '2026-12',
    })

    expect(result.hasDiscrepancy).toBe(false)
    expect(result.windowLabel).toBe('2026-12')
    expect(result.bankCardDebitsIls).toBe(5_000)
    expect(result.knownCardSpendIls).toBe(5_000)
    expect(result.unmatchedGapIls).toBe(0)
    expect(result.missingIssuers).toEqual([])
    expect(result.bankSettlementCount).toBe(1)
  })

  it('detects missing spouse card on the same issuer (two Max debits, one Max card connected)', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'recon-spouse-bank-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'leumi',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '10-200-300001',
          currency: 'ILS',
          accountKind: 'bank',
          txns: [
            {
              type: 'normal',
              identifier: 'max-card-a',
              date: '2026-12-10',
              processedDate: '2026-12-10',
              originalAmount: -5_000,
              originalCurrency: 'ILS',
              chargedAmount: -5_000,
              description: 'חיוב כרטיס אשראי מקס איט 1111',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'max-card-b',
              date: '2026-12-10',
              processedDate: '2026-12-10',
              originalAmount: -3_800,
              originalCurrency: 'ILS',
              chargedAmount: -3_800,
              description: 'חיוב כרטיס אשראי מקס איט 2222',
              status: 'completed',
            },
          ],
        },
      ],
    })

    await caller.sync.ingestBankBatch({
      batchId: 'recon-spouse-max-1',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '4580-1111',
          currency: 'ILS',
          accountKind: 'card',
          txns: [
            {
              type: 'normal',
              identifier: 'max-item-1',
              date: '2026-11-25',
              processedDate: '2026-12-10',
              originalAmount: -5_000,
              originalCurrency: 'ILS',
              chargedAmount: -5_000,
              description: 'איקאה',
              status: 'completed',
            },
          ],
        },
      ],
    })

    const result = await caller.cashflow.getCardDiscrepancies({
      month: '2026-12',
    })

    expect(result.hasDiscrepancy).toBe(true)
    expect(result.bankCardDebitsIls).toBe(8_800)
    expect(result.knownCardSpendIls).toBe(5_000)
    expect(result.unmatchedGapIls).toBe(3_800)
    expect(result.bankSettlementCount).toBe(2)
    expect(result.missingIssuers).toEqual([
      {
        issuer: 'max',
        issuerLabel: 'מקס',
        bankDebitsIls: 8_800,
        knownCardSpendIls: 5_000,
        gapIls: 3_800,
        connectedCardAccountCount: 1,
        debitCount: 2,
      },
    ])
  })

  it('detects a completely missing issuer with zero connected card accounts', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    await caller.sync.ingestBankBatch({
      batchId: 'recon-missing-issuer-bank',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-11-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-100002',
          currency: 'ILS',
          accountKind: 'bank',
          txns: [
            {
              type: 'normal',
              identifier: 'isracard-dec',
              date: '2026-12-02',
              processedDate: '2026-12-02',
              originalAmount: -2_400,
              originalCurrency: 'ILS',
              chargedAmount: -2_400,
              description: 'ישראכרט חיוב חודשי',
              status: 'completed',
            },
          ],
        },
      ],
    })

    const result = backend.runQuery(getCardSettlementDiscrepancies, {
      nowIso: '2026-12-20',
    })

    expect(result.hasDiscrepancy).toBe(true)
    expect(result.windowLabel).toBe('60 ימים אחרונים')
    expect(result.bankCardDebitsIls).toBe(2_400)
    expect(result.knownCardSpendIls).toBe(0)
    expect(result.unmatchedGapIls).toBe(2_400)
    expect(result.missingIssuers).toEqual([
      {
        issuer: 'isracard',
        issuerLabel: 'ישראכרט',
        bankDebitsIls: 2_400,
        knownCardSpendIls: 0,
        gapIls: 2_400,
        connectedCardAccountCount: 0,
        debitCount: 1,
      },
    ])
  })

  it('ignores small rounding or FX tolerances below ₪300 or below 10%', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    // Case A: Gap = ₪250 (12.5% of ₪2,000, but < ₪300)
    await caller.sync.ingestBankBatch({
      batchId: 'recon-tol-a-bank',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-10-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-100003',
          currency: 'ILS',
          accountKind: 'bank',
          txns: [
            {
              type: 'normal',
              identifier: 'max-nov',
              date: '2026-11-10',
              processedDate: '2026-11-10',
              originalAmount: -2_000,
              originalCurrency: 'ILS',
              chargedAmount: -2_000,
              description: 'חיוב אשראי מקס איט',
              status: 'completed',
            },
            // Case B in Dec: Gap = ₪500 (4.8% of ₪10,500, >= ₪300 but < 10%)
            {
              type: 'normal',
              identifier: 'max-dec',
              date: '2026-12-10',
              processedDate: '2026-12-10',
              originalAmount: -10_500,
              originalCurrency: 'ILS',
              chargedAmount: -10_500,
              description: 'חיוב אשראי מקס איט',
              status: 'completed',
            },
          ],
        },
      ],
    })

    await caller.sync.ingestBankBatch({
      batchId: 'recon-tol-max',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'max',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-10-01',
        scrapedAt: '2026-12-20T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '4580-3333',
          currency: 'ILS',
          accountKind: 'card',
          txns: [
            {
              type: 'normal',
              identifier: 'max-nov-item',
              date: '2026-10-20',
              processedDate: '2026-11-10',
              originalAmount: -1_750,
              originalCurrency: 'ILS',
              chargedAmount: -1_750,
              description: 'רמי לוי',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'max-dec-item',
              date: '2026-11-25',
              processedDate: '2026-12-10',
              originalAmount: -10_000,
              originalCurrency: 'ILS',
              chargedAmount: -10_000,
              description: 'טיסה',
              status: 'completed',
            },
          ],
        },
      ],
    })

    const novResult = await caller.cashflow.getCardDiscrepancies({
      month: '2026-11',
    })
    expect(novResult.hasDiscrepancy).toBe(false)
    expect(novResult.unmatchedGapIls).toBe(250)
    expect(novResult.missingIssuers).toEqual([])

    const decResult = await caller.cashflow.getCardDiscrepancies({
      month: '2026-12',
    })
    expect(decResult.hasDiscrepancy).toBe(false)
    expect(decResult.unmatchedGapIls).toBe(500)
    expect(decResult.missingIssuers).toEqual([])
  })
})
