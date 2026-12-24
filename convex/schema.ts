import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  cardTypeValidator,
  coverageMetadataValidator,
  futureDebitValidator,
  householdAnnotationValidator,
  installmentsValidator,
  providerValidator,
  rawAccountFields,
  rawTransactionInputValidator,
  reconciliationStatsValidator,
  reconciliationStatusValidator,
  sourceMetadataValidator,
  transactionStatusValidator,
  transactionTypeValidator,
} from './rawIngestionSchema'

export default defineSchema({
  users: defineTable({}),

  numbers: defineTable({
    value: v.number(),
  }),

  rawIngestionBatches: defineTable({
    batchId: v.string(),
    payloadHash: v.string(),
    receivedAt: v.number(),
    source: sourceMetadataValidator,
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
    .index('by_provider_receivedAt', ['source.provider', 'receivedAt']),

  rawAccountSnapshots: defineTable({
    batchDocId: v.id('rawIngestionBatches'),
    batchId: v.string(),
    receivedAt: v.number(),
    provider: providerValidator,
    ...rawAccountFields,
    transactionCount: v.number(),
  })
    .index('by_batchDocId', ['batchDocId'])
    .index('by_provider_accountNumber', ['provider', 'accountNumber']),

  rawTransactions: defineTable({
    batchDocId: v.id('rawIngestionBatches'),
    batchId: v.string(),
    accountSnapshotId: v.id('rawAccountSnapshots'),
    receivedAt: v.number(),
    provider: providerValidator,
    accountNumber: v.string(),
    indexInAccount: v.number(),
    ...rawTransactionInputValidator.fields,
  })
    .index('by_batchDocId', ['batchDocId'])
    .index('by_accountSnapshotId', ['accountSnapshotId'])
    .index('by_provider_accountNumber_date', [
      'provider',
      'accountNumber',
      'date',
    ]),

  normalizedAccounts: defineTable({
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
    .index('by_provider', ['provider']),

  normalizedTransactions: defineTable({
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
    .index('by_date', ['date']),
})
