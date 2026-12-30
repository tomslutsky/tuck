import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createLocalBackend } from './index.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

function makeBankPayload(
  provider: 'hapoalim' | 'leumi',
  batchId: string,
  txns: Array<{ identifier: string; date: string; amount: number; description: string }>,
): RawIngestionPayload {
  return {
    batchId,
    source: {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider,
      mode: 'fixture',
    },
    coverage: {
      startDate: '2026-12-01',
      scrapedAt: '2026-12-20T10:00:00.000Z',
      combineInstallments: false,
    },
    accounts: [
      {
        accountNumber: provider === 'hapoalim' ? '12-345-67890' : '99-888-77777',
        currency: 'ILS',
        balance: 30000,
        balanceDate: '2026-12-20',
        txns: txns.map((t) => ({
          type: 'normal',
          identifier: t.identifier,
          date: t.date,
          processedDate: t.date,
          originalAmount: t.amount,
          originalCurrency: 'ILS',
          chargedAmount: t.amount,
          chargedCurrency: 'ILS',
          description: t.description,
          status: 'completed',
        })),
      },
    ],
  }
}

const SAMPLE_IBKR_XML = `
<FlexQueryResponse queryName="Test" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U1234567" fromDate="2026-12-01" toDate="2026-12-20" period="Last30CalendarDays" whenGenerated="2026-12-20;100000">
      <AccountInformation accountId="U1234567" currency="USD" />
      <EquitySummaryInBase>
        <EquitySummaryByReportDateInBase accountId="U1234567" reportDate="2026-12-20" total="15250.75" />
      </EquitySummaryInBase>
      <CashReport>
        <CashReportCurrency accountId="U1234567" currency="USD" endingCash="2500.50" endingSettledCash="2500.50" reportDate="2026-12-20" />
      </CashReport>
      <OpenPositions>
        <OpenPosition accountId="U1234567" symbol="VWRA" isin="IE00BK5BQT80" assetCategory="STK" description="VANGUARD FTSE ALL-WORLD" currency="USD" position="100" markPrice="127.5025" positionValue="12750.25" costBasisMoney="11000.00" fifoPnlUnrealized="1750.25" reportDate="2026-12-20" />
      </OpenPositions>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>
`

