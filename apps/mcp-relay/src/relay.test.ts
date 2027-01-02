import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLocalBackend } from '@tuck/backend'
import { buildTuckSnapshot } from '@tuck/mcp'
import { TUCK_SNAPSHOT_SCHEMA } from '@tuck/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { createRelayApp } from './app.ts'
import { KvSnapshotStore } from './kvStore.ts'
import { FileSnapshotStore, InMemorySnapshotStore } from './store.ts'
import worker, { resetWorkerAppCache } from './worker.ts'
import type { TuckSnapshot } from '@tuck/shared'
import type { KvNamespaceLike } from './kvStore.ts'

const BASE_URL = 'https://relay.tuck.example'
const PUBLISH_TOKEN = 'test-publish-token-super-secret-0123456789'
const PASSPHRASE = 'test-household-passphrase-2026'
const TOKEN_SECRET = 'test-hmac-signing-secret-0123456789abcdef'

function createSampleSnapshot(): TuckSnapshot {
  return {
    schema: TUCK_SNAPSHOT_SCHEMA,
    generatedAt: '2026-12-29T12:30:00.000Z',
    overview: {
      asOfIso: '2026-12-29T12:30:00.000Z',
      fxRatesToIls: {
        ILS: { rate: 1, asOfDate: '2026-12-29' },
        USD: { rate: 3.65, asOfDate: '2026-12-29' },
      },
      netWorthIls: {
        bankAndCashIls: 52000,
        brokerageCashIls: 7300,
        brokeragePositionsIls: 112000,
        vestedEquityIls: 35000,
        pensionAccessibleIls: 64000,
        pensionLockedMediumTermIls: 28000,
        pensionRetirementIls: 195000,
        totalIls: 493300,
        unvestedEquitySharesExcluded: 60,
      },
      accountCounts: {
        bankAndCard: 2,
        brokerage: 1,
        equityGrants: 1,
        pension: 2,
      },
      syncFreshness: {
        bankAndCardProviders: [
          {
            provider: 'hapoalim',
            lastSyncAt: '2026-12-29T09:00:00.000Z',
            latestCoveredDate: '2026-12-28',
          },
        ],
        pensionAsOfDate: '2026-11-30',
        recentBatchCount: 4,
      },
      caveats: [
        'Unvested employee shares (60) are excluded from current net worth.',
      ],
    },
    netWealth: {
      asOfDate: '2026-12-29',
      profile: {
        marginalTaxRatePct: 47,
        includeSurtax: false,
        capitalGainsTaxRatePct: 25,
        gemelEffectiveTaxRatePct: 10,
        currentMonthlyRent: 6800,
        updatedAt: 1735473600000,
      },
      effectiveRates: {
        ordinaryTaxRatePct: 47,
        capitalGainsTaxRatePct: 25,
        gemelEffectiveTaxRatePct: 10,
      },
      fxRatesToIls: {
        ILS: { rate: 1, asOfDate: '2026-12-29' },
        USD: { rate: 3.65, asOfDate: '2026-12-29' },
      },
      bank: {
        checkingGrossIls: 52000,
        bankSavingsIls: 0,
        upcomingCardDebitsIls: 4200,
        netCheckingIls: 47800,
        emergencyFloorIls: 15000,
        lockedEarmarksIls: 3600,
        freeCheckingIls: 29200,
        totalNetIls: 47800,
        accessibleNetIls: 47800,
      },
      brokerage: {
        cashIls: 7300,
        positionsGrossIls: 112000,
        grossIls: 119300,
        netUnrealizedGainIls: 22000,
        estimatedTaxIls: 5500,
        netIls: 113800,
        missingCostBasisCount: 0,
        positions: [
          {
            provider: 'ibkr',
            accountAlias: 'brokerage #1',
            symbol: 'VWRA',
            currency: 'USD',
            quantity: 220,
            grossIls: 112000,
            costBasisIls: 90000,
            unrealizedPnlIls: 22000,
            indicativeTaxIls: 5500,
          },
        ],
      },
      equity: {
        vestedReleasedGrossIls: 35000,
        vestedReleasedTaxIls: 10500,
        vestedReleasedNetIls: 24500,
        vestedLocked102GrossIls: 0,
        vestedLocked102PostLockupTaxIls: 0,
        vestedLocked102PostLockupNetIls: 0,
        vestedLocked102EarlySaleNetIls: 0,
        totalVestedGrossIls: 35000,
        totalVestedEstimatedTaxIls: 10500,
        totalVestedNetIls: 24500,
        unvestedSharesExcluded: 60,
        next102ReleaseDate: null,
        grants: [
          {
            provider: 'schwab',
            grantAlias: 'grant #1',
            employerSymbol: 'ACME',
            grantType: 'rsu',
            grantDate: '2024-06-01',
            heldVestedShares: 40,
            unvestedShares: 60,
            quotePrice: 239.73,
            quoteCurrency: 'USD',
            grantPrice: 140,
            grantPriceCurrency: 'USD',
            effectiveLockupDate: '2026-06-01',
            isReleased102: true,
            taxMethod: 'section_102',
            grossIls: 35000,
            estimatedTaxIls: 10500,
            netIls: 24500,
            earlySaleNetIls: null,
            earlySalePenaltyIls: null,
          },
        ],
      },
      pension: {
        hishtalmutAccessibleIls: 64000,
        hishtalmutLockedIls: 28000,
        nextHishtalmutUnlockDate: '2028-09-01',
        gemelGrossIls: 0,
        gemelEstimatedTaxIls: 0,
        gemelNetIls: 0,
        retirementGrossIls: 195000,
        accessibleGrossIls: 64000,
        accessibleNetIls: 64000,
        lockedMediumTermNetIls: 28000,
        totalGrossIls: 287000,
        totalNetIls: 287000,
        accounts: [
          {
            policyAlias: 'policy #1',
            providerName: 'מיטב',
            planName: 'קרן השתלמות כללית',
            productType: 'hishtalmut',
            wealthBucket: 'accessible',
            liquidityDate: '2025-01-01',
            grossIls: 64000,
            estimatedTaxIls: 0,
            netIls: 64000,
          },
        ],
      },
      totals: {
        grossTotalIls: 489100,
        grossExcludingEquityIls: 454100,
        estimatedTaxTotalIls: 16000,
        netTotalIls: 473100,
        netExcludingEquityIls: 448600,
        accessibleGrossIls: 266100,
        accessibleNetIls: 250100,
        freeAccessibleNetIls: 231500,
        lockedMediumTermNetIls: 28000,
        retirementGrossIls: 195000,
      },
      caveats: [],
    },
    monthlyCashflows: {
      '2026-11': {
        monthKey: '2026-11',
        income: { actual: 26000, expected: 26000 },
        spending: { operating: 13900, oneOff: 0, total: 13900 },
      },
      '2026-12': {
        monthKey: '2026-12',
        income: { actual: 26500, expected: 26000 },
        spending: { operating: 14100, oneOff: 2200, total: 16300 },
      },
    },
    accounts: [
      {
        provider: 'hapoalim',
        accountAlias: 'account #1',
        currency: 'ILS',
        balance: 52000,
        accountKind: 'bank',
        lastSuccessfulSyncAt: '2026-12-29T09:00:00.000Z',
      },
      {
        provider: 'max',
        accountAlias: 'account #2',
        currency: 'ILS',
        balance: -4200,
        accountKind: 'card',
        lastSuccessfulSyncAt: '2026-12-29T09:00:00.000Z',
      },
    ],
    earmarks: [
      {
        id: 'em-1',
        name: 'ביטוח רכב',
        status: 'active',
        targetAmount: 4800,
        targetDate: '2027-06-01',
        monthlyContribution: 400,
        thisMonthContribution: 400,
        isOverriddenThisMonth: false,
        initialBalance: 2400,
        startMonth: '2026-10',
        accruedBalance: 3600,
        spentThisMonth: 0,
        spentTotal: 0,
      },
    ],
    investmentsAndEquity: {
      brokerageAccounts: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          baseCurrency: 'USD',
          navInBase: 32685,
          navDate: '2026-12-28',
          lastSuccessfulSyncAt: '2026-12-29T09:00:00.000Z',
        },
      ],
      cashBalances: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          currency: 'USD',
          endingCash: 2000,
          asOfDate: '2026-12-28',
        },
      ],
      positions: [
        {
          provider: 'ibkr',
          accountAlias: 'brokerage #1',
          symbol: 'VWRA',
          currency: 'USD',
          quantity: 220,
          marketValue: 30685,
          restrictionStatus: 'unrestricted',
          asOfDate: '2026-12-28',
        },
      ],
      fxRates: [
        {
          provider: 'boi',
          fromCurrency: 'USD',
          toCurrency: 'ILS',
          rate: 3.65,
          reportDate: '2026-12-29',
        },
      ],
      symbolPrices: [
        {
          symbol: 'ACME',
          price: 239.73,
          currency: 'USD',
          reportDate: '2026-12-29',
        },
      ],
      equityGrants: [
        {
          grantRowId: 'grant-row-1',
          provider: 'schwab',
          grantAlias: 'grant #1',
          employerSymbol: 'ACME',
          grantType: 'rsu',
          totalShares: 100,
          vestedShares: 40,
          unvestedShares: 60,
          soldShares: 0,
          heldVestedShares: 40,
          tranches: [
            {
              vestDate: '2026-06-01',
              shares: 40,
              status: 'vested',
            },
          ],
        },
      ],
      equitySummary: {
        vestedUnsoldShares: 40,
        unvestedSharesExcludedFromWealth: 60,
      },
    },
    pensionOverview: {
      accounts: [
        {
          policyAlias: 'policy #1',
          providerName: 'מיטב',
          productType: 'hishtalmut',
          wealthBucket: 'accessible',
          planName: 'קרן השתלמות כללית',
          status: 'active',
          asOfDate: '2026-11-30',
          balance: 64000,
          currency: 'ILS',
          tracks: [{ name: 'מסלול מניות', balance: 64000 }],
        },
      ],
      totals: {
        accessible: 64000,
        lockedMediumTerm: 28000,
        retirement: 195000,
        total: 287000,
      },
      asOfDate: '2026-11-30',
    },
    categoryRules: [
      {
        id: 'rule-1',
        matchKey: 'שופרסל',
        sampleDescription: 'שופרסל דיל',
        category: 'מזון וסופר',
        excluded: false,
      },
    ],
    scenarios: {
      asOfDate: '2026-12-29',
      horizonMonths: 60,
      assumptions: {
        annualRealReturnPct: 4,
        usdIlsShockPct: 0,
        employerStockShockPct: 0,
        includeFutureRsuVesting: false,
        baselineMonthlyIncomeIls: 26000,
        baselineOperatingSpendingIls: 14100,
        baselineEarmarksMonthlyIls: 400,
        baselineMonthlyWealthSurplusIls: 11500,
        baselineCurrentRentIls: 6800,
        expectedSalaryDay: 10,
        emergencyFloorIls: 15000,
        startingSpendableNetIls: 231500,
      },
      baseline: {
        id: 'baseline',
        name: 'להישאר',
        kind: 'baseline',
        createdBy: 'system',
        notes: null,
        params: null,
        monthlyHousingDeltaIls: 0,
        steadyStateMonthlySurplusIls: 11500,
        cashFloor90d: {
          horizonDays: 90,
          horizonEndDate: '2027-03-29',
          startingCheckingIls: 47800,
          emergencyFloorIls: 15000,
          lowestBalanceIls: 41000,
          lowestBalanceDate: '2027-01-09',
          minMarginAboveFloorIls: 26000,
          breachesFloor: false,
        },
        year1LiquidNetIls: 375000,
        year3LiquidNetIls: 690000,
        year5LiquidNetIls: 1040000,
        year1DiffVsBaselineIls: 0,
        year3DiffVsBaselineIls: 0,
        year5DiffVsBaselineIls: 0,
        tiedUpDepositIls: 0,
        milestone: null,
        maxRentGuidance: {
          cashFloorMaxExtraMonthlyIls: 6000,
          monthlyBreakEvenMaxExtraMonthlyIls: 11500,
          targetMaxExtraMonthlyIls: null,
          bindingConstraint: 'cash_floor',
          bindingMaxExtraMonthlyIls: 6000,
          bindingMaxAbsoluteRentIls: 12800,
        },
        series: [
          {
            month: '2027-01',
            monthIndex: 1,
            spendableLiquidNetIls: 243000,
            totalLiquidNetIls: 243000,
          },
        ],
      },
      scenarios: [],
      caveats: [],
    },
    transactions: [
      {
        id: 'tx-1',
        date: '2026-12-20T00:00:00.000Z',
        processedDate: '2026-12-21T00:00:00.000Z',
        provider: 'max',
        accountAlias: 'account #2',
        description: 'שופרסל דיל תל אביב',
        chargedAmount: -420.5,
        chargedCurrency: 'ILS',
        originalAmount: -420.5,
        originalCurrency: 'ILS',
        status: 'completed',
        type: 'normal',
        category: 'מזון וסופר',
        categorySource: 'rule',
        excluded: false,
        oneOff: false,
        hasEarmark: false,
      },
      {
        id: 'tx-2',
        date: '2026-12-15T00:00:00.000Z',
        processedDate: '2026-12-16T00:00:00.000Z',
        provider: 'max',
        accountAlias: 'account #2',
        description: 'מלון חופשה אילת',
        chargedAmount: -2200,
        chargedCurrency: 'ILS',
        originalAmount: -2200,
        originalCurrency: 'ILS',
        status: 'completed',
        type: 'normal',
        category: 'חופשות וטיולים',
        categorySource: 'household',
        excluded: false,
        oneOff: true,
        hasEarmark: false,
      },
      {
        id: 'tx-3',
        date: '2026-12-10T00:00:00.000Z',
        processedDate: '2026-12-10T00:00:00.000Z',
        provider: 'hapoalim',
        accountAlias: 'account #1',
        description: 'משכורת חודשית',
        chargedAmount: 26500,
        chargedCurrency: 'ILS',
        originalAmount: 26500,
        originalCurrency: 'ILS',
        status: 'completed',
        type: 'normal',
        category: 'הכנסה',
        categorySource: 'heuristic',
        excluded: false,
        oneOff: false,
        hasEarmark: false,
      },
      {
        id: 'tx-4',
        date: '2026-12-02T00:00:00.000Z',
        processedDate: '2026-12-02T00:00:00.000Z',
        provider: 'hapoalim',
        accountAlias: 'account #1',
        description: 'חיוב כרטיס אשראי מקס',
        chargedAmount: -5100,
        chargedCurrency: 'ILS',
        originalAmount: -5100,
        originalCurrency: 'ILS',
        status: 'completed',
        type: 'normal',
        category: 'העברה פנימית',
        categorySource: 'heuristic',
        excluded: true,
        oneOff: false,
        hasEarmark: false,
      },
    ],
  }
}

