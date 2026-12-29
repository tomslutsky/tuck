import path from 'node:path'
import { serve } from '@hono/node-server'
import { createRelayApp } from './app.ts'
import { FileSnapshotStore } from './store.ts'

function requireEnv(name: string) {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return value
}

const port = Number(process.env.PORT ?? '8787')
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`)
}

const hostname = process.env.HOST?.trim() || '0.0.0.0'
const baseUrl = (
  process.env.FAMFIN_RELAY_BASE_URL?.trim() || `http://localhost:${port}`
).replace(/\/+$/, '')
const publishToken = requireEnv('FAMFIN_RELAY_PUBLISH_TOKEN')
const passphrase = requireEnv('FAMFIN_RELAY_PASSPHRASE')
const tokenSecret = requireEnv('FAMFIN_RELAY_TOKEN_SECRET')
const encryptionSecret =
  process.env.FAMFIN_RELAY_ENCRYPTION_KEY?.trim() || tokenSecret
const dataDir = path.resolve(process.env.FAMFIN_RELAY_DATA_DIR?.trim() || './data')

const store = new FileSnapshotStore(dataDir, { encryptionSecret })
const app = createRelayApp({
  baseUrl,
  publishToken,
  passphrase,
  tokenSecret,
  store,
})

serve(
  {
    fetch: app.fetch,
    port,
    hostname,
  },
  (info) => {
    console.log(
      `FamFin read-only MCP relay listening on http://${info.address}:${info.port} (baseUrl=${baseUrl}, dataDir=${dataDir})`,
    )
  },
)
