import { z } from 'zod'
import { syncPlanResponseSchema } from '@famfin/shared'
import type { RawIngestionPayload, SyncPlanResponse } from '@famfin/shared'

type RawIngestionProvider = RawIngestionPayload['source']['provider']

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function validateIngestEndpointUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    throw new Error(
      'Ingestion endpoint URL is required (set FAMFIN_INGEST_URL)',
    )
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Ingestion endpoint URL is not a valid URL')
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      'Ingestion endpoint URL must not contain embedded credentials',
    )
  }

  if (parsed.protocol === 'https:') {
    return parsed
  }

  if (parsed.protocol === 'http:') {
    const hostname = parsed.hostname.toLowerCase()
    if (LOOPBACK_HOSTNAMES.has(hostname)) {
      return parsed
    }
    throw new Error(
      `Refusing insecure HTTP ingestion URL for non-local host "${parsed.hostname}". Use https:// for non-local endpoints.`,
    )
  }

  throw new Error(
    `Unsupported ingestion URL protocol "${parsed.protocol}". Use https:// (or http:// for localhost/127.0.0.1/::1 only).`,
  )
}

export function deriveSyncPlanUrl(
  ingestUrl: string,
  provider?: RawIngestionProvider,
): URL {
  const validated = validateIngestEndpointUrl(ingestUrl)
  const syncPlanUrl = new URL(validated.toString())
  const normalizedPath = syncPlanUrl.pathname.replace(/\/+$/, '')

  if (normalizedPath.endsWith('/api/v1/raw-ingestions')) {
    syncPlanUrl.pathname =
      normalizedPath.slice(0, -'/api/v1/raw-ingestions'.length) +
      '/api/v1/sync-plan'
  } else {
    syncPlanUrl.pathname = '/api/v1/sync-plan'
  }

  syncPlanUrl.search = ''
  if (provider) {
    syncPlanUrl.searchParams.set('provider', provider)
  }
  return syncPlanUrl
}

const companionAuthResponseSchema = z.object({
  apiKey: z.string().min(1),
  keyPrefix: z.string().min(1),
  householdId: z.string().min(1),
  ingestUrl: z.string().min(1),
})

export type CompanionAuthResponse = z.infer<typeof companionAuthResponseSchema>

export function deriveCompanionAuthUrl(serverUrl: string): URL {
  const validated = validateIngestEndpointUrl(serverUrl)
  const authUrl = new URL(validated.toString())
  const normalizedPath = authUrl.pathname.replace(/\/+$/, '')
  if (normalizedPath.endsWith('/api/v1/raw-ingestions')) {
    authUrl.pathname =
      normalizedPath.slice(0, -'/api/v1/raw-ingestions'.length) +
      '/api/v1/companion-auth'
  } else {
    authUrl.pathname = '/api/v1/companion-auth'
  }
  authUrl.search = ''
  return authUrl
}

export async function signInCompanion(options: {
  serverUrl: string
  username: string
  password: string
  deviceLabel?: string
  fetchFn?: typeof fetch
}): Promise<CompanionAuthResponse> {
  const endpoint = deriveCompanionAuthUrl(options.serverUrl)
  const fetchImpl = options.fetchFn ?? fetch

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      username: options.username.trim(),
      password: options.password,
      ...(options.deviceLabel ? { deviceLabel: options.deviceLabel } : {}),
    }),
    redirect: 'error',
  })

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('שם משתמש או סיסמה שגויים.')
    }
    if (response.status === 429) {
      throw new Error('יותר מדי ניסיונות התחברות. נסו שוב בעוד רגע.')
    }
    throw new Error(`התחברות לשרת FamFin נכשלה (HTTP ${response.status}).`)
  }

  const parsed = companionAuthResponseSchema.safeParse(await response.json())
  if (!parsed.success) {
    throw new Error('השרת החזיר תשובת התחברות לא תקינה.')
  }
  return parsed.data
}