async function runOAuthPkceFlow(
  app: ReturnType<typeof createRelayApp>,
  redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect',
) {
  const prmRes = await app.request('/.well-known/oauth-protected-resource')
  expect(prmRes.status).toBe(200)
  const prm = (await prmRes.json()) as {
    resource: string
    authorization_servers: Array<string>
  }
  expect(prm.resource).toBe(`${BASE_URL}/mcp`)
  expect(prm.authorization_servers).toEqual([BASE_URL])

  const asmRes = await app.request('/.well-known/oauth-authorization-server')
  expect(asmRes.status).toBe(200)
  const asm = (await asmRes.json()) as {
    issuer: string
    authorization_endpoint: string
    token_endpoint: string
    registration_endpoint: string
    code_challenge_methods_supported: Array<string>
  }
  expect(asm.issuer).toBe(BASE_URL)
  expect(asm.code_challenge_methods_supported).toEqual(['S256'])

  const registerRes = await app.request('/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'ChatGPT Mobile Test',
      redirect_uris: [redirectUri],
    }),
  })
  expect(registerRes.status).toBe(201)
  const registered = (await registerRes.json()) as {
    client_id: string
    redirect_uris: Array<string>
  }
  expect(registered.client_id).toBeTruthy()
  expect(registered.redirect_uris).toEqual([redirectUri])

  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256')
    .update(codeVerifier)
    .digest('base64url')
  const state = 'random-state-123'

  const authPageRes = await app.request(
    `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(registered.client_id)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256&state=${state}`,
  )
  expect(authPageRes.status).toBe(200)
  expect(authPageRes.headers.get('x-frame-options')).toBe('DENY')
  const html = await authPageRes.text()
  expect(html).toContain('<title>Tuck Relay · Authorize Read-Only Access</title>')
  expect(html).toContain('<h1>Authorize Tuck Read-Only Snapshot</h1>')
  expect(html).toContain('ChatGPT Mobile Test')
  expect(html).toContain('name="passphrase"')

  const wrongPassRes = await app.request('/oauth/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      passphrase: 'wrong-passphrase',
    }),
  })
  expect(wrongPassRes.status).toBe(403)

  const approveRes = await app.request('/oauth/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      passphrase: PASSPHRASE,
    }),
  })
  expect(approveRes.status).toBe(302)
  const location = approveRes.headers.get('location')
  expect(location).toBeTruthy()
  const callbackUrl = new URL(location!)
  expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(redirectUri)
  expect(callbackUrl.searchParams.get('state')).toBe(state)
  const code = callbackUrl.searchParams.get('code')!
  expect(code).toBeTruthy()

  // Wrong PKCE code_verifier must fail
  const badVerifierRes = await app.request('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_verifier: randomBytes(32).toString('base64url'),
    }),
  })
  expect(badVerifierRes.status).toBe(400)

  // Valid PKCE code_verifier exchanges for Bearer access token
  const tokenRes = await app.request('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  })
  expect(tokenRes.status).toBe(200)
  const tokenBody = (await tokenRes.json()) as {
    access_token: string
    token_type: string
    expires_in: number
    scope: string
  }
  expect(tokenBody.token_type).toBe('Bearer')
  expect(tokenBody.access_token).toBeTruthy()
  expect(tokenBody.scope).toBe('mcp:read')

  // Replaying the same authorization code must fail
  const replayRes = await app.request('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  })
  expect(replayRes.status).toBe(400)

  return tokenBody.access_token
}

async function mcpJsonRpc(
  app: ReturnType<typeof createRelayApp>,
  accessToken: string,
  payload: Record<string, unknown>,
) {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(payload),
  })
  expect(res.status).toBe(200)
  return (await res.json()) as {
    jsonrpc: string
    id: number | string
    result?: Record<string, unknown>
    error?: Record<string, unknown>
  }
}

