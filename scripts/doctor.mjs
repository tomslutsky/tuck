#!/usr/bin/env node
import { createHash, randomBytes } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const rootEnvPath = path.join(rootDir, '.env.local')
const cliEnvPath = path.join(rootDir, 'packages/cli/.env.local')

const KEYCHAIN_SERVICE = 'com.famfin.collector'
const INGEST_CONFIG_ACCOUNT = 'ingest-config'
const MANIFEST_ACCOUNT = '__famfin_accounts__'

const args = new Set(process.argv.slice(2))
const shouldFix = args.has('--fix')
const quiet = args.has('--quiet')

function log(msg = '') {
  if (!quiet) console.log(msg)
}

function fingerprint(secret) {
  if (!secret) return null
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

function execFileAsync(file, argv, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, argv, { encoding: 'utf8', cwd: rootDir, ...options }, (err, stdout, stderr) => {
      if (err) {
        reject(Object.assign(err, { stdout, stderr }))
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

async function readConvexEnv(name) {
  try {
    const { stdout } = await execFileAsync('npx', ['convex', 'env', 'get', name])
    const val = stdout.trim()
    return val || null
  } catch {
    return null
  }
}

async function setConvexEnv(name, value) {
  await new Promise((resolve, reject) => {
    const child = spawn('npx', ['convex', 'env', 'set', name], {
      cwd: rootDir,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(stderr.trim() || `convex env set exited ${code}`))
    })
    child.stdin.end(value, 'utf8')
  })
}

async function keychainGetRaw(account) {
  if (process.platform !== 'darwin') return null
  try {
    const { stdout } = await execFileAsync('/usr/bin/security', [
      'find-generic-password',
      '-s',
      KEYCHAIN_SERVICE,
      '-a',
      account,
      '-w',
    ])
    const encoded = stdout.trim()
    if (!encoded) return null
    return Buffer.from(encoded, 'base64').toString('utf8')
  } catch {
    return null
  }
}

async function keychainSetRaw(account, value) {
  if (process.platform !== 'darwin') return
  const encoded = Buffer.from(value, 'utf8').toString('base64')
  await new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/security', ['-i'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(stderr.trim() || `security -i exited ${code}`))
    })
    child.stdin.end(
      `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${account} -w ${encoded}\n`,
      'utf8',
    )
  })
}

async function readKeychainIngestConfig() {
  const raw = await keychainGetRaw(INGEST_CONFIG_ACCOUNT)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed?.token === 'string' && typeof parsed?.url === 'string') {
      return { token: parsed.token, url: parsed.url }
    }
    return null
  } catch {
    return null
  }
}

async function writeKeychainIngestConfig(config) {
  await keychainSetRaw(INGEST_CONFIG_ACCOUNT, JSON.stringify(config))
  const manifestRaw = await keychainGetRaw(MANIFEST_ACCOUNT)
  let accounts = []
  if (manifestRaw) {
    try {
      const parsed = JSON.parse(manifestRaw)
      if (Array.isArray(parsed)) accounts = parsed
    } catch {
      accounts = []
    }
  }
  if (!accounts.includes(INGEST_CONFIG_ACCOUNT)) {
    accounts.push(INGEST_CONFIG_ACCOUNT)
    await keychainSetRaw(MANIFEST_ACCOUNT, JSON.stringify(accounts))
  }
}

function writeCliEnv(url, token) {
  mkdirSync(path.dirname(cliEnvPath), { recursive: true })
  const content = `FAMFIN_INGEST_TOKEN=${token}\nFAMFIN_INGEST_URL=${url}\n`
  writeFileSync(cliEnvPath, content, { encoding: 'utf8', mode: 0o600 })
}

