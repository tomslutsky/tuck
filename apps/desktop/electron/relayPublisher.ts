import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildFamfinSnapshot } from '@famfin/mcp'
import type { LocalBackend } from '@famfin/backend'
import type { SecretStore } from '@famfin/collector'
import type {
  RelayDeployInput,
  RelayDeployResult,
  RelayDeployStep,
  RelayHealthResult,
  RelaySaveConfigInput,
  RelayStatus,
} from './agentTypes.ts'

export const RELAY_PUBLISH_TOKEN_KEY = 'famfin_mcp_relay_publish_token'

interface PersistedRelayConfig {
  relayUrl?: string
  autoPublish?: boolean
  lastPublishedAt?: number
  lastError?: string
}

export function validateRelayUrl(rawUrl: string) {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    throw new Error('יש להזין כתובת Relay תקינה.')
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('כתובת ה־Relay אינה תקינה.')
  }

  if (parsed.username || parsed.password) {
    throw new Error('כתובת ה־Relay אינה יכולה לכלול פרטי התחברות.')
  }

  if (parsed.search || parsed.hash) {
    throw new Error('כתובת ה־Relay אינה יכולה לכלול פרמטרי שאילתה או עוגן.')
  }

  const isHttps = parsed.protocol === 'https:'
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')

  if (!isHttps && !isLocalHttp) {
    throw new Error(
      'כתובת ה־Relay חייבת להתחיל ב־https:// (או http://localhost / http://127.0.0.1 לבדיקה מקומית).',
    )
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${normalizedPath}`
}

function loadRelayConfigFile(configPath: string): PersistedRelayConfig {
  try {
    const raw = fs.readFileSync(configPath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      relayUrl:
        typeof parsed.relayUrl === 'string' && parsed.relayUrl.trim().length > 0
          ? parsed.relayUrl.trim()
          : undefined,
      autoPublish:
        typeof parsed.autoPublish === 'boolean'
          ? parsed.autoPublish
          : undefined,
      lastPublishedAt:
        typeof parsed.lastPublishedAt === 'number' &&
        Number.isFinite(parsed.lastPublishedAt)
          ? parsed.lastPublishedAt
          : undefined,
      lastError:
        typeof parsed.lastError === 'string' &&
        parsed.lastError.trim().length > 0
          ? parsed.lastError.trim()
          : undefined,
    }
  } catch {
    return {}
  }
}

function saveRelayConfigFile(configPath: string, config: PersistedRelayConfig) {
  const cleaned: PersistedRelayConfig = {
    ...(config.relayUrl ? { relayUrl: config.relayUrl } : {}),
    ...(config.autoPublish !== undefined
      ? { autoPublish: config.autoPublish }
      : {}),
    ...(config.lastPublishedAt !== undefined
      ? { lastPublishedAt: config.lastPublishedAt }
      : {}),
    ...(config.lastError ? { lastError: config.lastError } : {}),
  }

  fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 })
  fs.writeFileSync(configPath, JSON.stringify(cleaned, null, 2), {
    mode: 0o600,
  })
}

async function extractHttpErrorMessage(response: Response) {
  try {
    const text = await response.text()
    if (text) {
      try {
        const parsed = JSON.parse(text) as { error?: unknown }
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          return `HTTP ${response.status}: ${parsed.error.trim()}`
        }
      } catch {
        // Non-JSON response body.
      }
    }
  } catch {
    // Ignore body read failures.
  }
  return `HTTP ${response.status}`
}

export interface CreateRelayPublisherOptions {
  getConfigPath: () => string
  secretStore: SecretStore
  getLocalBackend: () => Pick<LocalBackend, 'runQuery'>
  getCloudflareRelayDir?: () => string | null
  getCloudflareConfigDir?: () => string | null
  fetchFn?: typeof fetch
  now?: () => number
}

const STEP_PREFIX = '__FAMFIN_STEP__:'
const RESULT_PREFIX = '__FAMFIN_RESULT__:'

function buildChildPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
) {
  if (platform === 'win32') {
    const existing = env.PATH ?? env.Path ?? ''
    const appData = env.APPDATA ?? path.win32.join(home, 'AppData', 'Roaming')
    const programFiles = env.PROGRAMFILES ?? 'C:\\Program Files'
    const extras = [
      path.win32.join(appData, 'npm'),
      path.win32.join(programFiles, 'nodejs'),
    ]
    const parts = existing.split(path.win32.delimiter).filter(Boolean)
    const lowerParts = new Set(parts.map((p) => p.toLowerCase()))
    for (const extra of extras) {
      if (!lowerParts.has(extra.toLowerCase())) {
        parts.push(extra)
        lowerParts.add(extra.toLowerCase())
      }
    }
    return parts.join(path.win32.delimiter)
  }

  const existing = env.PATH ?? ''
  const extras = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.volta', 'bin'),
    path.join(home, '.fnm', 'current', 'bin'),
    path.join(home, '.local', 'bin'),
    '/usr/bin',
    '/bin',
  ]
  // Include newest nvm Node bin if present (macOS Finder apps don't inherit shell nvm PATH)
  const nvmDir = path.join(home, '.nvm', 'versions', 'node')
  try {
    if (fs.existsSync(nvmDir)) {
      const versions = fs
        .readdirSync(nvmDir)
        .filter((v) => v.startsWith('v'))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      if (versions[0]) {
        extras.unshift(path.join(nvmDir, versions[0], 'bin'))
      }
    }
  } catch {
    // Ignore unreadable nvm directory
  }

  const parts = existing.split(path.delimiter).filter(Boolean)
  for (const extra of extras) {
    if (!parts.includes(extra)) parts.push(extra)
  }
  return parts.join(path.delimiter)
}

export function createRelayPublisher(options: CreateRelayPublisherOptions) {
  const fetchFn = options.fetchFn ?? fetch
  const now = options.now ?? (() => Date.now())

  function resolveCloudflareScript() {
    const dir = options.getCloudflareRelayDir?.()
    if (!dir) return null
    const scriptPath = path.join(dir, 'scripts', 'deploy-cloudflare.mjs')
    if (!fs.existsSync(scriptPath)) return null
    const customConfigDir = options.getCloudflareConfigDir?.() ?? null
    const legacyConfigExists = fs.existsSync(
      path.join(dir, 'wrangler.local.toml'),
    )
    const customConfigExists = Boolean(
      customConfigDir &&
        fs.existsSync(path.join(customConfigDir, 'wrangler.local.toml')),
    )
    // Prefer an existing repo wrangler.local.toml if present in dev; otherwise
    // write into writable userData/cloudflare-relay when provided.
    const configDir = legacyConfigExists ? dir : (customConfigDir ?? dir)
    return {
      dir,
      configDir,
      scriptPath,
      hasLocalConfig: legacyConfigExists || customConfigExists,
    }
  }

  async function getStatus(): Promise<RelayStatus> {
    const config = loadRelayConfigFile(options.getConfigPath())
    const token = await options.secretStore.get(RELAY_PUBLISH_TOKEN_KEY)
    const hasToken = Boolean(token && token.trim().length > 0)
    const relayUrl = config.relayUrl ?? null
    const cf = resolveCloudflareScript()

    return {
      configured: Boolean(relayUrl && hasToken),
      relayUrl,
      hasToken,
      autoPublish: Boolean(config.autoPublish),
      lastPublishedAt: config.lastPublishedAt ?? null,
      lastError: config.lastError ?? null,
      canDeployCloudflare: cf !== null,
      hasCloudflareLocalConfig: Boolean(cf?.hasLocalConfig),
    }
  }

  async function checkHealth(): Promise<RelayHealthResult> {
    const checkedAt = now()
    const config = loadRelayConfigFile(options.getConfigPath())
    if (!config.relayUrl) {
      return {
        ok: false,
        hasSnapshot: false,
        generatedAt: null,
        latencyMs: 0,
        checkedAt,
        error: 'לא הוגדרה כתובת Relay.',
      }
    }

    let normalizedUrl: string
    try {
      normalizedUrl = validateRelayUrl(config.relayUrl)
    } catch (error) {
      return {
        ok: false,
        hasSnapshot: false,
        generatedAt: null,
        latencyMs: 0,
        checkedAt,
        error:
          error instanceof Error ? error.message : 'כתובת ה־Relay אינה תקינה.',
      }
    }

    const startedAt = Date.now()
    try {
      const response = await fetchFn(`${normalizedUrl}/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      })
      const latencyMs = Math.max(0, Date.now() - startedAt)

      if (!response.ok) {
        return {
          ok: false,
          hasSnapshot: false,
          generatedAt: null,
          latencyMs,
          checkedAt,
          error: await extractHttpErrorMessage(response),
        }
      }

      const body = (await response.json()) as {
        ok?: unknown
        hasSnapshot?: unknown
        generatedAt?: unknown
      }

      return {
        ok: body.ok === true,
        hasSnapshot: body.hasSnapshot === true,
        generatedAt:
          typeof body.generatedAt === 'string' ? body.generatedAt : null,
        latencyMs,
        checkedAt,
        ...(body.ok === true ? {} : { error: 'תגובת שרת לא תקינה.' }),
      }
    } catch (error) {
      return {
        ok: false,
        hasSnapshot: false,
        generatedAt: null,
        latencyMs: Math.max(0, Date.now() - startedAt),
        checkedAt,
        error:
          error instanceof Error ? error.message : 'בדיקת החיבור לשרת נכשלה.',
      }
    }
  }

  async function saveConfig(input: RelaySaveConfigInput): Promise<RelayStatus> {
    const normalizedUrl = validateRelayUrl(input.relayUrl)
    const existing = loadRelayConfigFile(options.getConfigPath())

    if (
      typeof input.publishToken === 'string' &&
      input.publishToken.trim().length > 0
    ) {
      await options.secretStore.set(
        RELAY_PUBLISH_TOKEN_KEY,
        input.publishToken.trim(),
      )
    }

    saveRelayConfigFile(options.getConfigPath(), {
      relayUrl: normalizedUrl,
      autoPublish: Boolean(input.autoPublish),
      lastPublishedAt: existing.lastPublishedAt,
      lastError: undefined,
    })

    return await getStatus()
  }

  async function clearConfig(): Promise<RelayStatus> {
    await options.secretStore.delete(RELAY_PUBLISH_TOKEN_KEY)
    try {
      fs.rmSync(options.getConfigPath(), { force: true })
    } catch {
      // Ignore cleanup errors.
    }
    return await getStatus()
  }

  async function publishNow(): Promise<RelayStatus> {
    const configPath = options.getConfigPath()
    const config = loadRelayConfigFile(configPath)
    const token = await options.secretStore.get(RELAY_PUBLISH_TOKEN_KEY)
    const trimmedToken = token?.trim() ?? ''

    if (!config.relayUrl || !trimmedToken) {
      const errorMessage = 'יש להגדיר כתובת Relay וטוקן פרסום לפני שליחת תמונת מצב.'
      if (config.relayUrl || config.autoPublish !== undefined) {
        saveRelayConfigFile(configPath, {
          ...config,
          lastError: errorMessage,
        })
      }
      const status = await getStatus()
      return {
        ...status,
        lastError: errorMessage,
      }
    }

    let normalizedUrl: string
    try {
      normalizedUrl = validateRelayUrl(config.relayUrl)
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'כתובת ה־Relay אינה תקינה.'
      saveRelayConfigFile(configPath, {
        ...config,
        lastError: errorMessage,
      })
      return await getStatus()
    }

    try {
      const snapshot = buildFamfinSnapshot(options.getLocalBackend(), {
        now: new Date(now()),
      })
      const response = await fetchFn(`${normalizedUrl}/api/snapshot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${trimmedToken}`,
        },
        body: JSON.stringify(snapshot),
        signal: AbortSignal.timeout(30_000),
      })

      if (!response.ok) {
        const errorMessage = await extractHttpErrorMessage(response)
        saveRelayConfigFile(configPath, {
          ...config,
          relayUrl: normalizedUrl,
          lastError: errorMessage,
        })
        return await getStatus()
      }

      saveRelayConfigFile(configPath, {
        ...config,
        relayUrl: normalizedUrl,
        lastPublishedAt: now(),
        lastError: undefined,
      })
      return await getStatus()
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'פרסום תמונת המצב נכשל.'
      saveRelayConfigFile(configPath, {
        ...config,
        relayUrl: normalizedUrl,
        lastError: errorMessage,
      })
      return await getStatus()
    }
  }

  async function deployCloudflare(
    input: RelayDeployInput = {},
    onProgress?: (step: RelayDeployStep) => void,
  ): Promise<RelayDeployResult> {
    const cf = resolveCloudflareScript()
    if (!cf) {
      throw new Error(
        'תיקיית apps/mcp-relay לא נמצאה בסביבה זו. ניתן להגדיר כתובת וטוקן ידנית.',
      )
    }

    const args = [cf.scriptPath, '--non-interactive']
    if (input.redeploy) {
      args.push('--redeploy')
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PATH: buildChildPath(),
      FAMFIN_DEPLOY_CONFIG_DIR: cf.configDir,
      ...(input.workerName?.trim()
        ? { FAMFIN_DEPLOY_WORKER_NAME: input.workerName.trim() }
        : {}),
      ...(input.passphrase?.trim()
        ? { FAMFIN_DEPLOY_PASSPHRASE: input.passphrase.trim() }
        : {}),
    }

    const scriptResult = await new Promise<{
      relayUrl?: string
      publishToken?: string
      passphrase?: string
      redeployed?: boolean
    }>((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: cf.dir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      let stdoutBuf = ''
      let stderrText = ''
      let parsedResult: {
        relayUrl?: string
        publishToken?: string
        passphrase?: string
        redeployed?: boolean
      } | null = null

      const handleLine = (line: string) => {
        const trimmed = line.trim()
        if (trimmed.startsWith(STEP_PREFIX)) {
          try {
            const step = JSON.parse(
              trimmed.slice(STEP_PREFIX.length),
            ) as RelayDeployStep
            onProgress?.(step)
          } catch {
            // Ignore malformed step line
          }
          return
        }
        if (trimmed.startsWith(RESULT_PREFIX)) {
          try {
            parsedResult = JSON.parse(trimmed.slice(RESULT_PREFIX.length)) as {
              relayUrl?: string
              publishToken?: string
              passphrase?: string
              redeployed?: boolean
            }
          } catch {
            // Ignore malformed result line
          }
        }
      }

      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        stdoutBuf += chunk
        const lines = stdoutBuf.split('\n')
        stdoutBuf = lines.pop() ?? ''
        for (const line of lines) {
          handleLine(line)
        }
      })

      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        stderrText += chunk
      })

      child.on('error', (error) => {
        reject(error)
      })

      child.on('close', (code) => {
        if (stdoutBuf.trim()) {
          handleLine(stdoutBuf)
        }
        if (code !== 0) {
          const msg = stderrText.trim() || `תהליך ההקמה הסתיים בקוד ${code ?? 'לא ידוע'}.`
          reject(new Error(msg))
          return
        }
        if (!parsedResult) {
          reject(new Error('לא התקבלה תוצאת הקמה תקינה מ־Cloudflare.'))
          return
        }
        resolve(parsedResult)
      })
    })

    let status: RelayStatus
    if (scriptResult.redeployed) {
      status = await getStatus()
    } else {
      if (!scriptResult.relayUrl || !scriptResult.publishToken) {
        throw new Error('ההקמה לא החזירה כתובת Relay וטוקן פרסום.')
      }
      await saveConfig({
        relayUrl: scriptResult.relayUrl,
        publishToken: scriptResult.publishToken,
        autoPublish: true,
      })
      onProgress?.({
        step: 'publish',
        message: 'מפרסם תמונת מצב ראשונה לשרת...',
      })
      status = await publishNow()
    }

    const health = await checkHealth()
    const resolvedUrl = status.relayUrl ?? scriptResult.relayUrl ?? ''

    return {
      status,
      health,
      mcpUrl: resolvedUrl ? `${resolvedUrl.replace(/\/+$/, '')}/mcp` : '',
      ...(scriptResult.passphrase
        ? { passphrase: scriptResult.passphrase }
        : {}),
    }
  }

  return {
    getStatus,
    saveConfig,
    clearConfig,
    publishNow,
    checkHealth,
    deployCloudflare,
  }
}