describe('Data source & batch removal', () => {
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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-sources-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
    const backend = createLocalBackend({ dbPath })
    openBackends.push(backend)
    return { backend, caller: backend.createCaller() }
  }

  it('lists and removes bank, brokerage, equity, and pension sources without touching other providers', async () => {
    const { caller } = setup()

    // Ingest 2 bank providers
    await caller.sync.ingestBankBatch(
      makeBankPayload('hapoalim', 'hp-batch-001', [
        { identifier: 'hp-tx-1', date: '2026-12-05', amount: -100, description: 'חנות א' },
        { identifier: 'hp-tx-2', date: '2026-12-06', amount: -200, description: 'חנות ב' },
      ]),
    )
    await caller.sync.ingestBankBatch(
      makeBankPayload('leumi', 'lm-batch-001', [
        { identifier: 'lm-tx-1', date: '2026-12-07', amount: -300, description: 'חנות ג' },
      ]),
    )

    // Ingest IBKR brokerage
    await caller.investments.uploadInvestmentExport({
      provider: 'ibkr',
      format: 'xml',
      content: SAMPLE_IBKR_XML,
      mode: 'fixture',
    })

    // Ingest Schwab equity grant with tranche
    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'G-RSU-1',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 100,
      vestedShares: 50,
      unvestedShares: 50,
      soldShares: 0,
      tranches: [
        {
          grantId: 'G-RSU-1',
          vestDate: '2026-06-01',
          shares: 50,
          status: 'vested',
        },
      ],
    })

    // Ingest Masleka pension via famfin.batch/v1
    await caller.sync.ingestBatch({
      schema: 'famfin.batch/v1',
      kind: 'pension/v1',
      payload: {
        provider: 'masleka',
        asOfDate: '2026-12-15',
        accounts: [
          {
            accountKey: 'masleka:510001:POL-1',
            providerCode: '510001',
            providerName: 'מגדל',
            productType: 'pension',
            wealthBucket: 'retirement',
            policyNumber: 'POL-1',
            planName: 'מגדל מקפת',
            status: 'active',
            asOfDate: '2026-12-15',
            balance: 150000,
            currency: 'ILS',
            tracks: [],
          },
        ],
      },
    })

    const initialSources = await caller.sources.list()
    expect(initialSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'hapoalim',
          kind: 'bank',
          accountCount: 1,
          recordCount: 2,
          batchCount: 1,
        }),
        expect.objectContaining({
          provider: 'leumi',
          kind: 'bank',
          accountCount: 1,
          recordCount: 1,
          batchCount: 1,
        }),
        expect.objectContaining({
          provider: 'ibkr',
          kind: 'brokerage',
          accountCount: 1,
          recordCount: 2,
          batchCount: 1,
        }),
        expect.objectContaining({
          provider: 'schwab',
          kind: 'equity',
          recordCount: 1,
        }),
        expect.objectContaining({
          provider: 'masleka',
          kind: 'pension',
          accountCount: 1,
          batchCount: 1,
        }),
      ]),
    )

    // Remove hapoalim only — leumi must remain intact
    const removedBank = await caller.sources.removeSource({
      provider: 'hapoalim',
      kind: 'bank',
    })
    expect(removedBank).toEqual({
      deletedAccounts: 1,
      deletedRecords: 2,
      deletedBatches: 1,
    })

    const remainingAccounts = await caller.ledger.listAccounts()
    expect(remainingAccounts).toHaveLength(1)
    expect(remainingAccounts[0]?.provider).toBe('leumi')

    // Remove IBKR brokerage
    const removedBrokerage = await caller.sources.removeSource({
      provider: 'ibkr',
      kind: 'brokerage',
    })
    expect(removedBrokerage).toEqual({
      deletedAccounts: 1,
      deletedRecords: 2,
      deletedBatches: 1,
    })

    // Remove Schwab equity
    const removedEquity = await caller.sources.removeSource({
      provider: 'schwab',
      kind: 'equity',
    })
    expect(removedEquity.deletedRecords).toBe(1)

    // Remove Masleka pension
    const removedPension = await caller.sources.removeSource({
      provider: 'masleka',
      kind: 'pension',
    })
    expect(removedPension).toEqual({
      deletedAccounts: 1,
      deletedRecords: 0,
      deletedBatches: 1,
    })

    const portfolioAfter = await caller.investments.getPortfolioOverview()
    expect(portfolioAfter.brokerageAccounts).toHaveLength(0)
    expect(portfolioAfter.equityGrants).toHaveLength(0)

    const pensionAfter = await caller.pension.getOverview()
    expect(pensionAfter.accounts).toHaveLength(0)

    // Only leumi remains
    const finalSources = await caller.sources.list()
    expect(finalSources).toHaveLength(1)
    expect(finalSources[0]?.provider).toBe('leumi')
  })

  it('undoes a single ingestion batch without deleting earlier transactions', async () => {
    const { caller } = setup()

    const batch1 = await caller.sync.ingestBankBatch(
      makeBankPayload('hapoalim', 'hp-batch-1', [
        { identifier: 'tx-old', date: '2026-12-01', amount: -50, description: 'קנייה ישנה' },
      ]),
    )
    const batch2 = await caller.sync.ingestBankBatch(
      makeBankPayload('hapoalim', 'hp-batch-2', [
        { identifier: 'tx-old', date: '2026-12-01', amount: -50, description: 'קנייה ישנה' },
        { identifier: 'tx-new', date: '2026-12-15', amount: -999, description: 'קנייה שגויה' },
      ]),
    )

    expect(await caller.ledger.listTransactions({})).toHaveLength(2)

    // Delete batch 2 — only tx-new should be removed; tx-old and the account remain.
    const undone2 = await caller.sources.deleteBatch({
      batchRowId: batch2.batchRowId,
    })
    expect(undone2).toEqual({
      deletedRecords: 1,
      provider: 'hapoalim',
      payloadKind: 'bank',
    })

    const txnsAfterBatch2 = await caller.ledger.listTransactions({})
    expect(txnsAfterBatch2).toHaveLength(1)
    expect(txnsAfterBatch2[0]?.description).toBe('קנייה ישנה')
    expect(await caller.ledger.listAccounts()).toHaveLength(1)

    // Delete batch 1 — tx-old is removed, and the account with 0 remaining txns is also cleaned up.
    const undone1 = await caller.sources.deleteBatch({
      batchRowId: batch1.batchRowId,
    })
    expect(undone1.deletedRecords).toBe(1)
    expect(await caller.ledger.listTransactions({})).toHaveLength(0)

    // Deleting a non-existent batch throws
    await expect(
      caller.sources.deleteBatch({ batchRowId: 'non-existent-id' }),
    ).rejects.toThrow()
  })
})