async function checkSyncPlanEndpoint(ingestUrl, token) {
  if (!ingestUrl || !token) return { ok: false, status: null, error: 'Missing URL or token' }
  const syncPlanUrl = ingestUrl.replace(/\/api\/v1\/raw-ingestions\/?$/, '/api/v1/sync-plan?provider=hapoalim')
  try {
    const res = await fetch(syncPlanUrl, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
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

async function main() {
  const rootEnv = parseEnvFile(rootEnvPath)
  const siteUrl = (rootEnv.VITE_CONVEX_SITE_URL || 'http://127.0.0.1:3211').replace(/\/$/, '')
  const expectedIngestUrl = `${siteUrl}/api/v1/raw-ingestions`

  let cliEnv = parseEnvFile(cliEnvPath)
  let convexToken = await readConvexEnv('FAMFIN_INGEST_TOKEN')
  let keychainConfig = await readKeychainIngestConfig()

  const cliToken = cliEnv.FAMFIN_INGEST_TOKEN || null
  const cliUrl = cliEnv.FAMFIN_INGEST_URL || null
  const keychainToken = keychainConfig?.token || null
  const keychainUrl = keychainConfig?.url || null

  const tokensMatch =
    Boolean(convexToken) &&
    convexToken === cliToken &&
    (process.platform !== 'darwin' || convexToken === keychainToken)
  const urlsMatch =
    cliUrl === expectedIngestUrl &&
    (process.platform !== 'darwin' || keychainUrl === expectedIngestUrl)

  if (shouldFix && (!tokensMatch || !urlsMatch)) {
    const canonicalToken =
      convexToken || cliToken || keychainToken || randomBytes(32).toString('hex')

    if (convexToken !== canonicalToken) {
      await setConvexEnv('FAMFIN_INGEST_TOKEN', canonicalToken)
      convexToken = canonicalToken
    }
    if (cliToken !== canonicalToken || cliUrl !== expectedIngestUrl) {
      writeCliEnv(expectedIngestUrl, canonicalToken)
      cliEnv = { FAMFIN_INGEST_TOKEN: canonicalToken, FAMFIN_INGEST_URL: expectedIngestUrl }
    }
    if (
      process.platform === 'darwin' &&
      (keychainToken !== canonicalToken || keychainUrl !== expectedIngestUrl)
    ) {
      await writeKeychainIngestConfig({ token: canonicalToken, url: expectedIngestUrl })
      keychainConfig = { token: canonicalToken, url: expectedIngestUrl }
    }
  }

  const finalCliToken = cliEnv.FAMFIN_INGEST_TOKEN || null
  const finalCliUrl = cliEnv.FAMFIN_INGEST_URL || null
  const finalKeychainToken = keychainConfig?.token || null
  const finalKeychainUrl = keychainConfig?.url || null

  const endpointCheck = await checkSyncPlanEndpoint(
    expectedIngestUrl,
    convexToken || finalKeychainToken || finalCliToken,
  )

  const checks = [
    {
      label: 'Root .env.local (VITE_CONVEX_SITE_URL)',
      ok: Boolean(rootEnv.VITE_CONVEX_SITE_URL),
      detail: rootEnv.VITE_CONVEX_SITE_URL || `missing (defaulting to ${siteUrl})`,
    },
    {
      label: 'Convex env (FAMFIN_INGEST_TOKEN)',
      ok: Boolean(convexToken),
      detail: convexToken ? `set (sha256:${fingerprint(convexToken)})` : 'NOT SET (causes HTTP 503)',
    },
    {
      label: 'CLI env (packages/cli/.env.local)',
      ok: Boolean(finalCliToken) && finalCliToken === convexToken && finalCliUrl === expectedIngestUrl,
      detail: finalCliToken
        ? `sha256:${fingerprint(finalCliToken)} · ${finalCliUrl}`
        : 'missing',
    },
  ]

  if (process.platform === 'darwin') {
    checks.push({
      label: 'macOS Keychain (com.famfin.collector)',
      ok:
        Boolean(finalKeychainToken) &&
        finalKeychainToken === convexToken &&
        finalKeychainUrl === expectedIngestUrl,
      detail: finalKeychainToken
        ? `sha256:${fingerprint(finalKeychainToken)} · ${finalKeychainUrl}`
        : 'not configured',
    })
  }

  checks.push({
    label: 'Live GET /api/v1/sync-plan?provider=hapoalim',
    ok: endpointCheck.ok,
    detail: endpointCheck.status
      ? `HTTP ${endpointCheck.status}`
      : endpointCheck.error || 'unreachable (is convex dev running?)',
  })

  log('FamFin Doctor')
  log('-------------')
  for (const check of checks) {
    const icon = check.ok ? '✓' : '✗'
    log(`${icon} ${check.label}: ${check.detail}`)
  }

  const allOk = checks.every((c) => c.ok)
  if (!allOk && !shouldFix) {
    log('\nRun `npm run doctor -- --fix` to sync Convex, CLI, and macOS Keychain automatically.')
  }
  process.exit(allOk ? 0 : 1)
}

main().catch((err) => {
  console.error('Doctor failed:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})
