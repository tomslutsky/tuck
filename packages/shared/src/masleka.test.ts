import { describe, expect, it } from 'vitest'
import { parseMaslekaXml } from './masleka.ts'

const FICTIONAL_MASLEKA_XML = `<?xml version="1.0" encoding="utf-8"?>
<Mimshak>
  <KoteretKovetz>
    <SUG-MIMSHAK>2</SUG-MIMSHAK>
  </KoteretKovetz>
  <YeshutYatzran>
    <KOD-MEZAHE-YATZRAN>510000001</KOD-MEZAHE-YATZRAN>
    <SHEM-YATZRAN>מגדל מקפת קרנות פנסיה</SHEM-YATZRAN>
    <Mutzarim>
      <Mutzar>
        <SUG-MUTZAR>2</SUG-MUTZAR>
        <HeshbonotOPolisot>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>PENS-1001</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>מגדל מקפת אישית</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <TAARICH-HITZTARFUT-MUTZAR>20190101</TAARICH-HITZTARFUT-MUTZAR>
            <STATUS-POLISA-O-CHESHBON>1</STATUS-POLISA-O-CHESHBON>
            <Tsua>
              <SHEUR-TSUA-NETO>4.25</SHEUR-TSUA-NETO>
            </Tsua>
            <YitraLefiGilPrisha>
              <TOTAL-CHISACHON-MITZTABER-TZAFUY>2450000</TOTAL-CHISACHON-MITZTABER-TZAFUY>
              <KITZVAT-HODSHIT-TZFUYA>12300</KITZVAT-HODSHIT-TZFUYA>
            </YitraLefiGilPrisha>
            <PirteiTaktziv>
              <PerutMasluleiHashkaa>
                <SHEM-MASLUL-HASHKAA>מניות S&amp;P 500</SHEM-MASLUL-HASHKAA>
                <ACHUZ-HAFKADA-LEHASHKAA>100</ACHUZ-HAFKADA-LEHASHKAA>
                <SCHUM-TZVIRA-BAMASLUL>150000</SCHUM-TZVIRA-BAMASLUL>
                <SHEUR-DMEI-NIHUL-HAFKADA>1.0</SHEUR-DMEI-NIHUL-HAFKADA>
                <SHEUR-DMEI-NIHUL-HISACHON>0.15</SHEUR-DMEI-NIHUL-HISACHON>
              </PerutMasluleiHashkaa>
              <BlockItrot>
                <Yitrot>
                  <PerutYitrot>
                    <TOTAL-CHISACHON-MTZBR>100000</TOTAL-CHISACHON-MTZBR>
                  </PerutYitrot>
                  <PerutYitrot>
                    <TOTAL-CHISACHON-MTZBR>50000</TOTAL-CHISACHON-MTZBR>
                  </PerutYitrot>
                </Yitrot>
              </BlockItrot>
            </PirteiTaktziv>
          </HeshbonOPolisa>
        </HeshbonotOPolisot>
      </Mutzar>
      <Mutzar>
        <SUG-MUTZAR>4</SUG-MUTZAR>
        <HeshbonotOPolisot>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>KH-2001</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>קרן השתלמות כללית</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <TAARICH-HITZTARFUT-MUTZAR>20230615</TAARICH-HITZTARFUT-MUTZAR>
            <STATUS-POLISA-O-CHESHBON>1</STATUS-POLISA-O-CHESHBON>
            <PirteiTaktziv>
              <PerutMasluleiHashkaa>
                <SHEM-MASLUL-HASHKAA>עוקב מדד S&amp;P 500</SHEM-MASLUL-HASHKAA>
                <SCHUM-TZVIRA-BAMASLUL>82000</SCHUM-TZVIRA-BAMASLUL>
                <SHEUR-DMEI-NIHUL-HISACHON>0.4</SHEUR-DMEI-NIHUL-HISACHON>
              </PerutMasluleiHashkaa>
              <BlockItrot>
                <Yitrot>
                  <PerutYitrot>
                    <TOTAL-CHISACHON-MTZBR>82000</TOTAL-CHISACHON-MTZBR>
                  </PerutYitrot>
                </Yitrot>
              </BlockItrot>
            </PirteiTaktziv>
          </HeshbonOPolisa>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>KH-2002</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>קרן השתלמות ותיקה</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <TAARICH-HITZTARFUT-MUTZAR>20180301</TAARICH-HITZTARFUT-MUTZAR>
            <STATUS-POLISA-O-CHESHBON>2</STATUS-POLISA-O-CHESHBON>
            <PirteiTaktziv>
              <PerutMasluleiHashkaa>
                <SHEM-MASLUL-HASHKAA>כללי</SHEM-MASLUL-HASHKAA>
                <SCHUM-TZVIRA-BAMASLUL>45000</SCHUM-TZVIRA-BAMASLUL>
                <SHEUR-DMEI-NIHUL-HISACHON>0.5</SHEUR-DMEI-NIHUL-HISACHON>
              </PerutMasluleiHashkaa>
            </PirteiTaktziv>
          </HeshbonOPolisa>
        </HeshbonotOPolisot>
      </Mutzar>
      <Mutzar>
        <SUG-MUTZAR>9</SUG-MUTZAR>
        <HeshbonotOPolisot>
          <HeshbonOPolisa>
            <MISPAR-POLISA-O-HESHBON>GLH-3001</MISPAR-POLISA-O-HESHBON>
            <SHEM-TOCHNIT>גמל להשקעה</SHEM-TOCHNIT>
            <TAARICH-NECHONUT>20260401</TAARICH-NECHONUT>
            <TAARICH-HITZTARFUT-MUTZAR>20240110</TAARICH-HITZTARFUT-MUTZAR>
            <STATUS-POLISA-O-CHESHBON>1</STATUS-POLISA-O-CHESHBON>
            <PirteiTaktziv>
              <PerutMasluleiHashkaa>
                <SHEM-MASLUL-HASHKAA>מניות</SHEM-MASLUL-HASHKAA>
                <SCHUM-TZVIRA-BAMASLUL>30000</SCHUM-TZVIRA-BAMASLUL>
                <SHEUR-DMEI-NIHUL-HISACHON>0.6</SHEUR-DMEI-NIHUL-HISACHON>
              </PerutMasluleiHashkaa>
            </PirteiTaktziv>
          </HeshbonOPolisa>
        </HeshbonotOPolisot>
      </Mutzar>
    </Mutzarim>
  </YeshutYatzran>
</Mimshak>`