export async function exchangeCompanionLinkCode(options: {
  siteUrl: string
  code: string
  deviceLabel?: string
  fetchFn?: typeof fetch
}): Promise<CompanionAuthResponse> {
  const validated = validateIngestEndpointUrl(options.siteUrl)
  const endpoint = new URL(validated.toString())
  endpoint.pathname = '/api/v1/companion-auth/exchange'
  endpoint.search = ''
  const fetchImpl = options.fetchFn ?? fetch

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      code: options.code,
      ...(options.deviceLabel ? { deviceLabel: options.deviceLabel } : {}),
    }),
    redirect: 'error',
  })

  if (!response.ok) {
    throw new Error(`אימות קוד החיבור נכשל (HTTP ${response.status}).`)
  }

  const parsed = companionAuthResponseSchema.safeParse(await response.json())
  if (!parsed.success) {
    throw new Error('השרת החזיר תשובת חיבור לא תקינה.')
  }
  return parsed.data
}

export interface FetchSyncPlanOptions {
  ingestUrl: string
  token: string
  provider?: RawIngestionProvider
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export async function fetchSyncPlan(
  options: FetchSyncPlanOptions,
): Promise<SyncPlanResponse> {
  const syncPlanUrl = deriveSyncPlanUrl(options.ingestUrl, options.provider)
  const token = options.token.trim()
  if (!token) {
    throw new Error(
      'Missing ingestion token (set FAMFIN_INGEST_TOKEN in the local environment)',
    )
  }

  const fetchImpl = options.fetchFn ?? fetch
  const timeoutMs = options.timeoutMs ?? 15_000

  let response: Response
  try {
    response = await fetchImpl(syncPlanUrl.toString(), {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new Error('Failed to fetch sync plan from ingestion endpoint')
  }

  if (
    response.type === 'opaqueredirect' ||
    (response.status >= 300 && response.status < 400)
  ) {
    throw new Error(
      `Refusing to follow HTTP ${response.status} redirect when fetching sync plan`,
    )
  }

  if (!response.ok) {
    throw new Error(`Sync plan request failed (HTTP ${response.status})`)
  }

  const body: unknown = await response.json().catch(() => null)
  const parsed = syncPlanResponseSchema.safeParse(body)
  if (!parsed.success) {
    throw new Error('Sync plan endpoint returned an unexpected response shape')
  }

  return parsed.data
}

export interface IngestionUploadResponse {
  status: 'ingested' | 'duplicate'
  batchId: string
  batchDocId: string
  receivedAt: number
  accountCount: number
  transactionCount: number
}

export interface UploadRawIngestionOptions {
  ingestUrl: string
  token: string
  payload: RawIngestionPayload
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export async function uploadRawIngestion(
  options: UploadRawIngestionOptions,
): Promise<IngestionUploadResponse> {
  const validatedUrl = validateIngestEndpointUrl(options.ingestUrl)
  const token = options.token.trim()
  if (!token) {
    throw new Error(
      'Missing ingestion token (set FAMFIN_INGEST_TOKEN in the local environment)',
    )
  }

  const fetchImpl = options.fetchFn ?? fetch
  const timeoutMs = options.timeoutMs ?? 30_000

  let response: Response
  try {
    response = await fetchImpl(validatedUrl.toString(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(options.payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new Error(
      `Upload failed. Retry with --batch-id ${options.payload.batchId} and the same options.`,
    )
  }

  if (
    response.type === 'opaqueredirect' ||
    (response.status >= 300 && response.status < 400)
  ) {
    throw new Error(
      `Refusing to follow HTTP ${response.status} redirect when sending ingestion token`,
    )
  }

  if (!response.ok) {
    throw new Error(
      `Ingestion rejected (HTTP ${response.status}). Batch ${options.payload.batchId}.`,
    )
  }

  const parsedBody = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null
  if (
    !parsedBody ||
    (parsedBody.status !== 'ingested' && parsedBody.status !== 'duplicate') ||
    parsedBody.batchId !== options.payload.batchId ||
    typeof parsedBody.batchDocId !== 'string' ||
    typeof parsedBody.receivedAt !== 'number' ||
    typeof parsedBody.accountCount !== 'number' ||
    typeof parsedBody.transactionCount !== 'number'
  ) {
    throw new Error('Ingestion endpoint returned an unexpected response shape')
  }

  return {
    status: parsedBody.status,
    batchId: parsedBody.batchId,
    batchDocId: parsedBody.batchDocId,
    receivedAt: parsedBody.receivedAt,
    accountCount: parsedBody.accountCount,
    transactionCount: parsedBody.transactionCount,
  }
}
