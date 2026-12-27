import { parseIbkrFlexXml } from '@famfin/shared'
import { defineAction } from './server.ts'
import type { BrokerageIngestionPayload } from '@famfin/shared'

const IBKR_FLEX_SEND_REQUEST_URL =
  'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest'
const IBKR_FLEX_GET_STATEMENT_URL =
  'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/GetStatement'
const IBKR_USER_AGENT = 'FamFin/1.0'

function extractXmlTag(xml: string, tagName: string): string | undefined {
  const match = new RegExp(
    `<${tagName}\\b[^>]*>([\\s\\S]*?)</${tagName}>`,
  ).exec(xml)
  return match ? match[1].trim() : undefined
}

export interface SyncIbkrResult {
  skipped: boolean
  batchId?: string
  status?: 'ingested' | 'duplicate' | 'conflict'
}

export type FetchIbkrFlexXmlResult =
  | {
      status: 'ok'
      statementXml: string
      parsed: BrokerageIngestionPayload
    }
  | {
      status: 'request' | 'retry' | 'report'
    }

export const saveSecret = defineAction(
  async (ctx, input: { key: string; value: string }): Promise<void> => {
    await ctx.secrets.set(input.key, input.value)
  },
)

export const readSecret = defineAction(
  async (ctx, input: { key: string }): Promise<string | null> => {
    return await ctx.secrets.get(input.key)
  },
)

export const fetchIbkrFlexXml = defineAction(
  async (
    ctx,
    input: { flexQueryId: string; flexToken: string },
  ): Promise<FetchIbkrFlexXmlResult> => {
    const signal = AbortSignal.timeout(30000)
    let stage: 'request' | 'retry' | 'report' = 'request'
    try {
      const sendUrl = new URL(IBKR_FLEX_SEND_REQUEST_URL)
      sendUrl.searchParams.set('t', input.flexToken)
      sendUrl.searchParams.set('q', input.flexQueryId)
      sendUrl.searchParams.set('v', '3')

      const sendRes = await ctx.fetch(sendUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        signal,
        headers: { 'User-Agent': IBKR_USER_AGENT },
      })
      if (!sendRes.ok) {
        throw new Error(`IBKR SendRequest HTTP ${sendRes.status}`)
      }
      const sendXml = await sendRes.text()
      const sendStatus = extractXmlTag(sendXml, 'Status')
      if (sendStatus?.toLowerCase() !== 'success') {
        throw new Error('IBKR rejected the Flex request')
      }

      const referenceCode = extractXmlTag(sendXml, 'ReferenceCode')
      if (!referenceCode) {
        throw new Error('IBKR SendRequest did not return ReferenceCode')
      }

      stage = 'retry'
      const getUrl = new URL(IBKR_FLEX_GET_STATEMENT_URL)
      getUrl.searchParams.set('t', input.flexToken)
      getUrl.searchParams.set('q', referenceCode)
      getUrl.searchParams.set('v', '3')

      let statementXml = ''
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((resolve) =>
          setTimeout(resolve, attempt === 0 ? 1500 : 2500),
        )
        const statementRes = await ctx.fetch(getUrl.toString(), {
          method: 'GET',
          redirect: 'error',
          signal,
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

      if (extractXmlTag(statementXml, 'ErrorCode') === '1019') {
        throw new Error('IBKR report is still being prepared')
      }
      stage = 'report'
      const parsed = parseIbkrFlexXml(statementXml)
      return { status: 'ok' as const, statementXml, parsed }
    } catch {
      // Provider messages and request URLs may contain the Flex token.
      return { status: signal.aborted ? ('retry' as const) : stage }
    }
  },
)
