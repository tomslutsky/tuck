import { describe, expect, it } from 'vitest'
import { parseIbkrFlexXml, parseSchwabEacExport } from './investments.ts'

const FICTIONAL_IBKR_FLEX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<FlexQueryResponse queryName="FamFinDaily" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U0001234" fromDate="20261101" toDate="20261224" whenGenerated="20261224;200000">
      <AccountInformation accountId="U0001234" currency="USD" />
      <EquitySummaryInBase>
        <EquitySummaryByReportDateInBase reportDate="20261223" total="24800.50" />
        <EquitySummaryByReportDateInBase reportDate="20261224" total="25120.75" />
      </EquitySummaryInBase>
      <CashReport>
        <CashReportCurrency currency="BASE_SUMMARY" endingCash="2300.75" endingSettledCash="2300.75" toDate="20261224" />
        <CashReportCurrency currency="USD" endingCash="1500.00" endingSettledCash="1450.00" dividends="25.00" toDate="20261224" />
        <CashReportCurrency currency="ILS" endingCash="2900.00" endingSettledCash="2900.00" toDate="20261224" />
      </CashReport>
      <OpenPositions>
        <OpenPosition levelOfDetail="SUMMARY" assetCategory="STK" symbol="VWRA" isin="IE00BK5BQT80" description="VANGUARD FTSE ALL-WORLD" currency="USD" position="180" multiplier="1" markPrice="126.78" positionValue="22820.40" costBasisMoney="19800.00" fifoPnlUnrealized="3020.40" reportDate="20261224" />
        <OpenPosition levelOfDetail="LOT" assetCategory="STK" symbol="VWRA" isin="IE00BK5BQT80" currency="USD" position="100" multiplier="1" markPrice="126.78" positionValue="12678.00" costBasisMoney="10800.00" reportDate="20261224" />
      </OpenPositions>
      <Trades>
        <Trade levelOfDetail="EXECUTION" assetCategory="STK" symbol="VWRA" description="VANGUARD FTSE ALL-WORLD" currency="USD" buySell="BUY" quantity="20" tradePrice="125.00" proceeds="-2500.00" ibCommission="-2.10" tradeDate="20261215" settleDateTarget="20261217" tradeID="TR-9001" fxRateToBase="1" />
        <Trade levelOfDetail="EXECUTION" assetCategory="CASH" symbol="USD.ILS" currency="ILS" buySell="SELL" quantity="-1000" tradePrice="3.62" proceeds="3620.00" ibCommission="-2.00" tradeDate="20261210" tradeID="FX-9002" />
      </Trades>
      <CashTransactions>
        <CashTransaction levelOfDetail="DETAIL" type="Dividends" symbol="ACME" description="ACME CORP CASH DIVIDEND" currency="USD" amount="100.00" dateTime="20261220;093000" transactionID="CT-5001" fxRateToBase="1" />
        <CashTransaction levelOfDetail="DETAIL" type="Withholding Tax" symbol="ACME" description="ACME CORP US TAX" currency="USD" amount="-25.00" dateTime="20261220;093000" transactionID="CT-5002" fxRateToBase="1" />
      </CashTransactions>
      <ConversionRates>
        <ConversionRate reportDate="20261224" fromCurrency="ILS" toCurrency="USD" rate="0.2762" />
      </ConversionRates>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

const FICTIONAL_SCHWAB_JSON = JSON.stringify({
  Transactions: [
    {
      Date: '11/15/2026',
      Action: 'Lapse',
      Symbol: 'ACME',
      Description: 'Restricted Stock Unit Vesting',
      Quantity: '40',
      Price: '$110.00',
      Amount: '$4,400.00',
      TransactionDetails: [
        {
          Details: {
            AwardId: 'RSU-2024-01',
            AwardDate: '11/15/2024',
            SharesWithheld: '14',
            Taxes: '$1,540.00',
            VestFairMarketValue: '$110.00',
          },
        },
      ],
    },
    {
      Date: '11/30/2026',
      Action: 'ESPP Purchase',
      Symbol: 'ACME',
      Description: 'Employee Stock Purchase Plan',
      Quantity: '25',
      Price: '$93.50',
      Amount: '$2,337.50',
      AwardId: 'ESPP-2026-H2',
    },
    {
      Date: '12/05/2026',
      Action: 'Sale',
      Symbol: 'ACME',
      Description: 'Sale of vested shares',
      Quantity: '10',
      Price: '$115.00',
      FeesAndCommissions: '$4.95',
      Amount: '$1,145.05',
      AwardId: 'RSU-2024-01',
    },
  ],
})

