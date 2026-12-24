import { uploadRawIngestion } from '@famfin/collector'
import type {
  IngestionUploadResponse,
  RawIngestionPayload,
} from '@famfin/collector'

export type { IngestionUploadResponse }

export interface UploadPayloadOptions {
  endpointUrl: string
  token: string
  payload: RawIngestionPayload
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export function uploadRawIngestionPayload(
  options: UploadPayloadOptions,
): Promise<IngestionUploadResponse> {
  return uploadRawIngestion({
    ingestUrl: options.endpointUrl,
    token: options.token,
    payload: options.payload,
    fetchFn: options.fetchFn,
    timeoutMs: options.timeoutMs,
  })
}
