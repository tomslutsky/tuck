import { createFamFinMcpServer } from '@famfin/mcp/server'
import { safeParseFamfinSnapshot } from '@famfin/shared'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { Hono } from 'hono'
import {
  constantTimeEqual,
  createOAuthRoutes,
  extractBearerToken,
  verifyAccessToken,
} from './oauth.ts'
import { createSnapshotReadAdapter } from './snapshotAdapter.ts'
import type { SnapshotStore } from './store.ts'

export interface RelayAppOptions {
  baseUrl: string
  publishToken: string
  passphrase: string
  tokenSecret: string
  store: SnapshotStore
  accessTokenTtlSeconds?: number
  authCodeTtlSeconds?: number
  authorizeMaxAttempts?: number
  authorizeWindowMs?: number
  trustedIpHeader?: string
  now?: () => number
}

const MAX_SNAPSHOT_BODY_BYTES = 16 * 1024 * 1024

export function createRelayApp(options: RelayAppOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const app = new Hono()
  const snapshotAdapter = createSnapshotReadAdapter(options.store)

  app.get('/health', async (c) => {
    const snapshot = await options.store.get()
    return c.json({
      ok: true,
      hasSnapshot: snapshot !== null,
      generatedAt: snapshot?.generatedAt ?? null,
    })
  })

  app.post('/api/snapshot', async (c) => {
    const token = extractBearerToken(c.req.header('authorization'))
    if (!token || !constantTimeEqual(token, options.publishToken)) {
      c.header('WWW-Authenticate', 'Bearer realm="famfin-snapshot-publish"')
      return c.json({ error: 'Unauthorized' }, 401)
    }

    const contentLengthHeader = c.req.header('content-length')
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader)
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_SNAPSHOT_BODY_BYTES
      ) {
        return c.json({ error: 'Snapshot payload exceeds size limit' }, 413)
      }
    }

    let body: unknown
    try {
      const text = await c.req.text()
      if (Buffer.byteLength(text, 'utf8') > MAX_SNAPSHOT_BODY_BYTES) {
        return c.json({ error: 'Snapshot payload exceeds size limit' }, 413)
      }
      body = JSON.parse(text)
    } catch {
      return c.json({ error: 'Request body must be valid JSON' }, 400)
    }

    const parsed = safeParseFamfinSnapshot(body)
    if (!parsed.success) {
      return c.json(
        {
          error: 'Invalid Tuck snapshot payload',
          issues: parsed.error.issues.slice(0, 20),
        },
        400,
      )
    }

    await options.store.set(parsed.data)
    return c.json({
      ok: true,
      generatedAt: parsed.data.generatedAt,
    })
  })

  app.route(
    '/',
    createOAuthRoutes({
      baseUrl,
      passphrase: options.passphrase,
      tokenSecret: options.tokenSecret,
      accessTokenTtlSeconds: options.accessTokenTtlSeconds,
      authCodeTtlSeconds: options.authCodeTtlSeconds,
      authorizeMaxAttempts: options.authorizeMaxAttempts,
      authorizeWindowMs: options.authorizeWindowMs,
      trustedIpHeader: options.trustedIpHeader,
      now: options.now,
    }),
  )

  app.all('/mcp', async (c) => {
    const token = extractBearerToken(c.req.header('authorization'))
    const auth = token
      ? verifyAccessToken(token, {
          baseUrl,
          tokenSecret: options.tokenSecret,
          now: options.now,
        })
      : { valid: false as const, error: 'Missing bearer access token' }

    if (!auth.valid) {
      c.header(
        'WWW-Authenticate',
        `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
      )
      return c.json(
        {
          error: 'unauthorized',
          error_description: auth.error,
        },
        401,
      )
    }

    if (c.req.method === 'GET') {
      c.header('Allow', 'POST, DELETE')
      return c.json(
        {
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message:
              'Method Not Allowed: Stateless relay does not support standalone SSE GET streams.',
          },
          id: null,
        },
        405,
      )
    }

    // Strictly read-only: NO proposalAdapter is ever passed to createFamFinMcpServer.
    const server = createFamFinMcpServer(snapshotAdapter)
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })

    await server.connect(transport)
    try {
      return await transport.handleRequest(c.req.raw)
    } finally {
      await transport.close()
      await server.close()
    }
  })

  return app
}
