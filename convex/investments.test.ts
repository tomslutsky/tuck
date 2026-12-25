import { convexTest } from 'convex-test'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerCore, sessionIdentity } from '@convex-dev/auth/test'
import { registerUsername } from '@convex-dev/auth/components/username/test'
import { register as registerAggregate } from '@convex-dev/aggregate/test'
import { api, components, internal } from './_generated/api'
import schema from './schema'

const modules = import.meta.glob('./**/*.ts')

beforeAll(() => {
  vi.stubEnv('CONVEX_CLOUD_URL', 'https://famfin-test.convex.cloud')
})

afterAll(() => {
  vi.unstubAllEnvs()
})

function createTestConvex() {
  const t = convexTest(schema, modules)
  registerCore(t)
  registerUsername(t)
  registerAggregate(t, 'transactionsByHousehold')
  return t
}

async function createSignedInUser(t: ReturnType<typeof createTestConvex>) {
  const userId = await t.mutation(internal.users.createUser, {
    method: { name: 'usernamePassword', profile: {} },
  })
  const tokens = await t.mutation(
    components.auth.public._internal_dangerous_signIn,
    {
      userId,
      componentPath: 'authPassword',
      claims: { method: 'usernamePassword', profile: {} },
      accessTokenTtlSeconds: 60,
      refreshInactivityTimeoutSeconds: 3600,
      sessionMaxLifetimeSeconds: 86400,
    },
  )
  return { userId, asUser: t.withIdentity(sessionIdentity(tokens)) }
}

const SAMPLE_IBKR_XML = `<?xml version="1.0" encoding="UTF-8"?>
<FlexQueryResponse queryName="FamFinDaily" type="AF">
  <FlexStatements count="1">
    <FlexStatement accountId="U0001234" fromDate="20261101" toDate="20261224" whenGenerated="20261224;200000">
      <AccountInformation accountId="U0001234" currency="USD" />
      <EquitySummaryInBase>
        <EquitySummaryByReportDateInBase reportDate="20261224" total="25120.75" />
      </EquitySummaryInBase>
      <CashReport>
        <CashReportCurrency currency="BASE_SUMMARY" endingCash="2300.75" endingSettledCash="2300.75" toDate="20261224" />
        <CashReportCurrency currency="USD" endingCash="1500.00" endingSettledCash="1450.00" toDate="20261224" />
        <CashReportCurrency currency="ILS" endingCash="2900.00" endingSettledCash="2900.00" toDate="20261224" />
      </CashReport>
      <OpenPositions>
        <OpenPosition levelOfDetail="SUMMARY" assetCategory="STK" symbol="VWRA" isin="IE00BK5BQT80" description="VANGUARD FTSE ALL-WORLD" currency="USD" position="180" multiplier="1" markPrice="126.78" positionValue="22820.40" costBasisMoney="19800.00" fifoPnlUnrealized="3020.40" reportDate="20261224" />
      </OpenPositions>
      <Trades>
        <Trade levelOfDetail="EXECUTION" assetCategory="STK" symbol="VWRA" description="VANGUARD FTSE ALL-WORLD" currency="USD" buySell="BUY" quantity="20" tradePrice="125.00" proceeds="-2500.00" ibCommission="-2.10" tradeDate="20261215" tradeID="TR-9001" />
      </Trades>
      <ConversionRates>
        <ConversionRate reportDate="20261224" fromCurrency="ILS" toCurrency="USD" rate="0.2762" />
      </ConversionRates>
    </FlexStatement>
  </FlexStatements>
</FlexQueryResponse>`

