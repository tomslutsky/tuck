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
