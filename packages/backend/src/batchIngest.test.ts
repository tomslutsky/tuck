import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MIGRATIONS_FOLDER,
  InMemoryBackendSecretStore,
  createLocalBackend,
  parseXlsxTable,
} from './index.ts'
import type { FamfinBatch } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

/** Builds a minimal uncompressed ZIP archive (store method 0) for XLSX tests. */
function buildStoredZip(files: Record<string, string>) {
  const localChunks: Array<Buffer> = []
  const centralChunks: Array<Buffer> = []
  let offset = 0

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8')
    const dataBuf = Buffer.from(content, 'utf8')

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed
    localHeader.writeUInt16LE(0, 6) // flags
    localHeader.writeUInt16LE(0, 8) // method = stored
    localHeader.writeUInt32LE(dataBuf.length, 18) // compressed size
    localHeader.writeUInt32LE(dataBuf.length, 22) // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localChunks.push(localHeader, nameBuf, dataBuf)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(0, 10) // method = stored
    centralHeader.writeUInt32LE(dataBuf.length, 20)
    centralHeader.writeUInt32LE(dataBuf.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt32LE(offset, 42)

    centralChunks.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + dataBuf.length
  }

  const centralDir = Buffer.concat(centralChunks)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(files).length, 8)
  eocd.writeUInt16LE(Object.keys(files).length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localChunks, centralDir, eocd])
}