const SAMPLE_SCHWAB_JSON = JSON.stringify({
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

describe('Unified investment & equity ingestion pipeline', () => {
  it('ingests IBKR Flex XML and Schwab EAC JSON into unified rawIngestionBatches with dedup and preserves unvested/102 overlays', async () => {
    const t = createTestConvex()
    const { asUser } = await createSignedInUser(t)

    // 1. Upload IBKR Flex XML
    const ibkrRes = await asUser.action(
      api.investments.uploadInvestmentExport,
      {
        provider: 'ibkr',
        format: 'xml',
        content: SAMPLE_IBKR_XML,
        mode: 'fixture',
      },
    )
    expect(ibkrRes.status).toBe('ingested')
    expect(ibkrRes.accountsUpdated).toBe(1)

    // Re-uploading the exact same file is safely deduplicated
    const ibkrDup = await asUser.action(
      api.investments.uploadInvestmentExport,
      {
        provider: 'ibkr',
        format: 'xml',
        content: SAMPLE_IBKR_XML,
        mode: 'fixture',
      },
    )
    expect(ibkrDup.status).toBe('duplicate')

    // 2. Upload Schwab EAC JSON
    const schwabRes = await asUser.action(
      api.investments.uploadInvestmentExport,
      {
        provider: 'schwab',
        format: 'json',
        content: SAMPLE_SCHWAB_JSON,
        mode: 'fixture',
      },
    )
    expect(schwabRes.status).toBe('ingested')

    // 3. Attach unvested schedule + Israeli Section 102 trustee overlay
    await asUser.mutation(api.investments.upsertEquityGrant, {
      provider: 'schwab',
      grantId: 'RSU-2024-01',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      grantDate: '2024-11-15',
      totalShares: 120,
      vestedShares: 26,
      unvestedShares: 80,
      soldShares: 10,
      section102LockupDate: '2026-11-15',
      trusteeName: 'IBI Capital',
      tranches: [
        {
          grantId: 'RSU-2024-01',
          vestDate: '2027-05-15',
          shares: 40,
          status: 'unvested',
          currency: 'USD',
        },
        {
          grantId: 'RSU-2024-01',
          vestDate: '2027-11-15',
          shares: 40,
          status: 'unvested',
          currency: 'USD',
        },
      ],
    })

    // 4. Verify unified portfolio overview
    const overview = await asUser.query(api.investments.getPortfolioOverview, {})
    expect(overview.brokerageAccounts).toHaveLength(1)
    expect(overview.brokerageAccounts[0].navInBase).toBe(25120.75)
    expect(overview.cashBalances.map((c) => c.currency).sort()).toEqual([
      'ILS',
      'USD',
    ])
    expect(overview.positions).toHaveLength(1)
    expect(overview.positions[0].symbol).toBe('VWRA')

    // Unvested shares are strictly separated from current vested shares
    expect(overview.equitySummary).toEqual({
      vestedUnsoldShares: 16, // 26 net vested - 10 sold
      unvestedSharesExcludedFromWealth: 80,
    })
    expect(overview.equityGrants[0].trusteeName).toBe('IBI Capital')
    expect(overview.equityGrants[0].tranches).toHaveLength(3)

    // Both IBKR and Schwab landed in the single unified rawIngestionBatches table
    expect(overview.recentBatches).toHaveLength(2)
    expect(overview.recentBatches.map((b) => b.payloadKind).sort()).toEqual([
      'brokerage',
      'equity',
    ])
    expect(overview.recentBatches.every((b) => b.transport === 'file-upload')).toBe(
      true,
    )
  })

  it('masks IBKR Flex token on read and isolates households', async () => {
    const t = createTestConvex()
    const userA = await createSignedInUser(t)
    const userB = await createSignedInUser(t)

    await userA.asUser.mutation(api.investments.saveIbkrConnection, {
      label: 'Primary IBKR',
      flexQueryId: '999888',
      flexToken: 'super-secret-flex-token',
    })

    const connA = await userA.asUser.query(
      api.investments.getIbkrConnection,
      {},
    )
    expect(connA).toMatchObject({
      label: 'Primary IBKR',
      flexQueryId: '999888',
      hasToken: true,
      enabled: true,
    })
    expect('flexToken' in (connA as Record<string, unknown>)).toBe(false)

    // User B cannot see User A's IBKR connection or portfolio
    const connB = await userB.asUser.query(
      api.investments.getIbkrConnection,
      {},
    )
    expect(connB).toBeNull()

    const overviewB = await userB.asUser.query(
      api.investments.getPortfolioOverview,
      {},
    )
    expect(overviewB.brokerageAccounts).toEqual([])
    expect(overviewB.recentBatches).toEqual([])
  })
})
