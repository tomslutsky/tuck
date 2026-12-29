import { createRelayApp } from './app.ts'
import { KvSnapshotStore } from './kvStore.ts'
import type { KvNamespaceLike } from './kvStore.ts'

export interface WorkerEnv {
  SNAPSHOT_KV?: KvNamespaceLike
  FAMFIN_RELAY_BASE_URL?: string
  FAMFIN_RELAY_PUBLISH_TOKEN?: string
  FAMFIN_RELAY_PASSPHRASE?: string
  FAMFIN_RELAY_TOKEN_SECRET?: string
  FAMFIN_RELAY_ENCRYPTION_KEY?: string
}

let cachedKey = ''
let cachedApp: ReturnType<typeof createRelayApp> | null = null

function getOrCreateWorkerApp(request: Request, env: WorkerEnv) {
  const missing: Array<string> = []
  if (!env.SNAPSHOT_KV) missing.push('SNAPSHOT_KV')
  if (!env.FAMFIN_RELAY_PUBLISH_TOKEN?.trim()) {
    missing.push('FAMFIN_RELAY_PUBLISH_TOKEN')
  }
  if (!env.FAMFIN_RELAY_PASSPHRASE?.trim()) {
    missing.push('FAMFIN_RELAY_PASSPHRASE')
  }
  if (!env.FAMFIN_RELAY_TOKEN_SECRET?.trim()) {
    missing.push('FAMFIN_RELAY_TOKEN_SECRET')
  }
  if (missing.length > 0) {
    return { ok: false as const, missing }
  }

  const baseUrl = (
    env.FAMFIN_RELAY_BASE_URL?.trim() || new URL(request.url).origin
  ).replace(/\/+$/, '')
  const publishToken = env.FAMFIN_RELAY_PUBLISH_TOKEN!.trim()
  const passphrase = env.FAMFIN_RELAY_PASSPHRASE!.trim()
  const tokenSecret = env.FAMFIN_RELAY_TOKEN_SECRET!.trim()
  const encryptionSecret =
    env.FAMFIN_RELAY_ENCRYPTION_KEY?.trim() || tokenSecret

  const cacheKey = `${baseUrl}|${publishToken.length}|${passphrase.length}|${tokenSecret.length}|${encryptionSecret.length}`
  if (!cachedApp || cachedKey !== cacheKey) {
    const store = new KvSnapshotStore(env.SNAPSHOT_KV!, { encryptionSecret })
    cachedApp = createRelayApp({
      baseUrl,
      publishToken,
      passphrase,
      tokenSecret,
      store,
    })
    cachedKey = cacheKey
  }

  return { ok: true as const, app: cachedApp }
}

export function resetWorkerAppCache() {
  cachedKey = ''
  cachedApp = null
}

const worker = {
  fetch(request: Request, env: WorkerEnv) {
    const resolved = getOrCreateWorkerApp(request, env)
    if (!resolved.ok) {
      return new Response(
        JSON.stringify({
          error: 'Relay not configured',
          missingBindings: resolved.missing,
        }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }
    return resolved.app.fetch(request)
  },
}

export default worker
