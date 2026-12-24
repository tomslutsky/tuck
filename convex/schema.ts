import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  coverageMetadataValidator,
  futureDebitValidator,
  providerValidator,
  rawAccountFields,
  rawTransactionInputValidator,
  sourceMetadataValidator,
} from './rawIngestionSchema'

export default defineSchema({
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
})