describe('@tuck/mcp-relay', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  function buildTestApp(now?: () => number) {
    const store = new InMemorySnapshotStore()
    const app = createRelayApp({
      baseUrl: BASE_URL,
      publishToken: PUBLISH_TOKEN,
      passphrase: PASSPHRASE,
      tokenSecret: TOKEN_SECRET,
      store,
      now,
    })
    return { app, store }
  }

  it('enforces Bearer publish token auth and snapshot schema validation on POST /api/snapshot', async () => {
    const { app } = buildTestApp()

    const initialHealth = await app.request('/health')
    expect(initialHealth.status).toBe(200)
    expect(await initialHealth.json()).toEqual({
      ok: true,
      hasSnapshot: false,
      generatedAt: null,
    })

    // Missing token -> 401
    const noAuth = await app.request('/api/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createSampleSnapshot()),
    })
    expect(noAuth.status).toBe(401)

    // Wrong token -> 401
    const wrongAuth = await app.request('/api/snapshot', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer wrong-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createSampleSnapshot()),
    })
    expect(wrongAuth.status).toBe(401)

    // Valid token + invalid payload -> 400
    const badPayload = await app.request('/api/snapshot', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PUBLISH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ schema: 'tuck.snapshot/v1', broken: true }),
    })
    expect(badPayload.status).toBe(400)

    // Valid token + valid snapshot -> 200
    const snapshot = createSampleSnapshot()
    const okRes = await app.request('/api/snapshot', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PUBLISH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(snapshot),
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({
      ok: true,
      generatedAt: snapshot.generatedAt,
    })

    const updatedHealth = await app.request('/health')
    expect(await updatedHealth.json()).toEqual({
      ok: true,
      hasSnapshot: true,
      generatedAt: snapshot.generatedAt,
    })
  })

  it('rejects unauthenticated and expired MCP requests with WWW-Authenticate resource_metadata', async () => {
    let clockMs = Date.parse('2026-12-29T12:00:00.000Z')
    const { app } = buildTestApp(() => clockMs)

    const unauth = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    expect(unauth.status).toBe(401)
    expect(unauth.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${BASE_URL}/.well-known/oauth-protected-resource"`,
    )

    const badToken = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer not-a-valid-token',
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    expect(badToken.status).toBe(401)

    // Mint a valid token and verify expiration after TTL
    const token = await runOAuthPkceFlow(app)
    clockMs += 25 * 60 * 60 * 1000 // +25h past 24h TTL
    const expired = await app.request('/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    expect(expired.status).toBe(401)
  })

  it('runs full OAuth 2.1 PKCE S256 flow and serves ONLY the 10 read-only MCP tools against a published snapshot', async () => {
    const { app } = buildTestApp()
    const accessToken = await runOAuthPkceFlow(app)

    // Before publishing a snapshot, tool call returns a clear error message
    const beforePublish = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_household_overview', arguments: {} },
    })
    const beforeResult = beforePublish.result as {
      isError?: boolean
      content: Array<{ text: string }>
    }
    expect(beforeResult.isError).toBe(true)
    expect(beforeResult.content[0]?.text).toContain('No Tuck snapshot')

    // Publish snapshot
    const snapshot = createSampleSnapshot()
    const publishRes = await app.request('/api/snapshot', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PUBLISH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(snapshot),
    })
    expect(publishRes.status).toBe(200)

    // MCP initialize
    const initRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 2,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'test-mobile-client', version: '1.0.0' },
      },
    })
    expect(
      (initRes.result?.serverInfo as { name: string } | undefined)?.name,
    ).toBe('tuck')

    // MCP tools/list -> strictly ONLY the 10 read-only tools, ZERO propose_* tools
    const listRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
      params: {},
    })
    const tools = (
      listRes.result as {
        tools: Array<{
          name: string
          annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }
        }>
      }
    ).tools
    const toolNames = tools.map((t) => t.name).sort()
    expect(toolNames).toEqual([
      'compare_scenarios',
      'get_household_overview',
      'get_investments_and_equity',
      'get_monthly_cashflow',
      'get_net_wealth',
      'get_pension_overview',
      'list_accounts',
      'list_category_rules',
      'list_earmarks',
      'list_recurring_charges',
      'search_transactions',
      'simulate_israeli_tax',
    ])
    expect(toolNames.some((n) => n.startsWith('propose_'))).toBe(false)
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool.annotations?.destructiveHint).toBe(false)
    }

    // Call get_household_overview
    const overviewRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'get_household_overview', arguments: {} },
    })
    const overviewData = JSON.parse(
      (overviewRes.result as { content: Array<{ text: string }> }).content[0]
        .text,
    ) as { netWorthIls: { totalIls: number }; snapshotGeneratedAt: string }
    expect(overviewData.netWorthIls.totalIls).toBe(493300)
    expect(overviewData.snapshotGeneratedAt).toBe(snapshot.generatedAt)

    // Call search_transactions (excludes excluded by default; filters by search & oneOff)
    const searchAllRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'search_transactions',
        arguments: { startDate: '2026-12-01', endDate: '2026-12-31' },
      },
    })
    const searchAllData = JSON.parse(
      (searchAllRes.result as { content: Array<{ text: string }> }).content[0]
        .text,
    ) as {
      matchedCount: number
      totalsByCurrency: Record<
        string,
        { net: number; outflows: number; inflows: number }
      >
      transactions: Array<{ id: string }>
    }
    expect(searchAllData.matchedCount).toBe(3) // tx-4 is excluded
    expect(searchAllData.totalsByCurrency.ILS).toEqual({
      net: 23879.5,
      outflows: 2620.5,
      inflows: 26500,
    })

    const searchFilteredRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'search_transactions',
        arguments: { search: 'שופרסל', includeOneOffs: false },
      },
    })
    const searchFilteredData = JSON.parse(
      (searchFilteredRes.result as { content: Array<{ text: string }> })
        .content[0].text,
    ) as { matchedCount: number; transactions: Array<{ id: string }> }
    expect(searchFilteredData.matchedCount).toBe(1)
    expect(searchFilteredData.transactions[0]?.id).toBe('tx-1')

    // Call get_monthly_cashflow (available + missing month)
    const cfRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'get_monthly_cashflow', arguments: { month: '2026-12' } },
    })
    const cfData = JSON.parse(
      (cfRes.result as { content: Array<{ text: string }> }).content[0].text,
    ) as { monthKey: string; spending: { operating: number } }
    expect(cfData.monthKey).toBe('2026-12')
    expect(cfData.spending.operating).toBe(14100)

    const missingCfRes = await mcpJsonRpc(app, accessToken, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'get_monthly_cashflow', arguments: { month: '2025-01' } },
    })
    const missingCfData = JSON.parse(
      (missingCfRes.result as { content: Array<{ text: string }> }).content[0]
        .text,
    ) as { available: boolean; availableMonths: Array<string> }
    expect(missingCfData.available).toBe(false)
    expect(missingCfData.availableMonths).toEqual(['2026-11', '2026-12'])
  })

  it('persists snapshots atomically with 0600 permissions in FileSnapshotStore', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-relay-store-'))
    tempDirs.push(dir)

    const store = new FileSnapshotStore(dir)
    expect(await store.get()).toBeNull()

    const snapshot = createSampleSnapshot()
    await store.set(snapshot)

    const loaded = await store.get()
    expect(loaded).toEqual(snapshot)

    if (process.platform !== 'win32') {
      const stat = fs.statSync(store.filePath)
      expect(stat.mode & 0o777).toBe(0o600)
    }
  })

  it('encrypts snapshots at rest with AES-256-GCM when encryptionSecret is provided', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-relay-enc-'))
    tempDirs.push(dir)

    // Seed a legacy plaintext file to verify it gets cleaned up on encrypted write
    const legacyPath = path.join(dir, 'snapshot.json')
    fs.writeFileSync(legacyPath, '{"legacy":true}', 'utf8')

    const secret = 'test-encryption-secret-0123456789abcdef'
    const store = new FileSnapshotStore(dir, { encryptionSecret: secret })
    expect(store.filePath.endsWith('snapshot.json.enc')).toBe(true)

    const snapshot = createSampleSnapshot()
    await store.set(snapshot)

    // Legacy plaintext file removed; encrypted file has 0600 permissions
    expect(fs.existsSync(legacyPath)).toBe(false)
    if (process.platform !== 'win32') {
      const stat = fs.statSync(store.filePath)
      expect(stat.mode & 0o777).toBe(0o600)
    }

    // Raw file on disk does not contain plaintext snapshot fields
    const rawOnDisk = fs.readFileSync(store.filePath, 'utf8')
    expect(rawOnDisk).not.toContain('שופרסל')
    expect(rawOnDisk).not.toContain('tuck.snapshot/v1')
    expect(rawOnDisk).not.toContain('493300')

    // Decrypts cleanly with the right key
    const loaded = await store.get()
    expect(loaded).toEqual(snapshot)

    // Wrong key fails to decrypt
    const wrongKeyStore = new FileSnapshotStore(dir, {
      encryptionSecret: 'wrong-encryption-secret-0123456789abcdef',
    })
    await expect(wrongKeyStore.get()).rejects.toThrow()

    // Tampered ciphertext fails GCM authentication tag check
    const envelope = JSON.parse(rawOnDisk) as {
      v: number
      alg: string
      iv: string
      tag: string
      ct: string
    }
    const tampered = Buffer.from(envelope.ct, 'base64')
    tampered[0] = tampered[0] ^ 0xff
    envelope.ct = tampered.toString('base64')
    fs.writeFileSync(store.filePath, JSON.stringify(envelope), 'utf8')
    await expect(store.get()).rejects.toThrow()
  })

  it('rate-limits repeated failed passphrase attempts on POST /oauth/authorize', async () => {
    let clockMs = Date.parse('2026-12-29T12:00:00.000Z')
    const store = new InMemorySnapshotStore()
    const app = createRelayApp({
      baseUrl: BASE_URL,
      publishToken: PUBLISH_TOKEN,
      passphrase: PASSPHRASE,
      tokenSecret: TOKEN_SECRET,
      store,
      authorizeMaxAttempts: 5,
      authorizeWindowMs: 15 * 60 * 1000,
      trustedIpHeader: 'x-forwarded-for',
      now: () => clockMs,
    })

    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
    const registerRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Rate Limit Test',
        redirect_uris: [redirectUri],
      }),
    })
    const { client_id } = (await registerRes.json()) as { client_id: string }
    const codeChallenge = createHash('sha256')
      .update(randomBytes(32).toString('base64url'))
      .digest('base64url')

    const postAuthorize = (passphrase: string, ip: string) =>
      app.request('/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Forwarded-For': ip,
        },
        body: new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          passphrase,
        }),
      })

    // First 5 wrong attempts return 403
    for (let i = 0; i < 5; i += 1) {
      const res = await postAuthorize('wrong-pass', '203.0.113.10')
      expect(res.status).toBe(403)
    }

    // 6th attempt from same IP returns 429 with Retry-After, even with right passphrase
    const locked = await postAuthorize(PASSPHRASE, '203.0.113.10')
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0)

    // Another IP is unaffected
    const otherIp = await postAuthorize(PASSPHRASE, '203.0.113.99')
    expect(otherIp.status).toBe(302)

    // Advancing clock past 15m window unlocks the original IP
    clockMs += 15 * 60 * 1000 + 1000
    const unlocked = await postAuthorize(PASSPHRASE, '203.0.113.10')
    expect(unlocked.status).toBe(302)
  })

  it('buckets POST /oauth/authorize rate limits globally when trustedIpHeader is unset so spoofed IP headers cannot bypass lockout', async () => {
    const clockMs = Date.parse('2026-12-29T12:00:00.000Z')
    const store = new InMemorySnapshotStore()
    const app = createRelayApp({
      baseUrl: BASE_URL,
      publishToken: PUBLISH_TOKEN,
      passphrase: PASSPHRASE,
      tokenSecret: TOKEN_SECRET,
      store,
      authorizeMaxAttempts: 5,
      authorizeWindowMs: 15 * 60 * 1000,
      now: () => clockMs,
    })

    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
    const registerRes = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Spoofed Header Test',
        redirect_uris: [redirectUri],
      }),
    })
    const { client_id } = (await registerRes.json()) as { client_id: string }
    const codeChallenge = createHash('sha256')
      .update(randomBytes(32).toString('base64url'))
      .digest('base64url')

    for (let i = 0; i < 5; i += 1) {
      const res = await app.request('/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Forwarded-For': `198.51.100.${i + 1}`,
          'CF-Connecting-IP': `203.0.113.${i + 1}`,
        },
        body: new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: 'S256',
          passphrase: 'wrong-passphrase',
        }),
      })
      expect(res.status).toBe(403)
    }

    // 6th attempt with yet another spoofed IP must still be locked out (429)
    const locked = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-For': '192.0.2.250',
        'CF-Connecting-IP': '192.0.2.251',
      },
      body: new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        passphrase: PASSPHRASE,
      }),
    })
    expect(locked.status).toBe(429)
  })

  it('encrypts snapshots in KvSnapshotStore and serves full relay flow via Cloudflare Worker entrypoint', async () => {
    resetWorkerAppCache()
    const kvData = new Map<string, string>()
    const mockKv: KvNamespaceLike = {
      get: (key) => Promise.resolve(kvData.get(key) ?? null),
      put: (key, value) => {
        kvData.set(key, value)
        return Promise.resolve()
      },
    }

    // Missing bindings returns 503 with list of missing bindings
    const unconfigured = await worker.fetch(
      new Request('https://tuck-relay.workers.dev/health'),
      {},
    )
    expect(unconfigured.status).toBe(503)
    const missingBody = (await unconfigured.json()) as {
      missingBindings: Array<string>
    }
    expect(missingBody.missingBindings).toContain('SNAPSHOT_KV')
    expect(missingBody.missingBindings).toContain('TUCK_RELAY_PUBLISH_TOKEN')

    const env = {
      SNAPSHOT_KV: mockKv,
      TUCK_RELAY_PUBLISH_TOKEN: PUBLISH_TOKEN,
      TUCK_RELAY_PASSPHRASE: PASSPHRASE,
      TUCK_RELAY_TOKEN_SECRET: TOKEN_SECRET,
      TUCK_RELAY_ENCRYPTION_KEY: 'worker-kv-encryption-secret-0123456789',
    }

    // Publish snapshot via Worker handler (baseUrl auto-derived from request origin)
    const snapshot = createSampleSnapshot()
    const publishRes = await worker.fetch(
      new Request('https://tuck-relay.workers.dev/api/snapshot', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${PUBLISH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(snapshot),
      }),
      env,
    )
    expect(publishRes.status).toBe(200)

    // Verify KV value is AES-256-GCM encrypted (no plaintext fields stored)
    const storedRaw = kvData.get('tuck:snapshot:v1')
    expect(storedRaw).toBeTruthy()
    expect(storedRaw).not.toContain('שופרסל')
    expect(storedRaw).not.toContain('tuck.snapshot/v1')

    // KvSnapshotStore decrypts cleanly with right key and rejects wrong key
    const kvStore = new KvSnapshotStore(mockKv, {
      encryptionSecret: env.TUCK_RELAY_ENCRYPTION_KEY,
    })
    expect(await kvStore.get()).toEqual(snapshot)

    const wrongKvStore = new KvSnapshotStore(mockKv, {
      encryptionSecret: 'wrong-secret',
    })
    await expect(wrongKvStore.get()).rejects.toThrow()

    // Protected resource metadata uses auto-derived Worker origin
    const prmRes = await worker.fetch(
      new Request(
        'https://tuck-relay.workers.dev/.well-known/oauth-protected-resource',
      ),
      env,
    )
    expect(prmRes.status).toBe(200)
    expect(await prmRes.json()).toMatchObject({
      resource: 'https://tuck-relay.workers.dev/mcp',
      authorization_servers: ['https://tuck-relay.workers.dev'],
    })

    const healthRes = await worker.fetch(
      new Request('https://tuck-relay.workers.dev/health'),
      env,
    )
    expect(await healthRes.json()).toEqual({
      ok: true,
      hasSnapshot: true,
      generatedAt: snapshot.generatedAt,
    })

    // Rotating to a same-length secret must immediately invalidate the cached app
    const rotatedPublishToken = `${PUBLISH_TOKEN.slice(0, -1)}${PUBLISH_TOKEN.endsWith('9') ? '8' : '9'}`
    expect(rotatedPublishToken.length).toBe(PUBLISH_TOKEN.length)
    const rotatedEnv = {
      ...env,
      TUCK_RELAY_PUBLISH_TOKEN: rotatedPublishToken,
    }

    const oldTokenRejected = await worker.fetch(
      new Request('https://tuck-relay.workers.dev/api/snapshot', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${PUBLISH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(snapshot),
      }),
      rotatedEnv,
    )
    expect(oldTokenRejected.status).toBe(401)

    const newTokenAccepted = await worker.fetch(
      new Request('https://tuck-relay.workers.dev/api/snapshot', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rotatedPublishToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(snapshot),
      }),
      rotatedEnv,
    )
    expect(newTokenAccepted.status).toBe(200)
  })

  it('publishes a real buildTuckSnapshot(backend) to createRelayApp and serves it over OAuth MCP tools without PII', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-relay-e2e-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'tuck.db')
    const backend = createLocalBackend({ dbPath })

    try {
      const caller = backend.createCaller()
      await caller.sync.ingestBankBatch({
        batchId: 'relay-e2e-batch-001',
        source: {
          collector: 'test',
          collectorVersion: '1.0.0',
          provider: 'hapoalim',
          mode: 'fixture',
        },
        coverage: {
          startDate: '2026-12-01',
          scrapedAt: '2026-12-28T10:00:00.000Z',
          combineInstallments: false,
        },
        accounts: [
          {
            accountNumber: '12-345-678901',
            currency: 'ILS',
            balance: 41_500,
            txns: [
              {
                type: 'normal',
                identifier: 'e2e-sal-1',
                date: '2026-12-10',
                processedDate: '2026-12-10',
                originalAmount: 24_000,
                originalCurrency: 'ILS',
                chargedAmount: 24_000,
                description: 'משכורת חודשית',
                status: 'completed',
              },
              {
                type: 'normal',
                identifier: 'e2e-groc-1',
                date: '2026-12-18',
                processedDate: '2026-12-18',
                originalAmount: -640.5,
                originalCurrency: 'ILS',
                chargedAmount: -640.5,
                description: 'שופרסל דיל 312345678 person@example.com',
                status: 'completed',
              },
            ],
          },
        ],
      })

      await caller.cashflow.upsertEarmark({
        name: 'קרן חופשה',
        monthlyContribution: 1200,
        startMonth: '2026-12',
      })

      const snapshot = buildTuckSnapshot(backend, {
        now: new Date('2026-12-29T12:00:00.000Z'),
      })

      const { app } = buildTestApp()
      const publishRes = await app.request('/api/snapshot', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${PUBLISH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(snapshot),
      })
      expect(publishRes.status).toBe(200)

      const accessToken = await runOAuthPkceFlow(app)

      const overviewRpc = await mcpJsonRpc(app, accessToken, {
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: { name: 'get_household_overview', arguments: {} },
      })
      const overviewText = (
        (overviewRpc.result?.content as Array<{ text: string }>)[0]?.text ?? ''
      )
      const overview = JSON.parse(overviewText) as {
        netWorthIls: { bankAndCashIls: number }
      }
      expect(overview.netWorthIls.bankAndCashIls).toBe(41_500)

      const searchRpc = await mcpJsonRpc(app, accessToken, {
        jsonrpc: '2.0',
        id: 102,
        method: 'tools/call',
        params: {
          name: 'search_transactions',
          arguments: { startDate: '2026-12-01', endDate: '2026-12-31' },
        },
      })
      const searchText = (
        (searchRpc.result?.content as Array<{ text: string }>)[0]?.text ?? ''
      )
      const search = JSON.parse(searchText) as {
        matchedCount: number
        transactions: Array<{ accountAlias: string; description: string }>
      }
      expect(search.matchedCount).toBe(2)
      expect(search.transactions[0]?.accountAlias).toBe('account #1')
      // Privacy boundary holds end-to-end across backend -> mcp -> relay
      expect(searchText).not.toContain('12-345-678901')
      expect(searchText).not.toContain('312345678')
      expect(searchText).not.toContain('person@example.com')
    } finally {
      backend.close()
    }
  })
})
