import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { z } from 'zod'

const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 60 * 60 * 24 // 24 hours
const DEFAULT_AUTH_CODE_TTL_SECONDS = 60 * 5 // 5 minutes
const DEFAULT_AUTH_MAX_ATTEMPTS = 5
const DEFAULT_AUTH_WINDOW_MS = 15 * 60 * 1000 // 15 minutes
const SCOPE_READ = 'mcp:read'

const PKCE_RE = /^[A-Za-z0-9._~-]{43,128}$/

export interface OAuthConfig {
  baseUrl: string
  passphrase: string
  tokenSecret: string
  accessTokenTtlSeconds?: number
  authCodeTtlSeconds?: number
  authorizeMaxAttempts?: number
  authorizeWindowMs?: number
  now?: () => number
}

interface RegisteredClientClaims {
  typ: 'client'
  u: Array<string>
  n: string
  iat: number
}

interface AuthCodeClaims {
  typ: 'auth_code'
  jti: string
  client_id: string
  redirect_uri: string
  code_challenge: string
  scope: string
  resource?: string
  exp: number
}

export interface AccessTokenClaims {
  typ: 'access_token'
  iss: string
  aud: string
  sub: 'household'
  client_id: string
  scope: string
  iat: number
  exp: number
}

export function constantTimeEqual(a: string, b: string) {
  const hashA = createHash('sha256').update(a).digest()
  const hashB = createHash('sha256').update(b).digest()
  return timingSafeEqual(hashA, hashB)
}

function sha256Base64Url(value: string) {
  return createHash('sha256').update(value).digest('base64url')
}

function signToken(prefix: string, payload: object, secret: string) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  )
  const signingInput = `${prefix}.${encoded}`
  const sig = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url')
  return `${signingInput}.${sig}`
}

function verifySignedToken(
  token: string,
  expectedPrefix: string,
  secret: string,
): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [prefix, encoded, sig] = parts
  if (prefix !== expectedPrefix || !encoded || !sig) return null

  const expectedSig = createHmac('sha256', secret)
    .update(`${prefix}.${encoded}`)
    .digest('base64url')

  if (!constantTimeEqual(sig, expectedSig)) return null

  try {
    const raw = Buffer.from(encoded, 'base64url').toString('utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function isAllowedRedirectUri(uri: string) {
  try {
    const parsed = new URL(uri)
    if (parsed.protocol === 'https:') return true
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]')
    ) {
      return true
    }
    return false
  } catch {
    return false
  }
}

