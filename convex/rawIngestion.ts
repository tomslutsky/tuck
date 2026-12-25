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
    householdId: v.optional(v.id('households')),
    batchId: v.string(),
    payloadHash: v.string(),
    rawFileStorageId: v.optional(v.id('_storage')),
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
      householdId: args.householdId,
      batchId: args.batchId,
      payloadHash: args.payloadHash,
      payloadKind: 'bank',
      transport: 'companion',
      rawFileStorageId: args.rawFileStorageId,
      rawAccounts: args.accounts,
      receivedAt,
      source: args.source,
      coverage: args.coverage,
      accountCount,
      transactionCount,
      futureDebits: args.futureDebits,
      reconciliationStatus: 'pending',
    })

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
  const providedToken = extractBearerToken(request)
  const configuredToken = env.FAMFIN_INGEST_TOKEN?.trim()

  let householdId = undefined
  if (providedToken?.startsWith('ffk_')) {
    const keyMatch = await ctx.runMutation(
      internal.companionKeys.verifyCompanionApiKey,
      { token: providedToken },
    )
    if (!keyMatch) {
      return jsonResponse({ error: 'Unauthorized' }, 401, {
        'www-authenticate': 'Bearer',
      })
    }
    householdId = keyMatch.householdId
  } else {
    if (!configuredToken) {
      return jsonResponse(
        { error: 'Raw ingestion is not configured on this deployment' },
        503,
      )
    }
    if (
      !providedToken ||
      !(await timingSafeTokenEqual(providedToken, configuredToken))
    ) {
      return jsonResponse({ error: 'Unauthorized' }, 401, {
        'www-authenticate': 'Bearer',
      })
    }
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
  const rawFileStorageId = await ctx.storage.store(
    new Blob([rawBody], { type: 'application/json' }),
  )
  const result = await ctx.runMutation(
    internal.rawIngestion.persistRawIngestionBatch,
    { ...payload, payloadHash, rawFileStorageId, householdId },
  )

  if (result.status === 'conflict') {
    return jsonResponse(
      { error: 'Batch ID already used for different records' },
      409,
    )
  }
  return jsonResponse(result, result.status === 'ingested' ? 201 : 200)
})
