#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const rootEnvPath = path.join(rootDir, '.env.local')

const KEYCHAIN_SERVICE = 'com.famfin.collector'
const INGEST_CONFIG_ACCOUNT = 'ingest-config'

const quiet = process.argv.slice(2).includes('--quiet')

function log(msg = '') {
  if (!quiet) console.log(msg)
}

function fingerprint(secret) {
  return createHash('sha256').update(secret).digest('hex').slice(0, 8)
}

function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return {}
  const content = readFileSync(filePath, 'utf8')
  const map = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    map[key] = val
  }
  return map
}

function execFileAsync(file, argv) {
  return new Promise((resolve, reject) => {
    execFile(file, argv, { encoding: 'utf8', cwd: rootDir }, (err, stdout, stderr) => {
      if (err) {
        reject(Object.assign(err, { stdout, stderr }))
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

async function readKeychainIngestConfig() {
  if (process.platform !== 'darwin') return null
  try {
    const { stdout } = await execFileAsync('/usr/bin/security', [
      'find-generic-password',
      '-s',
      KEYCHAIN_SERVICE,
      '-a',
      INGEST_CONFIG_ACCOUNT,
      '-w',
    ])
    const encoded = stdout.trim()
    if (!encoded) return null
    const raw = Buffer.from(encoded, 'base64').toString('utf8')
    const parsed = JSON.parse(raw)
    if (typeof parsed?.token === 'string' && typeof parsed?.url === 'string') {
      return { token: parsed.token, url: parsed.url }
    }
    return null
  } catch {
    return null
  }
}

function isLocalUrl(url) {
  try {
    const parsed = new URL(url)
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'
  } catch {
    return false
  }
}

async function checkHttpReachable(siteUrl) {
  const url = `${siteUrl}/api/v1/sync-plan?provider=hapoalim`
  try {
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(3_000),
    })
    return { reachable: true, status: res.status, url }
  } catch (err) {
    return {
      reachable: false,
      status: null,
      url,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

async function checkCompanionAuth(ingestUrl, token) {
  const syncPlanUrl = ingestUrl.replace(
    /\/api\/v1\/raw-ingestions\/?$/,
    '/api/v1/sync-plan?provider=hapoalim',
  )
  try {
    const res = await fetch(syncPlanUrl, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(3_000),
    })
    return { ok: res.ok, status: res.status, url: syncPlanUrl }
  } catch (err) {
    return {
      ok: false,
      status: null,
      url: syncPlanUrl,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

function isPortListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host })
    const done = (listening) => {
      socket.destroy()
      resolve(listening)
    }
    socket.setTimeout(500)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

async function main() {
  const rootEnv = parseEnvFile(rootEnvPath)
  const convexUrl = rootEnv.VITE_CONVEX_URL?.trim() || null
  const siteUrl = (rootEnv.VITE_CONVEX_SITE_URL?.trim() || 'http://127.0.0.1:3211').replace(
    /\/+$/,
    '',
  )
  const expectedIngestUrl = `${siteUrl}/api/v1/raw-ingestions`
  const targetKind = isLocalUrl(siteUrl) ? 'local' : 'cloud'

  const [httpCheck, keychainConfig, webPortInUse, companionPortInUse] = await Promise.all([
    checkHttpReachable(siteUrl),
    readKeychainIngestConfig(),
    isPortListening(3000),
    isPortListening(5174),
  ])

  const checks = [
    {
      label: 'Root .env.local (VITE_CONVEX_URL)',
      status: convexUrl ? 'ok' : 'fail',
      detail: convexUrl || 'missing (run `npm run dev` to initialize Convex)',
    },
    {
      label: 'Root .env.local (VITE_CONVEX_SITE_URL)',
      status: rootEnv.VITE_CONVEX_SITE_URL ? 'ok' : 'warn',
      detail: rootEnv.VITE_CONVEX_SITE_URL
        ? `${siteUrl} (${targetKind})`
        : `missing (defaulting to ${siteUrl})`,
    },
    {
      label: `Convex HTTP (${targetKind})`,
      status: httpCheck.reachable ? 'ok' : 'fail',
      detail: httpCheck.reachable
        ? `reachable (HTTP ${httpCheck.status})`
        : httpCheck.error || 'unreachable (is `npm run dev` running?)',
    },
  ]

  if (process.platform === 'darwin') {
    if (!keychainConfig) {
      checks.push({
        label: 'Companion Keychain (com.famfin.collector)',
        status: 'info',
        detail: 'not linked yet (open Companion and use browser sign-in)',
      })
    } else {
      const isScopedKey = keychainConfig.token.startsWith('ffk_')
      const normalizedUrl = keychainConfig.url.replace(/\/+$/, '')
      const urlMatches = normalizedUrl === expectedIngestUrl

      if (!isScopedKey) {
        checks.push({
          label: 'Companion Keychain (com.famfin.collector)',
          status: 'warn',
          detail: `legacy non-ffk_ token (sha256:${fingerprint(keychainConfig.token)}) — reconnect in Companion`,
        })
      } else if (!urlMatches) {
        checks.push({
          label: 'Companion Keychain (com.famfin.collector)',
          status: 'fail',
          detail: `URL mismatch (Keychain: ${normalizedUrl}, expected: ${expectedIngestUrl})`,
        })
      } else {
        checks.push({
          label: 'Companion Keychain (com.famfin.collector)',
          status: 'ok',
          detail: `linked ffk_ key (sha256:${fingerprint(keychainConfig.token)})`,
        })
        const authCheck = await checkCompanionAuth(normalizedUrl, keychainConfig.token)
        checks.push({
          label: 'Companion auth (GET /api/v1/sync-plan)',
          status: authCheck.ok ? 'ok' : 'fail',
          detail: authCheck.status
            ? `HTTP ${authCheck.status}`
            : authCheck.error || 'unreachable',
        })
      }
    }
  }

  checks.push({
    label: 'Dev ports',
    status: 'info',
    detail: `web :3000 (${webPortInUse ? 'in use' : 'free'}), companion :5174 (${companionPortInUse ? 'in use' : 'free'})`,
  })

  const icons = { ok: '✓', warn: '!', info: '·', fail: '✗' }

  log('FamFin Doctor')
  log('-------------')
  for (const check of checks) {
    log(`${icons[check.status]} ${check.label}: ${check.detail}`)
  }

  const hasFailure = checks.some((c) => c.status === 'fail')
  process.exit(hasFailure ? 1 : 0)
}

main().catch((err) => {
  console.error('Doctor failed:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})
