import { afterEach, describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  getPortfolioOverview,
  ingestSchwabCollection,
  uploadInvestmentExport,
} from './index.ts'
import type { SchwabCollectionFile } from '@famfin/shared'

const schedule = (dates: Array<string>): SchwabCollectionFile => ({
  kind: 'vesting',
  format: 'json',
  content: JSON.stringify(
    dates.map((date) => ({
      'Award ID': 'test-7',
      'Award Type': 'RSU',
      'Award Date': '02/01/2025',
      Symbol: 'EXAMPLE',
      'Vesting Date': date,
      'Vesting Quantity': '20',
    })),
  ),
})
const awards: SchwabCollectionFile = {
  kind: 'awards',
  format: 'csv',
  content:
    'Example awards\nAward ID,Symbol,Award Date,Award Quantity,Unvested Shares\ntest-7,EXAMPLE,02/01/2025,40,40',
}
const vest = (date: string): SchwabCollectionFile => ({
  kind: 'history',
  format: 'json',
  content: JSON.stringify({
    Transactions: [
      {
        Date: date,
        Action: 'Lapse',
        Symbol: 'EXAMPLE',
        Quantity: 20,
        'Award ID': 'test-7',
        SharesWithheld: 4,
      },
    ],
  }),
})

describe('Schwab EAC ingestion', () => {
  const backends: Array<ReturnType<typeof createLocalBackend>> = []
  function setup() {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    backends.push(backend)
    const ingest = (...files: Array<SchwabCollectionFile>) =>
      backend.runMutation(ingestSchwabCollection, { files })
    const grants = () => backend.runQuery(getPortfolioOverview).equityGrants
    return { backend, ingest, grants }
  }
  afterEach(() => {
    for (const backend of backends.splice(0)) backend.close()
  })

  it('merges award and schedule, deduplicates retries and retains original file references', () => {
    const { backend, ingest, grants } = setup()
    const file = schedule(['03/01/2027', '06/01/2027'])
    expect(ingest(file, awards)).toEqual({
      grantCount: 1,
      vestingCount: 2,
      skippedKinds: [],
    })
    ingest(awards, file)
    expect(grants()).toHaveLength(1)
    expect(grants()[0]).toMatchObject({
      grantId: 'test-7',
      grantDate: '2025-02-01',
      totalShares: 40,
      unvestedShares: 40,
      vestedShares: 0,
    })
    expect(grants()[0].tranches).toHaveLength(2)
    expect(
      backend.backendDb.sqlite
        .prepare(
          'select count(distinct raw_blob_path) as n from raw_ingestion_batches',
        )
        .get(),
    ).toEqual({ n: 2 })
  })

  it('moves scheduled into vested once, retaining other dates across manual and collector imports', () => {
    const { backend, ingest, grants } = setup()
    ingest(schedule(['03/01/2027', '06/01/2027']))
    const history = vest('03/01/2027')
    ingest(history)
    backend.runMutation(uploadInvestmentExport, {
      provider: 'schwab',
      format: history.format,
      content: history.content,
    })
    ingest(schedule(['03/01/2027']))
    expect(grants()[0]).toMatchObject({
      totalShares: 40,
      vestedShares: 16,
      unvestedShares: 20,
    })
    expect(grants()[0].tranches).toHaveLength(2)
    expect(
      grants()[0].tranches.find((t) => t.vestDate === '2027-03-01'),
    ).toMatchObject({ status: 'vested', shares: 20, netSharesDelivered: 16 })
    ingest(vest('06/01/2027'))
    expect(grants()[0]).toMatchObject({
      totalShares: 40,
      vestedShares: 32,
      unvestedShares: 0,
    })
  })

  it('rejects unknown exports without empty batches and reports partial support', () => {
    const { ingest, grants } = setup()
    const bad = { ...awards, content: 'private unrecognized report' }
    expect(() => ingest(bad)).toThrow('No supported Schwab EAC reports')
    expect(grants()).toHaveLength(0)
    expect(ingest(bad, schedule(['03/01/2027'])).skippedKinds).toEqual([
      'awards',
    ])
  })
})
