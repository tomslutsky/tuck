import { validateIngestEndpointUrl } from './security.ts'
import type { RawIngestionPayload } from './payload.ts'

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

export async function uploadRawIngestionPayload(
  options: UploadPayloadOptions,
): Promise<IngestionUploadResponse> {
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
