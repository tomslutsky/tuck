import { describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  getPensionOverview,
  getPortfolioOverview,
  uploadMaslekaXmls,
} from './index.ts'

const FICTIONAL_PENSION_XML = `<?xml version="1.0" encoding="utf-8"?>
<Mimshak>
  <YeshutYatzran>
    <KOD-MEZAHE-YATZRAN>510000001</KOD-MEZAHE-YATZRAN>
    <SHEM-YATZRAN>מגדל מקפת</SHEM-YATZRAN>
    <Mutzarim>
      <Mutzar>
        <SUG-MUTZAR>2</SUG-MUTZAR>
        <HeshbonotOPolisot>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>P-100</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>פנסיה מקיפה</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <STATUS-POLISA-O-CHESHBON>1</STATUS-POLISA-O-CHESHBON>
            <PirteiTaktziv>
              <BlockItrot><Yitrot><PerutYitrot><TOTAL-CHISACHON-MTZBR>200000</TOTAL-CHISACHON-MTZBR></PerutYitrot></Yitrot></BlockItrot>
            </PirteiTaktziv>
          </HeshbonOPolisa>
        </HeshbonotOPolisot>
      </Mutzar>
      <Mutzar>
        <SUG-MUTZAR>9</SUG-MUTZAR>
        <HeshbonotOPolisot>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>G-200</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>גמל להשקעה</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <STATUS-POLISA-O-CHESHBON>1</STATUS-POLISA-O-CHESHBON>
            <PirteiTaktziv>
              <BlockItrot><Yitrot><PerutYitrot><TOTAL-CHISACHON-MTZBR>50000</TOTAL-CHISACHON-MTZBR></PerutYitrot></Yitrot></BlockItrot>
            </PirteiTaktziv>
          </HeshbonOPolisa>
        </HeshbonotOPolisot>
      </Mutzar>
    </Mutzarim>
  </YeshutYatzran>
</Mimshak>`

describe('Pension (Masleka)', () => {
  it('ingests Masleka XMLs, computes wealth buckets, and deduplicates repeated imports', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const first = backend.runMutation(uploadMaslekaXmls, {
        files: [{ name: 'report1.xml', content: FICTIONAL_PENSION_XML }],
      })
      expect(first.inserted).toBe(2)
      expect(first.updated).toBe(0)
      expect(first.asOfDate).toBe('2026-04-01')

      const overview = backend.runQuery(getPensionOverview)
      expect(overview.accounts).toHaveLength(2)
      expect(overview.totals.retirement).toBe(200000)
      expect(overview.totals.accessible).toBe(50000)
      expect(overview.totals.total).toBe(250000)

      // Verify pension_accounts.last_batch_id stores raw_ingestion_batches.id (UUID), not masleka:<hash>
      const batchRow = backend.backendDb.sqlite
        .prepare(
          "SELECT id, batch_id, payload_kind FROM raw_ingestion_batches WHERE payload_kind = 'pension'",
        )
        .get() as { id: string; batch_id: string; payload_kind: string } | undefined
      expect(batchRow).toBeDefined()
      const acctRows = backend.backendDb.sqlite
        .prepare('SELECT last_batch_id FROM pension_accounts')
        .all() as Array<{ last_batch_id: string }>
      expect(acctRows).toHaveLength(2)
      for (const row of acctRows) {
        expect(row.last_batch_id).toBe(batchRow!.id)
        expect(row.last_batch_id).not.toContain('masleka:')
      }

      // Verify recentBatches in portfolio overview includes 'pension' payloadKind
      const recentBatches =
        backend.runQuery(getPortfolioOverview).recentBatches
      expect(recentBatches.some((b) => b.payloadKind === 'pension')).toBe(true)

      // Re-importing the exact same XML is idempotent
      const second = backend.runMutation(uploadMaslekaXmls, {
        files: [{ name: 'report1.xml', content: FICTIONAL_PENSION_XML }],
      })
      expect(second.inserted).toBe(0)
      expect(second.updated).toBe(0)
      expect(second.unchanged).toBe(2)

      // Importing an older snapshot never overwrites newer data
      const olderXml = FICTIONAL_PENSION_XML.replaceAll('20260401', '20260101').replace(
        '200000',
        '180000',
      )
      const older = backend.runMutation(uploadMaslekaXmls, {
        files: [{ name: 'old.xml', content: olderXml }],
      })
      expect(older.unchanged).toBe(2)
      expect(backend.runQuery(getPensionOverview).totals.retirement).toBe(
        200000,
      )
    } finally {
      backend.close()
    }
  })
})
