import { parseIbkrFlexXml } from '@famfin/shared'
import { eq } from 'drizzle-orm'
import { ibkrConnections } from './schema.ts'
import type { BlobStore } from './blobStore.ts'
import type { BackendDatabase } from './db.ts'
import type { HouseholdService } from './householdService.ts'
import type { InvestmentsService } from './investmentsService.ts'
import type { BackendSecretStore } from './secretStore.ts'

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

export interface SyncIbkrResult {
  skipped: boolean
  batchId?: string
  status?: 'ingested' | 'duplicate' | 'conflict'
}

export function createIbkrFlexService(
  backendDb: BackendDatabase,
  householdService: HouseholdService,
  investmentsService: InvestmentsService,
  blobStore: BlobStore,
  secretStore: BackendSecretStore,
  fetchFn: typeof fetch = fetch,
) {
  function updateStatus(
    connectionId: string,
    status: 'ok' | 'error' | 'running',
    lastError?: string,
    lastSyncAt?: number,
  ) {
    backendDb.writeTransaction((db) => {
      db.update(ibkrConnections)
        .set({
          lastSyncStatus: status,
          lastError: lastError ?? null,
          ...(lastSyncAt !== undefined ? { lastSyncAt } : {}),
          updatedAt: Date.now(),
        })
        .where(eq(ibkrConnections.id, connectionId))
        .run()
    })
  }

  async function syncIbkrConnection(
    options: { force?: boolean } = {},
  ): Promise<SyncIbkrResult> {
    const householdId = householdService.getHouseholdId()
    const conn = backendDb.db
      .select()
      .from(ibkrConnections)
      .where(eq(ibkrConnections.householdId, householdId))
      .get()

    if (!conn) {
      if (options.force) {
        throw new Error('No IBKR Flex connection configured')
      }
      return { skipped: true }
    }
    if (!conn.enabled && !options.force) {
      return { skipped: true }
    }

    const flexToken = await secretStore.get(conn.secretKey)
    if (!flexToken) {
      throw new Error('IBKR Flex token not found in OS Keychain')
    }

    updateStatus(conn.id, 'running')

    try {
      const sendUrl = new URL(IBKR_FLEX_SEND_REQUEST_URL)
      sendUrl.searchParams.set('t', flexToken)
      sendUrl.searchParams.set('q', conn.flexQueryId)
      sendUrl.searchParams.set('v', '3')

      const sendRes = await fetchFn(sendUrl.toString(), {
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

      const getUrl = new URL(IBKR_FLEX_GET_STATEMENT_URL)
      getUrl.searchParams.set('t', flexToken)
      getUrl.searchParams.set('q', referenceCode)
      getUrl.searchParams.set('v', '3')

      let statementXml = ''
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((resolve) =>
          setTimeout(resolve, attempt === 0 ? 1500 : 2500),
        )
        const statementRes = await fetchFn(getUrl.toString(), {
          method: 'GET',
          headers: { 'User-Agent': IBKR_USER_AGENT },
        })
        if (!statementRes.ok) {
          throw new Error(`IBKR GetStatement HTTP ${statementRes.status}`)
        }
        statementXml = await statementRes.text()
        const stmtStatus = extractXmlTag(statementXml, 'Status')
        const stmtCode = extractXmlTag(statementXml, 'ErrorCode')
        if (
          stmtStatus?.toLowerCase() === 'fail' &&
          stmtCode === '1019' &&
          attempt < 3
        ) {
          continue
        }
        break
      }

      const parsed = parseIbkrFlexXml(statementXml)
      const blob = blobStore.put(statementXml, 'xml')

      const result = investmentsService.persistBrokerageBatch({
        batchId: `ibkr-flex:${conn.flexQueryId}:${blob.hash.slice(0, 16)}`,
        payloadHash: blob.hash,
        transport: 'local-cron',
        rawBlobPath: blob.relativePath,
        source: {
          collector: 'ibkr-flex',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: 'live',
        },
        scrapedAt: new Date().toISOString(),
        payload: parsed,
      })

      updateStatus(conn.id, 'ok', undefined, Date.now())

      return {
        skipped: false,
        batchId: result.batchId,
        status: result.status,
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown IBKR Flex sync error'
      updateStatus(conn.id, 'error', message)
      throw error
    }
  }

  return {
    syncIbkrConnection,
  }
}

export type IbkrFlexService = ReturnType<typeof createIbkrFlexService>
