import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  brokerageActivityTypeValidator,
  equityGrantTypeValidator,
  equityTrancheStatusValidator,
  ingestionPayloadKindValidator,
  ingestionTransportValidator,
  investmentProviderValidator,
  investmentSourceMetadataValidator,
  positionRestrictionStatusValidator,
} from './investmentSchema'
import {
  autoCategorySourceValidator,
  cardTypeValidator,
  coverageMetadataValidator,
  futureDebitValidator,
  householdAnnotationValidator,
  installmentsValidator,
  providerValidator,
  rawAccountInputValidator,
  reconciliationStatsValidator,
  reconciliationStatusValidator,
  sourceMetadataValidator,
  transactionStatusValidator,
  transactionTypeValidator,
} from './rawIngestionSchema'

export default defineSchema({
  users: defineTable({}),

  households: defineTable({
    name: v.string(),
    createdBy: v.id('users'),
    createdAt: v.number(),
  }),

  householdMembers: defineTable({
    householdId: v.id('households'),
    userId: v.id('users'),
    role: v.union(v.literal('owner'), v.literal('member')),
    joinedAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_householdId', ['householdId']),

  companionApiKeys: defineTable({
    householdId: v.id('households'),
    userId: v.id('users'),
    label: v.string(),
    keyPrefix: v.string(),
    tokenHash: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_householdId', ['householdId']),

  companionLinkCodes: defineTable({
    householdId: v.id('households'),
    userId: v.id('users'),
    codeHash: v.string(),
    label: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
  }).index('by_codeHash', ['codeHash']),

  numbers: defineTable({
    value: v.number(),
  }),

  rawIngestionBatches: defineTable({
    householdId: v.optional(v.id('households')),
    batchId: v.string(),
    payloadHash: v.string(),
    payloadKind: v.optional(ingestionPayloadKindValidator),
    transport: v.optional(ingestionTransportValidator),
    rawFileStorageId: v.optional(v.id('_storage')),
    rawAccounts: v.optional(v.array(rawAccountInputValidator)),
    receivedAt: v.number(),
    source: v.union(sourceMetadataValidator, investmentSourceMetadataValidator),
    coverage: coverageMetadataValidator,
    accountCount: v.number(),
    transactionCount: v.number(),
    futureDebits: v.optional(v.array(futureDebitValidator)),
    reconciliationStatus: v.optional(reconciliationStatusValidator),
    reconciledAt: v.optional(v.number()),
    reconcilerVersion: v.optional(v.number()),
    reconciliationStats: v.optional(reconciliationStatsValidator),
    reconciliationError: v.optional(v.string()),
  })
    .index('by_batchId', ['batchId'])
    .index('by_provider_receivedAt', ['source.provider', 'receivedAt'])
    .index('by_householdId_provider_receivedAt', [
      'householdId',
      'source.provider',
      'receivedAt',
    ])
    .index('by_householdId_receivedAt', ['householdId', 'receivedAt']),

  normalizedAccounts: defineTable({
    householdId: v.optional(v.id('households')),
    provider: providerValidator,
    accountNumber: v.string(),
    currency: v.optional(v.string()),
    balance: v.optional(v.number()),
    balanceDate: v.optional(v.string()),
    cardFrame: v.optional(v.number()),
    cardType: v.optional(cardTypeValidator),
    savingsAccount: v.optional(v.boolean()),
    earliestCoveredDate: v.optional(v.string()),
    latestCoveredDate: v.optional(v.string()),
    lastSuccessfulSyncAt: v.number(),
    lastBatchDocId: v.id('rawIngestionBatches'),
    updatedAt: v.number(),
  })
    .index('by_provider_accountNumber', ['provider', 'accountNumber'])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_provider', ['provider'])
    .index('by_householdId_provider_accountNumber', [
      'householdId',
      'provider',
      'accountNumber',
    ])
    // eslint-disable-next-line @convex-dev/no-duplicate-indexes
    .index('by_householdId', ['householdId']),

  normalizedTransactions: defineTable({
    householdId: v.optional(v.id('households')),
    provider: providerValidator,
    accountNumber: v.string(),
    dedupKey: v.string(),
    externalId: v.optional(v.string()),
    type: transactionTypeValidator,
    date: v.string(),
    processedDate: v.string(),
    originalAmount: v.number(),
    originalCurrency: v.string(),
    chargedAmount: v.number(),
    chargedCurrency: v.optional(v.string()),
    description: v.string(),
    memo: v.optional(v.string()),
    status: transactionStatusValidator,
    installments: v.optional(installmentsValidator),
    providerCategory: v.optional(v.string()),
    merchantKey: v.optional(v.string()),
    autoCategory: v.optional(v.string()),
    autoCategorySource: v.optional(autoCategorySourceValidator),
    autoExcluded: v.optional(v.boolean()),
    firstSeenBatchDocId: v.id('rawIngestionBatches'),
    lastSeenBatchDocId: v.id('rawIngestionBatches'),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    updatedAt: v.number(),
    household: v.optional(householdAnnotationValidator),
  })
    .index('by_provider_accountNumber_dedupKey', [
      'provider',
      'accountNumber',
      'dedupKey',
    ])
    .index('by_provider_accountNumber_date', [
      'provider',
      'accountNumber',
      'date',
    ])
    .index('by_date', ['date'])
    .index('by_householdId_provider_accountNumber_dedupKey', [
      'householdId',
      'provider',
      'accountNumber',
      'dedupKey',
    ])
    .index('by_householdId_provider_accountNumber_date', [
      'householdId',
      'provider',
      'accountNumber',
      'date',
    ])
    .index('by_householdId_date', ['householdId', 'date'])
    .index('by_householdId_merchantKey', ['householdId', 'merchantKey']),

  categoryRules: defineTable({
    householdId: v.id('households'),
    matchKey: v.string(),
    sampleDescription: v.string(),
    category: v.string(),
    excluded: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_householdId_matchKey', ['householdId', 'matchKey']),

  // -------------------------------------------------------------------------
  // Stage 2: Brokerage & Equity Awards (IBKR, Schwab EAC, Israeli Trustee)
  // -------------------------------------------------------------------------

  normalizedBrokerageAccounts: defineTable({
    householdId: v.id('households'),
    provider: investmentProviderValidator,
    accountNumber: v.string(),
    baseCurrency: v.string(),
    navInBase: v.optional(v.number()),
    navDate: v.optional(v.string()),
    earliestCoveredDate: v.optional(v.string()),
    latestCoveredDate: v.optional(v.string()),
    lastSuccessfulSyncAt: v.number(),
    lastBatchDocId: v.id('rawIngestionBatches'),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_householdId_provider_accountNumber', [
      'householdId',
      'provider',
      'accountNumber',
    ]),

  normalizedCashBalances: defineTable({
    householdId: v.id('households'),
    provider: investmentProviderValidator,
    accountNumber: v.string(),
    currency: v.string(),
    endingCash: v.number(),
    settledCash: v.optional(v.number()),
    accruedDividends: v.optional(v.number()),
    asOfDate: v.string(),
    lastBatchDocId: v.id('rawIngestionBatches'),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_householdId_provider_account_currency', [
      'householdId',
      'provider',
      'accountNumber',
      'currency',
    ]),

  normalizedPositions: defineTable({
    householdId: v.id('households'),
    provider: investmentProviderValidator,
    accountNumber: v.string(),
    symbol: v.string(),
    isin: v.optional(v.string()),
    assetCategory: v.optional(v.string()),
    description: v.optional(v.string()),
    currency: v.string(),
    quantity: v.number(),
    multiplier: v.optional(v.number()),
    markPrice: v.optional(v.number()),
    marketValue: v.number(),
    costBasis: v.optional(v.number()),
    unrealizedPnl: v.optional(v.number()),
    asOfDate: v.string(),
    restrictionStatus: positionRestrictionStatusValidator,
    lastBatchDocId: v.id('rawIngestionBatches'),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_householdId_provider_account_symbol', [
      'householdId',
      'provider',
      'accountNumber',
      'symbol',
    ]),

  normalizedBrokerageActivities: defineTable({
    householdId: v.id('households'),
    provider: investmentProviderValidator,
    accountNumber: v.string(),
    dedupKey: v.string(),
    externalId: v.optional(v.string()),
    activityType: brokerageActivityTypeValidator,
    date: v.string(),
    settlementDate: v.optional(v.string()),
    symbol: v.optional(v.string()),
    quantity: v.optional(v.number()),
    price: v.optional(v.number()),
    amount: v.number(),
    currency: v.string(),
    fee: v.optional(v.number()),
    fxRateToBase: v.optional(v.number()),
    description: v.string(),
    firstSeenBatchDocId: v.id('rawIngestionBatches'),
    lastSeenBatchDocId: v.id('rawIngestionBatches'),
    updatedAt: v.number(),
  })
    .index('by_householdId_date', ['householdId', 'date'])
    .index('by_householdId_provider_account_dedupKey', [
      'householdId',
      'provider',
      'accountNumber',
      'dedupKey',
    ]),

  fxRateSnapshots: defineTable({
    householdId: v.optional(v.id('households')),
    provider: v.union(investmentProviderValidator, v.literal('boi')),
    fromCurrency: v.string(),
    toCurrency: v.string(),
    rate: v.number(),
    reportDate: v.string(),
    lastBatchDocId: v.optional(v.id('rawIngestionBatches')),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_householdId_pair_date', [
      'householdId',
      'fromCurrency',
      'toCurrency',
      'reportDate',
    ]),

  equityGrants: defineTable({
    householdId: v.id('households'),
    provider: v.union(v.literal('schwab'), v.literal('trustee')),
    grantId: v.string(),
    employerSymbol: v.string(),
    grantType: equityGrantTypeValidator,
    grantDate: v.optional(v.string()),
    totalShares: v.number(),
    vestedShares: v.number(),
    unvestedShares: v.number(),
    soldShares: v.number(),
    section102LockupDate: v.optional(v.string()),
    trusteeName: v.optional(v.string()),
    notes: v.optional(v.string()),
    lastBatchDocId: v.optional(v.id('rawIngestionBatches')),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_householdId_grantId', ['householdId', 'grantId']),

  equityVestingTranches: defineTable({
    householdId: v.id('households'),
    grantDocId: v.id('equityGrants'),
    grantId: v.string(),
    vestDate: v.string(),
    shares: v.number(),
    status: equityTrancheStatusValidator,
    fmvAtVest: v.optional(v.number()),
    currency: v.optional(v.string()),
    taxWithheldShares: v.optional(v.number()),
    taxWithheldAmount: v.optional(v.number()),
    netSharesDelivered: v.optional(v.number()),
    section102ReleaseDate: v.optional(v.string()),
    lastBatchDocId: v.optional(v.id('rawIngestionBatches')),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_grantDocId', ['grantDocId'])
    .index('by_householdId_grantId_vestDate', [
      'householdId',
      'grantId',
      'vestDate',
    ]),

  ibkrConnections: defineTable({
    householdId: v.id('households'),
    label: v.string(),
    flexQueryId: v.string(),
    flexToken: v.string(),
    enabled: v.boolean(),
    lastSyncAt: v.optional(v.number()),
    lastSyncStatus: v.optional(
      v.union(v.literal('ok'), v.literal('error'), v.literal('running')),
    ),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_householdId', ['householdId'])
    .index('by_enabled', ['enabled']),
})