const FICTIONAL_SCHWAB_CSV = `"Equity Award Center Transactions"
"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount","AwardId"
"11/15/2026","Lapse","ACME","Restricted Stock Unit Vesting","40","$110.00","","$4,400.00","RSU-2024-01"
"12/05/2026","Sale","ACME","Open market sale","10","$115.00","$4.95","$1,145.05","RSU-2024-01"
`

describe('parseIbkrFlexXml', () => {
  it('parses multi-currency cash without double-counting BASE_SUMMARY, summary positions, activities, and FX', () => {
    const result = parseIbkrFlexXml(FICTIONAL_IBKR_FLEX_XML)

    expect(result.provider).toBe('ibkr')
    expect(result.coverageStart).toBe('2026-11-01')
    expect(result.coverageEnd).toBe('2026-12-24')
    expect(result.accounts).toHaveLength(1)

    const acct = result.accounts[0]
    expect(acct.accountNumber).toBe('U0001234')
    expect(acct.baseCurrency).toBe('USD')
    expect(acct.navInBase).toBe(25120.75)
    expect(acct.navDate).toBe('2026-12-24')

    // BASE_SUMMARY must be skipped so cash is never double-counted
    expect(acct.cashBalances).toHaveLength(2)
    expect(acct.cashBalances.map((c) => c.currency)).toEqual(['USD', 'ILS'])
    expect(acct.cashBalances[0].endingCash).toBe(1500)
    expect(acct.cashBalances[0].settledCash).toBe(1450)

    // Prefers SUMMARY over LOT rows when both are present
    expect(acct.positions).toHaveLength(1)
    expect(acct.positions[0].symbol).toBe('VWRA')
    expect(acct.positions[0].quantity).toBe(180)
    expect(acct.positions[0].marketValue).toBe(22820.4)

    // Activities: buy + fx_conversion + dividend + withholding_tax
    expect(acct.activities).toHaveLength(4)
    expect(acct.activities.map((a) => a.activityType)).toEqual([
      'buy',
      'fx_conversion',
      'dividend',
      'withholding_tax',
    ])
    expect(acct.activities[0].fee).toBe(2.1)

    expect(result.fxRates).toEqual([
      {
        fromCurrency: 'ILS',
        toCurrency: 'USD',
        rate: 0.2762,
        reportDate: '2026-12-24',
      },
    ])
  })

  it('throws a clear error on IBKR HTTP 200 Fail XML', () => {
    const failXml = `<FlexStatementResponse><Status>Fail</Status><ErrorCode>1012</ErrorCode><ErrorMessage>Token has expired.</ErrorMessage></FlexStatementResponse>`
    expect(() => parseIbkrFlexXml(failXml)).toThrow(/1012.*Token has expired/)
  })
})

describe('parseSchwabEacExport', () => {
  it('parses Schwab EAC JSON with RSU vest, tax withholding, ESPP purchase, and sale', () => {
    const result = parseSchwabEacExport(FICTIONAL_SCHWAB_JSON)

    expect(result.provider).toBe('schwab')
    expect(result.coverageStart).toBe('2026-11-15')
    expect(result.coverageEnd).toBe('2026-12-05')
    expect(result.grants).toHaveLength(2)

    const rsu = result.grants.find((g) => g.grantId === 'RSU-2024-01')
    expect(rsu).toMatchObject({
      employerSymbol: 'ACME',
      grantType: 'rsu',
      grantDate: '2024-11-15',
      vestedShares: 26, // 40 vested - 14 withheld for taxes
      unvestedShares: 0,
      soldShares: 10,
    })

    const espp = result.grants.find((g) => g.grantId === 'ESPP-2026-H2')
    expect(espp).toMatchObject({
      employerSymbol: 'ACME',
      grantType: 'espp',
      vestedShares: 25,
    })

    expect(result.tranches).toHaveLength(2)
    expect(result.tranches[0]).toMatchObject({
      grantId: 'RSU-2024-01',
      vestDate: '2026-11-15',
      shares: 40,
      taxWithheldShares: 14,
      taxWithheldAmount: 1540,
      netSharesDelivered: 26,
    })

    expect(result.activities).toHaveLength(1)
    expect(result.activities[0]).toMatchObject({
      activityType: 'sell',
      symbol: 'ACME',
      quantity: 10,
      fee: 4.95,
      amount: 1145.05,
    })
  })

  it('parses Schwab EAC CSV with banner row and quoted currency values', () => {
    const result = parseSchwabEacExport(FICTIONAL_SCHWAB_CSV)
    expect(result.grants).toHaveLength(1)
    expect(result.grants[0].grantId).toBe('RSU-2024-01')
    expect(result.grants[0].vestedShares).toBe(40)
    expect(result.grants[0].soldShares).toBe(10)
    expect(result.activities).toHaveLength(1)
  })
})
