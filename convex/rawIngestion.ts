import { v } from 'convex/values'
import {
  MAX_REQUEST_BODY_BYTES,
  rawIngestionPayloadSchema,
} from '../packages/shared/src/rawIngestion'
import { env, httpAction, internalMutation } from './_generated/server'
import { internal } from './_generated/api'
import {
  computePayloadHash,
  coverageMetadataValidator,
  extractBearerToken,
  futureDebitValidator,
  rawAccountInputValidator,
  sourceMetadataValidator,
  timingSafeTokenEqual,
} from './rawIngestionSchema'

const persistResultValidator = v.object({
  status: v.union(
    v.literal('ingested'),
    v.literal('duplicate'),
    v.literal('conflict'),
  ),
  batchId: v.string(),
  batchDocId: v.id('rawIngestionBatches'),
  receivedAt: v.number(),
  accountCount: v.number(),
  transactionCount: v.number(),
})

export const persistRawIngestionBatch = internalMutation({
  args: {
    batchId: v.string(),
    payloadHash: v.string(),
    source: sourceMetadataValidator,
    coverage: coverageMetadataValidator,
    accounts: v.array(rawAccountInputValidator),
    futureDebits: v.optional(v.array(futureDebitValidator)),
  },
  returns: persistResultValidator,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('rawIngestionBatches')
      .withIndex('by_batchId', (q) => q.eq('batchId', args.batchId))
      .unique()

    if (existing) {
      const status: 'duplicate' | 'conflict' =
        existing.payloadHash === args.payloadHash ? 'duplicate' : 'conflict'
      return {
        status,
        batchId: existing.batchId,
        batchDocId: existing._id,
        receivedAt: existing.receivedAt,
        accountCount: existing.accountCount,
        transactionCount: existing.transactionCount,
      }
    }

    const receivedAt = Date.now()
    const accountCount = args.accounts.length
    const transactionCount = args.accounts.reduce(
      (sum, account) => sum + account.txns.length,
      0,
    )

    const batchDocId = await ctx.db.insert('rawIngestionBatches', {
      batchId: args.batchId,
      payloadHash: args.payloadHash,
      receivedAt,
      source: args.source,
      coverage: args.coverage,
      accountCount,
      transactionCount,
      futureDebits: args.futureDebits,
      reconciliationStatus: 'pending',
    })

    for (const { txns, ...account } of args.accounts) {
      const accountSnapshotId = await ctx.db.insert('rawAccountSnapshots', {
        batchDocId,
        batchId: args.batchId,
        receivedAt,
        provider: args.source.provider,
        ...account,
        transactionCount: txns.length,
      })

      for (const [index, txn] of txns.entries()) {
        await ctx.db.insert('rawTransactions', {
          batchDocId,
          batchId: args.batchId,
          accountSnapshotId,
          receivedAt,
          provider: args.source.provider,
          accountNumber: account.accountNumber,
          indexInAccount: index,
          ...txn,
        })
      }
    }

    await ctx.scheduler.runAfter(0, internal.reconciliation.reconcileBatch, {
      batchDocId,
    })

    return {
      status: 'ingested' as const,
      batchId: args.batchId,
      batchDocId,
      receivedAt,
      accountCount,
      transactionCount,
    }
  },
})

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

export const ingestRawFinancialRecords = httpAction(async (ctx, request) => {
  const configuredToken = env.FAMFIN_INGEST_TOKEN?.trim()
  if (!configuredToken) {
    return jsonResponse(
      { error: 'Raw ingestion is not configured on this deployment' },
      503,
    )
  }

  const providedToken = extractBearerToken(request)
  if (
    !providedToken ||
    !(await timingSafeTokenEqual(providedToken, configuredToken))
  ) {
    return jsonResponse({ error: 'Unauthorized' }, 401, {
      'www-authenticate': 'Bearer',
    })
  }

  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return jsonResponse({ error: 'Content-Type must be application/json' }, 415)
  }

  const declaredLength = request.headers.get('content-length')
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (
      Number.isFinite(parsedLength) &&
      parsedLength > MAX_REQUEST_BODY_BYTES
    ) {
      return jsonResponse(
        { error: 'Payload exceeds maximum allowed size' },
        413,
      )
    }
  }

  const rawBody = await request.text()
  const actualBytes = new TextEncoder().encode(rawBody).byteLength
  if (actualBytes > MAX_REQUEST_BODY_BYTES) {
    return jsonResponse({ error: 'Payload exceeds maximum allowed size' }, 413)
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawBody)
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400)
  }

  const validation = rawIngestionPayloadSchema.safeParse(parsedJson)
  if (!validation.success) {
    return jsonResponse({ error: 'Validation failed' }, 400)
  }

  const payload = validation.data
  const payloadHash = await computePayloadHash(payload)
  const result = await ctx.runMutation(
    internal.rawIngestion.persistRawIngestionBatch,
    { ...payload, payloadHash },
  )

  if (result.status === 'conflict') {
    return jsonResponse(
      { error: 'Batch ID already used for different records' },
      409,
    )
  }
  return jsonResponse(result, result.status === 'ingested' ? 201 : 200)
})
