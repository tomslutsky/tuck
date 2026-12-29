import { syncPlanResponseSchema } from '@famfin/shared'
import { validateIngestEndpointUrl } from './security.ts'
import type { RawIngestionPayload } from '@famfin/collector'

type RawIngestionProvider = RawIngestionPayload['source']['provider']

export interface IngestionUploadResponse {
  status: 'ingested' | 'duplicate'
  batchId: string
  batchDocId: string
  receivedAt: number
  accountCount: number
  transactionCount: number
}

export interface UploadPayloadOptions {
  endpointUrl: string
  token: string
  payload: RawIngestionPayload
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export interface FetchSyncPlanOptions {
  ingestUrl: string
  token: string
  provider?: RawIngestionProvider
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export function deriveSyncPlanUrl(
  ingestUrl: string,
  provider?: RawIngestionProvider,
) {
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

export async function fetchSyncPlan(options: FetchSyncPlanOptions) {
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

export async function uploadRawIngestionPayload(
  options: UploadPayloadOptions,
) {
  const validatedUrl = validateIngestEndpointUrl(options.endpointUrl)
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
  const status =
    parsedBody?.status === 'ingested'
      ? ('ingested' as const)
      : parsedBody?.status === 'duplicate'
        ? ('duplicate' as const)
        : null
  if (
    !parsedBody ||
    !status ||
    parsedBody.batchId !== options.payload.batchId ||
    typeof parsedBody.batchDocId !== 'string' ||
    typeof parsedBody.receivedAt !== 'number' ||
    typeof parsedBody.accountCount !== 'number' ||
    typeof parsedBody.transactionCount !== 'number'
  ) {
    throw new Error('Ingestion endpoint returned an unexpected response shape')
  }

  return {
    status,
    batchId: parsedBody.batchId,
    batchDocId: parsedBody.batchDocId,
    receivedAt: parsedBody.receivedAt,
    accountCount: parsedBody.accountCount,
    transactionCount: parsedBody.transactionCount,
  }
}