describe('parseMaslekaXml', () => {
  it('parses pension, liquid & locked hishtalmut, and gemel lehashkaa into the right wealth buckets', () => {
    const result = parseMaslekaXml(FICTIONAL_MASLEKA_XML, '2026-04-06')
    expect(result.asOfDate).toBe('2026-04-01')
    expect(result.accounts).toHaveLength(4)

    const pension = result.accounts.find((a) => a.policyNumber === 'PENS-1001')!
    expect(pension.productType).toBe('pension')
    expect(pension.wealthBucket).toBe('retirement')
    expect(pension.status).toBe('active')
    expect(pension.balance).toBe(150000)
    expect(pension.feeDepositPct).toBe(1)
    expect(pension.feeAccumulationPct).toBe(0.15)
    expect(pension.ytdReturnPct).toBe(4.25)
    expect(pension.expectedMonthlyPension).toBe(12300)
    expect(pension.tracks[0]?.name).toBe('מניות S&P 500')

    const lockedKh = result.accounts.find((a) => a.policyNumber === 'KH-2001')!
    expect(lockedKh.productType).toBe('hishtalmut')
    expect(lockedKh.wealthBucket).toBe('locked_medium_term')
    expect(lockedKh.liquidityDate).toBe('2029-06-15')
    expect(lockedKh.balance).toBe(82000)

    const liquidKh = result.accounts.find((a) => a.policyNumber === 'KH-2002')!
    expect(liquidKh.productType).toBe('hishtalmut')
    expect(liquidKh.wealthBucket).toBe('accessible')
    expect(liquidKh.status).toBe('inactive')
    expect(liquidKh.liquidityDate).toBe('2024-03-01')
    expect(liquidKh.balance).toBe(45000)

    const glh = result.accounts.find((a) => a.policyNumber === 'GLH-3001')!
    expect(glh.productType).toBe('gemel_lehashkaa')
    expect(glh.wealthBucket).toBe('accessible')
    expect(glh.balance).toBe(30000)
  })

  it('rejects non-Mimshak XML', () => {
    expect(() => parseMaslekaXml('<FlexQueryResponse/>')).toThrow()
  })
})