describe('famfin.batch/v1 ingestion, relaxed provider slugs, and XLSX table extraction', () => {
  const openBackends: Array<LocalBackend> = []
  const tempDirs: Array<string> = []

  afterEach(() => {
    while (openBackends.length > 0) {
      openBackends.pop()?.close()
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-batch-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
    const backend = createLocalBackend({
      dbPath,
      migrationsFolder: DEFAULT_MIGRATIONS_FOLDER,
      secretStore: new InMemoryBackendSecretStore(),
    })
    openBackends.push(backend)
    const caller = backend.createCaller()
    return { backend, caller }
  }

  it('ingests bank/v1 with custom slug revolut and movement dedup strategy', async () => {
    const { caller } = setup()

    const bankBatch: FamfinBatch = {
      schema: 'famfin.batch/v1',
      kind: 'bank/v1',
      payload: {
        batchId: 'revolut-batch-001',
        source: {
          collector: 'revolut-csv-export',
          collectorVersion: '1.0.0',
          provider: 'revolut',
          mode: 'live',
          accountKind: 'bank',
          dedupStrategy: 'movement',
        },
        coverage: {
          startDate: '2026-12-01',
          scrapedAt: '2026-12-20T10:00:00.000Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: 'REV-EUR-001',
            currency: 'EUR',
            balance: 1250.5,
            balanceDate: '2026-12-20',
            txns: [
              {
                type: 'normal',
                identifier: 'REF-100',
                date: '2026-12-05',
                processedDate: '2026-12-05',
                originalAmount: -14.5,
                originalCurrency: 'EUR',
                chargedAmount: -14.5,
                chargedCurrency: 'EUR',
                description: 'Berlin Coffee Roasters',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'REF-100',
                date: '2026-12-06',
                processedDate: '2026-12-06',
                originalAmount: -22.0,
                originalCurrency: 'EUR',
                chargedAmount: -22.0,
                chargedCurrency: 'EUR',
                description: 'Berlin Coffee Roasters',
                status: 'completed',
              },
            ],
          },
        ],
      },
    }

    const receipt = await caller.sync.ingestBatch(bankBatch)
    expect(receipt).toEqual({
      kind: 'bank/v1',
      provider: 'revolut',
      status: 'ingested',
      inserted: 2,
      updated: 0,
      unchanged: 0,
    })

    // Query with custom provider slug works too
    const txns = await caller.ledger.listTransactions({ provider: 'revolut' })
    expect(txns).toHaveLength(2)

    // Replay with new batchId is idempotent under movement dedup
    const replay = await caller.sync.ingestBatch({
      ...bankBatch,
      payload: { ...bankBatch.payload, batchId: 'revolut-batch-002' },
    })
    expect(replay.status).toBe('ingested')
    expect(replay.inserted).toBe(0)
    expect(replay.unchanged).toBe(2)
  })

  it('ingests brokerage/v1, equity/v1, pension/v1, and market/v1 batches', async () => {
    const { caller } = setup()

    // 1. brokerage/v1
    const brokerageBatch: FamfinBatch = {
      schema: 'famfin.batch/v1',
      kind: 'brokerage/v1',
      payload: {
        provider: 'meitav',
        coverageStart: '2026-12-01',
        coverageEnd: '2026-12-20',
        fxRates: [
          {
            fromCurrency: 'USD',
            toCurrency: 'ILS',
            rate: 3.65,
            reportDate: '2026-12-20',
          },
        ],
        accounts: [
          {
            accountNumber: 'MT-998877',
            baseCurrency: 'ILS',
            navInBase: 55000,
            navDate: '2026-12-20',
            cashBalances: [
              {
                currency: 'ILS',
                endingCash: 5000,
                asOfDate: '2026-12-20',
              },
            ],
            positions: [
              {
                symbol: 'VWRA',
                currency: 'USD',
                quantity: 100,
                markPrice: 136.98,
                marketValue: 13698,
                costBasis: 12000,
                asOfDate: '2026-12-20',
              },
            ],
            activities: [
              {
                externalId: 'mt-act-1',
                activityType: 'buy',
                date: '2026-12-10',
                symbol: 'VWRA',
                quantity: 10,
                price: 135,
                amount: -1350,
                currency: 'USD',
                description: 'Buy 10 VWRA',
              },
            ],
          },
        ],
      },
    }
    const brokerageReceipt = await caller.sync.ingestBatch(brokerageBatch)
    expect(brokerageReceipt).toMatchObject({
      kind: 'brokerage/v1',
      provider: 'meitav',
      status: 'ingested',
    })
    expect(brokerageReceipt.inserted).toBeGreaterThanOrEqual(1)

    // 2. equity/v1
    const equityBatch: FamfinBatch = {
      schema: 'famfin.batch/v1',
      kind: 'equity/v1',
      payload: {
        provider: 'carta',
        coverageStart: '2026-01-01',
        coverageEnd: '2026-12-20',
        grants: [
          {
            grantId: 'RSU-2026-01',
            employerSymbol: 'ACME',
            grantType: 'rsu',
            grantDate: '2026-01-15',
            totalShares: 400,
            vestedShares: 100,
            unvestedShares: 300,
            soldShares: 0,
            section102LockupDate: '2028-01-15',
          },
        ],
        tranches: [
          {
            grantId: 'RSU-2026-01',
            vestDate: '2026-10-15',
            shares: 100,
            status: 'vested',
            fmvAtVest: 50,
            currency: 'USD',
          },
          {
            grantId: 'RSU-2026-01',
            vestDate: '2027-01-15',
            shares: 100,
            status: 'unvested',
          },
        ],
        activities: [],
      },
    }
    const equityReceipt = await caller.sync.ingestBatch(equityBatch)
    expect(equityReceipt).toMatchObject({
      kind: 'equity/v1',
      provider: 'carta',
      status: 'ingested',
    })
    expect(equityReceipt.inserted).toBeGreaterThanOrEqual(2)

    // 3. pension/v1
    const pensionBatch: FamfinBatch = {
      schema: 'famfin.batch/v1',
      kind: 'pension/v1',
      payload: {
        provider: 'altshuler',
        asOfDate: '2026-12-15',
        accounts: [
          {
            accountKey: 'altshuler:512:hishtalmut:POL-7788',
            providerCode: '512',
            providerName: 'אלטשולר שחם',
            productType: 'hishtalmut',
            wealthBucket: 'accessible',
            policyNumber: 'POL-7788',
            planName: 'קרן השתלמות כללי',
            status: 'active',
            asOfDate: '2026-12-15',
            joinDate: '2019-06-01',
            liquidityDate: '2025-06-01',
            balance: 145000,
            currency: 'ILS',
            tracks: [
              {
                name: 'מסלול כללי',
                balance: 145000,
                allocationPct: 100,
              },
            ],
          },
        ],
      },
    }
    const pensionReceipt = await caller.sync.ingestBatch(pensionBatch)
    expect(pensionReceipt).toEqual({
      kind: 'pension/v1',
      provider: 'altshuler',
      status: 'ingested',
      inserted: 1,
      updated: 0,
      unchanged: 0,
    })

    const pensionOverview = await caller.pension.getOverview()
    expect(pensionOverview.accounts).toHaveLength(1)
    expect(pensionOverview.accounts[0].balance).toBe(145000)

    // 4. market/v1
    const marketBatch: FamfinBatch = {
      schema: 'famfin.batch/v1',
      kind: 'market/v1',
      payload: {
        provider: 'manual-market',
        fxRates: [
          {
            fromCurrency: 'EUR',
            toCurrency: 'ILS',
            rate: 3.92,
            reportDate: '2026-12-20',
          },
        ],
        symbolPrices: [
          {
            symbol: 'ACME',
            price: 62.5,
            currency: 'USD',
            reportDate: '2026-12-20',
          },
        ],
      },
    }
    const marketReceipt = await caller.sync.ingestBatch(marketBatch)
    expect(marketReceipt).toEqual({
      kind: 'market/v1',
      provider: 'manual-market',
      status: 'ingested',
      inserted: 2,
      updated: 0,
      unchanged: 0,
    })
  })

  it('returns the famfin.batch/v1 JSON Schema via sync.getBatchJsonSchema', async () => {
    const { caller } = setup()
    const schema = await caller.sync.getBatchJsonSchema()
    expect(schema).toBeTruthy()
    expect(typeof schema).toBe('object')
    expect(JSON.stringify(schema)).toContain('famfin.batch/v1')
    expect(JSON.stringify(schema)).toContain('bank/v1')
    expect(JSON.stringify(schema)).toContain('market/v1')
  })

  it('extracts arbitrary XLSX tables via parseXlsxTable and sync.parseXlsxTable', async () => {
    const { caller } = setup()

    const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>Export Banner</t></si>
  <si><t>Date</t></si>
  <si><t>Description</t></si>
  <si><t>Amount</t></si>
  <si><t>Coffee Shop</t></si>
</sst>`

    const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c></row>
    <row r="2">
      <c r="A2" t="s"><v>1</v></c>
      <c r="B2" t="s"><v>2</v></c>
      <c r="C2" t="s"><v>3</v></c>
    </row>
    <row r="3">
      <c r="A3" t="inlineStr"><is><t>2026-12-10</t></is></c>
      <c r="B3" t="s"><v>4</v></c>
      <c r="C3"><v>-18.50</v></c>
    </row>
  </sheetData>
</worksheet>`

    const zipBuf = buildStoredZip({
      'xl/sharedStrings.xml': sharedStringsXml,
      'xl/worksheets/sheet1.xml': sheetXml,
    })
    const base64 = zipBuf.toString('base64')

    const direct = parseXlsxTable(base64, 1)
    expect(direct.headers).toEqual(['Date', 'Description', 'Amount'])
    expect(direct.rows).toEqual([
      {
        Date: '2026-12-10',
        Description: 'Coffee Shop',
        Amount: '-18.50',
      },
    ])

    const viaRouter = await caller.sync.parseXlsxTable({ base64, skipRows: 1 })
    expect(viaRouter).toEqual(direct)
  })

  it('persists accountKind="card" for custom card providers and classifies them as cards in cashflow and wealthTax', async () => {
    const { caller } = setup()

    await caller.sync.ingestBatch({
      schema: 'famfin.batch/v1',
      kind: 'bank/v1',
      payload: {
        batchId: 'custom-bank-001',
        source: {
          collector: 'custom-csv',
          collectorVersion: '1',
          provider: 'my_bank',
          mode: 'live',
          accountKind: 'bank',
          dedupStrategy: 'movement',
        },
        coverage: {
          startDate: '2026-11-01',
          scrapedAt: '2026-11-15T10:00:00.000Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: 'CHK-1',
            currency: 'ILS',
            balance: 30000,
            accountKind: 'bank',
            txns: [],
          },
        ],
      },
    })

    await caller.sync.ingestBatch({
      schema: 'famfin.batch/v1',
      kind: 'bank/v1',
      payload: {
        batchId: 'custom-card-001',
        source: {
          collector: 'custom-csv',
          collectorVersion: '1',
          provider: 'north_card',
          mode: 'live',
          accountKind: 'card',
          dedupStrategy: 'movement',
        },
        coverage: {
          startDate: '2026-11-01',
          scrapedAt: '2026-11-15T10:00:00.000Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: 'CARD-9999',
            currency: 'ILS',
            balance: -2500,
            accountKind: 'card',
            txns: [
              {
                type: 'normal',
                date: '2026-11-05',
                processedDate: '2026-11-05',
                originalAmount: -600,
                originalCurrency: 'ILS',
                chargedAmount: -600,
                chargedCurrency: 'ILS',
                description: 'Store Purchase',
                status: 'completed',
              },
              {
                type: 'normal',
                date: '2026-11-06',
                processedDate: '2026-11-06',
                originalAmount: 100,
                originalCurrency: 'ILS',
                chargedAmount: 100,
                chargedCurrency: 'ILS',
                description: 'Store Refund',
                status: 'completed',
              },
            ],
          },
        ],
      },
    })

    const accounts = await caller.ledger.listAccounts()
    const cardAcct = accounts.find((a) => a.provider === 'north_card')
    expect(cardAcct?.accountKind).toBe('card')

    const cf = await caller.cashflow.getMonthlyCashFlow({ month: '2026-11' })
    // Checking balance excludes custom card balance; negative card balance acts as open card obligation
    expect(cf.forwardCash.checkingBalance).toBe(30000)
    expect(cf.forwardCash.upcomingCardDebitsTotal).toBe(2500)
    expect(cf.forwardCash.upcomingCardDebitsSource).toBe('open_card_balance')
    // Positive credit on custom card nets against spending instead of inflating income
    expect(cf.income.actual).toBe(0)
    expect(cf.spending.operating).toBe(500)

    const wealth = await caller.planning.getNetWealth({
      asOfDate: '2026-11-15',
    })
    expect(wealth.bank.checkingGrossIls).toBe(30000)
    expect(wealth.bank.upcomingCardDebitsIls).toBe(2500)
    expect(wealth.bank.netCheckingIls).toBe(27500)
  })
})
