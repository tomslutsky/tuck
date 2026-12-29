import fs from 'node:fs'
import path from 'node:path'
import { buildFamfinSnapshot } from '@famfin/mcp'
import type { LocalBackend } from '@famfin/backend'
import type { SecretStore } from '@famfin/collector'
import type { RelaySaveConfigInput, RelayStatus } from './agentTypes.ts'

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
  fetchFn?: typeof fetch
  now?: () => number
}

export function createRelayPublisher(options: CreateRelayPublisherOptions) {
  const fetchFn = options.fetchFn ?? fetch
  const now = options.now ?? (() => Date.now())

  async function getStatus(): Promise<RelayStatus> {
    const config = loadRelayConfigFile(options.getConfigPath())
    const token = await options.secretStore.get(RELAY_PUBLISH_TOKEN_KEY)
    const hasToken = Boolean(token && token.trim().length > 0)
    const relayUrl = config.relayUrl ?? null

    return {
      configured: Boolean(relayUrl && hasToken),
      relayUrl,
      hasToken,
      autoPublish: Boolean(config.autoPublish),
      lastPublishedAt: config.lastPublishedAt ?? null,
      lastError: config.lastError ?? null,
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

  return {
    getStatus,
    saveConfig,
    clearConfig,
    publishNow,
  }
}
