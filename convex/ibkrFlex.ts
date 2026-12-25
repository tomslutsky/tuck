import { ConvexError, v } from 'convex/values'
import { parseIbkrFlexXml } from '../packages/shared/src/investments'
import { internal } from './_generated/api'
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server'
import { sha256Hex } from './rawIngestionSchema'
import type { Doc, Id } from './_generated/dataModel'

const IBKR_FLEX_SEND_REQUEST_URL =
  'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest'
const IBKR_FLEX_GET_STATEMENT_URL =
  'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement'
const IBKR_USER_AGENT = 'FamFin/1.0'

function extractXmlTag(xml: string, tagName: string): string | undefined {
  const match = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`).exec(
    xml,
  )
  return match ? match[1].trim() : undefined
}

export const getEnabledIbkrConnections = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query('ibkrConnections')
      .withIndex('by_enabled', (q) => q.eq('enabled', true))
      .take(50)
  },
})

export const getIbkrConnectionForHousehold = internalQuery({
  args: { householdId: v.id('households') },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('ibkrConnections')
      .withIndex('by_householdId', (q) => q.eq('householdId', args.householdId))
      .first()
  },
})

export const getIbkrConnectionById = internalQuery({
  args: { connectionId: v.id('ibkrConnections') },
  handler: async (ctx, args) => {
    return await ctx.db.get('ibkrConnections', args.connectionId)
  },
})

export const updateIbkrConnectionStatus = internalMutation({
  args: {
    connectionId: v.id('ibkrConnections'),
    status: v.union(v.literal('ok'), v.literal('error'), v.literal('running')),
    lastError: v.optional(v.string()),
    lastSyncAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch('ibkrConnections', args.connectionId, {
      lastSyncStatus: args.status,
      lastError: args.lastError,
      lastSyncAt: args.lastSyncAt,
      updatedAt: Date.now(),
    })
  },
})

type SyncSingleResult = {
  skipped: boolean
  batchId?: string
  status?: 'ingested' | 'duplicate' | 'conflict'
}

export const syncIbkrConnection = internalAction({
  args: {
    connectionId: v.id('ibkrConnections'),
    force: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<SyncSingleResult> => {
    const conn: Doc<'ibkrConnections'> | null = await ctx.runQuery(
      internal.ibkrFlex.getIbkrConnectionById,
      { connectionId: args.connectionId },
    )
    if (!conn || (!conn.enabled && !args.force)) {
      return { skipped: true }
    }

    await ctx.runMutation(internal.ibkrFlex.updateIbkrConnectionStatus, {
      connectionId: conn._id,
      status: 'running',
      lastError: undefined,
    })

    try {
      const sendUrl = new URL(IBKR_FLEX_SEND_REQUEST_URL)
      sendUrl.searchParams.set('t', conn.flexToken)
      sendUrl.searchParams.set('q', conn.flexQueryId)
      sendUrl.searchParams.set('v', '3')

      const sendRes = await fetch(sendUrl.toString(), {
        method: 'GET',
        headers: { 'User-Agent': IBKR_USER_AGENT },
      })
      if (!sendRes.ok) {
        throw new Error(`IBKR SendRequest HTTP ${sendRes.status}`)
      }
      const sendXml = await sendRes.text()
      const sendStatus = extractXmlTag(sendXml, 'Status')
      if (sendStatus?.toLowerCase() !== 'success') {
        const code = extractXmlTag(sendXml, 'ErrorCode') ?? 'UNKNOWN'
        const msg =
          extractXmlTag(sendXml, 'ErrorMessage') ?? 'SendRequest failed'
        throw new Error(`IBKR SendRequest failed (${code}): ${msg}`)
      }

      const referenceCode = extractXmlTag(sendXml, 'ReferenceCode')
      if (!referenceCode) {
        throw new Error('IBKR SendRequest did not return ReferenceCode')
      }

      // Poll GetStatement with brief backoff in case IBKR is still generating (1019)
      const getUrl = new URL(IBKR_FLEX_GET_STATEMENT_URL)
      getUrl.searchParams.set('t', conn.flexToken)
      getUrl.searchParams.set('q', referenceCode)
      getUrl.searchParams.set('v', '3')

      let statementXml = ''
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 1500 : 2500))
        const statementRes = await fetch(getUrl.toString(), {
          method: 'GET',
          headers: { 'User-Agent': IBKR_USER_AGENT },
        })
        if (!statementRes.ok) {
          throw new Error(`IBKR GetStatement HTTP ${statementRes.status}`)
        }
        statementXml = await statementRes.text()
        const stmtStatus = extractXmlTag(statementXml, 'Status')
        const stmtCode = extractXmlTag(statementXml, 'ErrorCode')
        if (stmtStatus?.toLowerCase() === 'fail' && stmtCode === '1019' && attempt < 3) {
          continue
        }
        break
      }

      const parsed = parseIbkrFlexXml(statementXml)
      const payloadHash = await sha256Hex(statementXml)
      const rawFileStorageId = await ctx.storage.store(
        new Blob([statementXml], { type: 'application/xml' }),
      )

      const result = await ctx.runMutation(
        internal.investments.persistBrokerageBatch,
        {
          householdId: conn.householdId,
          batchId: `ibkr-flex:${conn.flexQueryId}:${payloadHash.slice(0, 16)}`,
          payloadHash,
          transport: 'convex-cron',
          rawFileStorageId,
          source: {
            collector: 'ibkr-flex',
            collectorVersion: '1.0.0',
            provider: 'ibkr',
            mode: 'live',
          },
          scrapedAt: new Date().toISOString(),
          payload: parsed,
        },
      )

      await ctx.runMutation(internal.ibkrFlex.updateIbkrConnectionStatus, {
        connectionId: conn._id,
        status: 'ok',
        lastError: undefined,
        lastSyncAt: Date.now(),
      })

      return {
        skipped: false,
        batchId: result.batchId,
        status: result.status,
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown IBKR Flex sync error'
      await ctx.runMutation(internal.ibkrFlex.updateIbkrConnectionStatus, {
        connectionId: conn._id,
        status: 'error',
        lastError: message,
      })
      throw error
    }
  },
})

export const syncAllIbkrConnections = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ total: number; succeeded: number; failed: number }> => {
    const connections: Array<Doc<'ibkrConnections'>> = await ctx.runQuery(
      internal.ibkrFlex.getEnabledIbkrConnections,
      {},
    )
    let succeeded = 0
    let failed = 0
    for (const conn of connections) {
      try {
        await ctx.runAction(internal.ibkrFlex.syncIbkrConnection, {
          connectionId: conn._id,
        })
        succeeded++
      } catch {
        failed++
      }
    }
    return { total: connections.length, succeeded, failed }
  },
})

export const triggerMyIbkrSync = action({
  args: {},
  handler: async (ctx): Promise<SyncSingleResult> => {
    const householdId: Id<'households'> | null = await ctx.runQuery(
      internal.investments.getAuthenticatedHouseholdForAction,
      {},
    )
    if (!householdId) {
      throw new ConvexError('Unauthorized')
    }
    const conn: Doc<'ibkrConnections'> | null = await ctx.runQuery(
      internal.ibkrFlex.getIbkrConnectionForHousehold,
      { householdId },
    )
    if (!conn) {
      throw new ConvexError('No IBKR Flex connection configured')
    }
    return await ctx.runAction(internal.ibkrFlex.syncIbkrConnection, {
      connectionId: conn._id,
      force: true,
    })
  },
})