function escapeHtml(input: string) {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const registerClientSchema = z.object({
  client_name: z.string().trim().min(1).max(120).optional(),
  redirect_uris: z.array(z.string().min(1).max(2048)).min(1).max(10),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_post'])
    .optional(),
  scope: z.string().optional(),
})

function renderAuthorizePage(params: {
  clientName: string
  clientId: string
  redirectUri: string
  state?: string
  codeChallenge: string
  codeChallengeMethod: string
  scope: string
  resource?: string
  error?: string
}) {
  const errorBanner = params.error
    ? `<p class="error" role="alert">${escapeHtml(params.error)}</p>`
    : ''

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FamFin Relay · Authorize Read-Only Access</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1rem; }
    main { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; max-width: 420px; width: 100%; padding: 1.5rem; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
    h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
    p { font-size: 0.925rem; color: #475569; line-height: 1.5; }
    label { display: block; font-weight: 600; font-size: 0.875rem; margin: 1rem 0 0.35rem; }
    input[type="password"] { width: 100%; box-sizing: border-box; padding: 0.6rem 0.75rem; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 1rem; }
    button { margin-top: 1rem; width: 100%; padding: 0.65rem 1rem; border: 0; border-radius: 8px; background: #4f46e5; color: #fff; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
    .error { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; border-radius: 8px; padding: 0.6rem 0.75rem; font-size: 0.875rem; }
    .meta { font-size: 0.8rem; color: #64748b; margin-top: 0.75rem; }
  </style>
</head>
<body>
  <main>
    <h1>Authorize FamFin Read-Only Snapshot</h1>
    <p><strong>${escapeHtml(params.clientName)}</strong> is requesting read-only access (<code>${escapeHtml(params.scope)}</code>) to your published FamFin snapshot.</p>
    ${errorBanner}
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="response_type" value="code" />
      <input type="hidden" name="client_id" value="${escapeHtml(params.clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(params.redirectUri)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(params.codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(params.codeChallengeMethod)}" />
      <input type="hidden" name="scope" value="${escapeHtml(params.scope)}" />
      ${params.state !== undefined ? `<input type="hidden" name="state" value="${escapeHtml(params.state)}" />` : ''}
      ${params.resource !== undefined ? `<input type="hidden" name="resource" value="${escapeHtml(params.resource)}" />` : ''}
      <label for="passphrase">Household Relay Passphrase</label>
      <input id="passphrase" name="passphrase" type="password" required autocomplete="current-password" />
      <button type="submit">Approve Read-Only Access</button>
    </form>
    <p class="meta">Read-only access only. Bank credentials, raw account numbers, and write tools are never exposed on this relay.</p>
  </main>
</body>
</html>`
}

export function verifyAccessToken(
  token: string,
  config: Pick<OAuthConfig, 'baseUrl' | 'tokenSecret' | 'now'>,
): { valid: true; claims: AccessTokenClaims } | { valid: false; error: string } {
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  const raw = verifySignedToken(token, 'ff_tok_v1', config.tokenSecret)
  if (!raw || raw.typ !== 'access_token') {
    return { valid: false, error: 'Invalid access token' }
  }
  const claims = raw as unknown as AccessTokenClaims
  if (claims.iss !== baseUrl || claims.aud !== `${baseUrl}/mcp`) {
    return { valid: false, error: 'Access token issuer or audience mismatch' }
  }
  const nowSec = Math.floor((config.now?.() ?? Date.now()) / 1000)
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    return { valid: false, error: 'Access token expired' }
  }
  return { valid: true, claims }
}

export function extractBearerToken(authHeader: string | undefined) {
  if (!authHeader) return null
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  return match?.[1]?.trim() || null
}

export function createOAuthRoutes(config: OAuthConfig) {
  const app = new Hono()
  const baseUrl = config.baseUrl.replace(/\/+$/, '')
  const accessTokenTtlSeconds =
    config.accessTokenTtlSeconds ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS
  const authCodeTtlSeconds =
    config.authCodeTtlSeconds ?? DEFAULT_AUTH_CODE_TTL_SECONDS
  const authorizeMaxAttempts =
    config.authorizeMaxAttempts ?? DEFAULT_AUTH_MAX_ATTEMPTS
  const authorizeWindowMs = config.authorizeWindowMs ?? DEFAULT_AUTH_WINDOW_MS
  const nowMs = () => config.now?.() ?? Date.now()

  // Tracks redeemed authorization code JTIs until their expiry (single-use enforcement)
  const redeemedCodes = new Map<string, number>()
  // Tracks failed passphrase attempt timestamps per client IP
  const failedAttemptsByIp = new Map<string, Array<number>>()

  function pruneFailedAttempts(now: number) {
    if (failedAttemptsByIp.size <= 500) return
    for (const [ip, timestamps] of failedAttemptsByIp) {
      const fresh = timestamps.filter((ts) => now - ts < authorizeWindowMs)
      if (fresh.length === 0) {
        failedAttemptsByIp.delete(ip)
      } else {
        failedAttemptsByIp.set(ip, fresh)
      }
    }
  }

  function pruneRedeemedCodes(nowSec: number) {
    for (const [jti, exp] of redeemedCodes) {
      if (exp <= nowSec) {
        redeemedCodes.delete(jti)
      }
    }
  }

  function resolveClient(clientId: string): RegisteredClientClaims | null {
    const raw = verifySignedToken(clientId, 'ff_client_v1', config.tokenSecret)
    if (!raw || raw.typ !== 'client' || !Array.isArray(raw.u)) {
      return null
    }
    return raw as unknown as RegisteredClientClaims
  }

  function validateAuthorizeParams(raw: Record<string, string | undefined>) {
    const clientId = raw.client_id?.trim() ?? ''
    const redirectUri = raw.redirect_uri?.trim() ?? ''
    const responseType = raw.response_type?.trim() ?? ''
    const codeChallenge = raw.code_challenge?.trim() ?? ''
    const codeChallengeMethod = raw.code_challenge_method?.trim() ?? ''
    const state = raw.state
    const scope = raw.scope?.trim() || SCOPE_READ
    const resource = raw.resource?.trim() || undefined

    const client = resolveClient(clientId)
    if (!client) {
      return { ok: false as const, error: 'Unknown or invalid client_id' }
    }
    if (!redirectUri || !client.u.includes(redirectUri)) {
      return {
        ok: false as const,
        error: 'redirect_uri does not match registered client',
      }
    }
    if (responseType !== 'code') {
      return { ok: false as const, error: 'response_type must be "code"' }
    }
    if (codeChallengeMethod !== 'S256') {
      return {
        ok: false as const,
        error: 'code_challenge_method must be "S256"',
      }
    }
    if (!PKCE_RE.test(codeChallenge)) {
      return { ok: false as const, error: 'Invalid PKCE code_challenge' }
    }

    return {
      ok: true as const,
      client,
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      state,
      scope,
      resource,
    }
  }

  const protectedResourceMetadata = {
    resource: `${baseUrl}/mcp`,
    authorization_servers: [baseUrl],
    bearer_methods_supported: ['header'],
    scopes_supported: [SCOPE_READ],
  }

  app.get('/.well-known/oauth-protected-resource', (c) =>
    c.json(protectedResourceMetadata),
  )

  app.get('/.well-known/oauth-protected-resource/mcp', (c) =>
    c.json(protectedResourceMetadata),
  )

  app.get('/.well-known/oauth-authorization-server', (c) =>
    c.json({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/oauth/token`,
      registration_endpoint: `${baseUrl}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: [SCOPE_READ],
    }),
  )

  app.post('/oauth/register', async (c) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json(
        {
          error: 'invalid_client_metadata',
          error_description: 'Request body must be valid JSON',
        },
        400,
      )
    }

    const parsed = registerClientSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: 'invalid_client_metadata',
          error_description: 'Invalid client registration metadata',
        },
        400,
      )
    }

    const invalidUri = parsed.data.redirect_uris.find(
      (uri) => !isAllowedRedirectUri(uri),
    )
    if (invalidUri) {
      return c.json(
        {
          error: 'invalid_redirect_uri',
          error_description:
            'redirect_uris must use https:// or loopback http://localhost',
        },
        400,
      )
    }

    const issuedAt = Math.floor(nowMs() / 1000)
    const clientName = parsed.data.client_name ?? 'MCP Client'
    const claims: RegisteredClientClaims = {
      typ: 'client',
      u: parsed.data.redirect_uris,
      n: clientName,
      iat: issuedAt,
    }
    const clientId = signToken('ff_client_v1', claims, config.tokenSecret)

    return c.json(
      {
        client_id: clientId,
        client_name: clientName,
        redirect_uris: parsed.data.redirect_uris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method:
          parsed.data.token_endpoint_auth_method ?? 'none',
        client_id_issued_at: issuedAt,
      },
      201,
    )
  })

  app.get('/oauth/authorize', (c) => {
    const validated = validateAuthorizeParams({
      client_id: c.req.query('client_id'),
      redirect_uri: c.req.query('redirect_uri'),
      response_type: c.req.query('response_type'),
      code_challenge: c.req.query('code_challenge'),
      code_challenge_method: c.req.query('code_challenge_method'),
      state: c.req.query('state'),
      scope: c.req.query('scope'),
      resource: c.req.query('resource'),
    })

    if (!validated.ok) {
      return c.json(
        { error: 'invalid_request', error_description: validated.error },
        400,
      )
    }

    c.header('X-Frame-Options', 'DENY')
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    )
    c.header('Cache-Control', 'no-store')

    return c.html(
      renderAuthorizePage({
        clientName: validated.client.n,
        clientId: validated.clientId,
        redirectUri: validated.redirectUri,
        state: validated.state,
        codeChallenge: validated.codeChallenge,
        codeChallengeMethod: validated.codeChallengeMethod,
        scope: validated.scope,
        resource: validated.resource,
      }),
    )
  })

  app.post('/oauth/authorize', async (c) => {
    const fields = await parseFormOrJsonBody(c.req.raw)
    if (!fields) {
      return c.json(
        { error: 'invalid_request', error_description: 'Malformed form body' },
        400,
      )
    }

    const validated = validateAuthorizeParams(fields)
    if (!validated.ok) {
      return c.json(
        { error: 'invalid_request', error_description: validated.error },
        400,
      )
    }

    const clientIp =
      c.req.header('cf-connecting-ip')?.trim() ||
      c.req.header('fly-client-ip')?.trim() ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown'
    const now = nowMs()
    pruneFailedAttempts(now)
    const recentFailures = (failedAttemptsByIp.get(clientIp) ?? []).filter(
      (ts) => now - ts < authorizeWindowMs,
    )
    if (recentFailures.length >= authorizeMaxAttempts) {
      failedAttemptsByIp.set(clientIp, recentFailures)
      const oldest = recentFailures[0] ?? now
      const retryAfterSec = Math.max(
        1,
        Math.ceil((authorizeWindowMs - (now - oldest)) / 1000),
      )
      c.header('Retry-After', String(retryAfterSec))
      c.header('X-Frame-Options', 'DENY')
      c.header(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      )
      c.header('Cache-Control', 'no-store')
      return c.html(
        renderAuthorizePage({
          clientName: validated.client.n,
          clientId: validated.clientId,
          redirectUri: validated.redirectUri,
          state: validated.state,
          codeChallenge: validated.codeChallenge,
          codeChallengeMethod: validated.codeChallengeMethod,
          scope: validated.scope,
          resource: validated.resource,
          error: `Too many failed attempts. Please wait ${Math.ceil(retryAfterSec / 60)} minute(s) and try again.`,
        }),
        429,
      )
    }

    const suppliedPassphrase = fields.passphrase ?? ''
    if (!constantTimeEqual(suppliedPassphrase, config.passphrase)) {
      recentFailures.push(now)
      failedAttemptsByIp.set(clientIp, recentFailures)
      c.header('X-Frame-Options', 'DENY')
      c.header(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      )
      c.header('Cache-Control', 'no-store')
      return c.html(
        renderAuthorizePage({
          clientName: validated.client.n,
          clientId: validated.clientId,
          redirectUri: validated.redirectUri,
          state: validated.state,
          codeChallenge: validated.codeChallenge,
          codeChallengeMethod: validated.codeChallengeMethod,
          scope: validated.scope,
          resource: validated.resource,
          error: 'Invalid passphrase. Please try again.',
        }),
        403,
      )
    }

    failedAttemptsByIp.delete(clientIp)

    const nowSec = Math.floor(nowMs() / 1000)
    const codeClaims: AuthCodeClaims = {
      typ: 'auth_code',
      jti: randomUUID(),
      client_id: validated.clientId,
      redirect_uri: validated.redirectUri,
      code_challenge: validated.codeChallenge,
      scope: validated.scope,
      resource: validated.resource,
      exp: nowSec + authCodeTtlSeconds,
    }
    const code = signToken('ff_code_v1', codeClaims, config.tokenSecret)

    const redirectUrl = new URL(validated.redirectUri)
    redirectUrl.searchParams.set('code', code)
    if (validated.state !== undefined) {
      redirectUrl.searchParams.set('state', validated.state)
    }

    c.header('Cache-Control', 'no-store')
    return c.redirect(redirectUrl.toString(), 302)
  })

  app.post('/oauth/token', async (c) => {
    c.header('Cache-Control', 'no-store')
    c.header('Pragma', 'no-cache')

    const fields = await parseFormOrJsonBody(c.req.raw)
    if (!fields) {
      return c.json(
        { error: 'invalid_request', error_description: 'Malformed token body' },
        400,
      )
    }

    if (fields.grant_type !== 'authorization_code') {
      return c.json(
        {
          error: 'unsupported_grant_type',
          error_description: 'Only authorization_code grant is supported',
        },
        400,
      )
    }

    const code = fields.code?.trim() ?? ''
    const clientId = fields.client_id?.trim() ?? ''
    const redirectUri = fields.redirect_uri?.trim() ?? ''
    const codeVerifier = fields.code_verifier?.trim() ?? ''

    if (!code || !clientId || !redirectUri || !PKCE_RE.test(codeVerifier)) {
      return c.json(
        {
          error: 'invalid_request',
          error_description:
            'code, client_id, redirect_uri, and a valid PKCE code_verifier are required',
        },
        400,
      )
    }

    const rawCodeClaims = verifySignedToken(
      code,
      'ff_code_v1',
      config.tokenSecret,
    )
    const nowSec = Math.floor(nowMs() / 1000)
    pruneRedeemedCodes(nowSec)

    if (
      !rawCodeClaims ||
      rawCodeClaims.typ !== 'auth_code' ||
      typeof rawCodeClaims.exp !== 'number' ||
      rawCodeClaims.exp <= nowSec
    ) {
      return c.json(
        {
          error: 'invalid_grant',
          error_description: 'Authorization code is invalid or expired',
        },
        400,
      )
    }
    const codeClaims = rawCodeClaims as unknown as AuthCodeClaims

    if (redeemedCodes.has(codeClaims.jti)) {
      return c.json(
        {
          error: 'invalid_grant',
          error_description: 'Authorization code has already been used',
        },
        400,
      )
    }

    if (
      !constantTimeEqual(codeClaims.client_id, clientId) ||
      !constantTimeEqual(codeClaims.redirect_uri, redirectUri)
    ) {
      return c.json(
        {
          error: 'invalid_grant',
          error_description:
            'client_id or redirect_uri does not match authorization code',
        },
        400,
      )
    }

    const computedChallenge = sha256Base64Url(codeVerifier)
    if (!constantTimeEqual(computedChallenge, codeClaims.code_challenge)) {
      return c.json(
        {
          error: 'invalid_grant',
          error_description: 'PKCE code_verifier verification failed',
        },
        400,
      )
    }

    redeemedCodes.set(codeClaims.jti, codeClaims.exp)

    const accessClaims: AccessTokenClaims = {
      typ: 'access_token',
      iss: baseUrl,
      aud: `${baseUrl}/mcp`,
      sub: 'household',
      client_id: clientId,
      scope: codeClaims.scope || SCOPE_READ,
      iat: nowSec,
      exp: nowSec + accessTokenTtlSeconds,
    }
    const accessToken = signToken(
      'ff_tok_v1',
      accessClaims,
      config.tokenSecret,
    )

    return c.json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: accessTokenTtlSeconds,
      scope: accessClaims.scope,
    })
  })

  return app
}

async function parseFormOrJsonBody(
  req: Request,
): Promise<Record<string, string | undefined> | null> {
  const contentType = req.headers.get('content-type')?.toLowerCase() ?? ''
  try {
    if (contentType.includes('application/json')) {
      const parsed: unknown = await req.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null
      }
      const out: Record<string, string | undefined> = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') {
          out[k] = v
        }
      }
      return out
    }
    const text = await req.text()
    const params = new URLSearchParams(text)
    const out: Record<string, string | undefined> = {}
    for (const [k, v] of params.entries()) {
      out[k] = v
    }
    return out
  } catch {
    return null
  }
}
