import { execFile, spawn } from 'node:child_process'
import { RAW_INGESTION_PROVIDERS } from '@famfin/shared'
import type { RawIngestionPayload } from '@famfin/shared'

export type RawIngestionProvider = RawIngestionPayload['source']['provider']

export const DEFAULT_KEYCHAIN_SERVICE = 'com.famfin.collector'
export const INGEST_CONFIG_ACCOUNT = 'ingest-config'
const MANIFEST_ACCOUNT = '__famfin_accounts__'
const SAFE_KEYCHAIN_IDENTIFIER_RE = /^[A-Za-z0-9._:-]+$/

const VALID_PROVIDER_SET = new Set<string>(RAW_INGESTION_PROVIDERS)

export interface IngestConfig {
  token: string
  url: string
}

export interface SecretStore {
  get: (account: string) => Promise<string | null>
  set: (account: string, value: string) => Promise<void>
  delete: (account: string) => Promise<void>
  listAccounts: () => Promise<Array<string>>
}

export type ExecFileFn = (
  file: string,
  args: ReadonlyArray<string>,
) => Promise<{ stdout: string; stderr: string }>

export type SpawnFn = typeof spawn

export interface MacOsKeychainStoreOptions {
  service?: string
  securityBinary?: string
  spawnFn?: SpawnFn
  execFileFn?: ExecFileFn
}

function assertSafeIdentifier(value: string, label: string): void {
  if (!value || !SAFE_KEYCHAIN_IDENTIFIER_RE.test(value)) {
    throw new Error(`Invalid Keychain ${label} identifier`)
  }
}

function defaultExecFile(
  file: string,
  args: ReadonlyArray<string>,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          const enriched = Object.assign(error, { stdout, stderr })
          reject(enriched)
          return
        }
        resolve({ stdout, stderr })
      },
    )
  })
}

function isKeychainNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: unknown; stderr?: unknown; message?: unknown }
  if (err.code === 44) return true
  const combined = `${String(err.stderr ?? '')} ${String(err.message ?? '')}`.toLowerCase()
  return (
    combined.includes('could not be found') ||
    combined.includes('errsecitemnotfound')
  )
}

export class MacOsKeychainStore implements SecretStore {
  private readonly service: string
  private readonly securityBinary: string
  private readonly spawnFn: SpawnFn
  private readonly execFileFn: ExecFileFn

  constructor(options: MacOsKeychainStoreOptions = {}) {
    const service = options.service ?? DEFAULT_KEYCHAIN_SERVICE
    assertSafeIdentifier(service, 'service')
    this.service = service
    this.securityBinary = options.securityBinary ?? '/usr/bin/security'
    this.spawnFn = options.spawnFn ?? spawn
    this.execFileFn = options.execFileFn ?? defaultExecFile
  }

  private async writeRaw(account: string, value: string): Promise<void> {
    assertSafeIdentifier(account, 'account')
    const encoded = Buffer.from(value, 'utf8').toString('base64')
    const commandLine = `add-generic-password -U -s ${this.service} -a ${account} -w ${encoded}\n`

    await new Promise<void>((resolve, reject) => {
      const child = this.spawnFn(this.securityBinary, ['-i'], {
        stdio: ['pipe', 'pipe', 'pipe'],
      })

      let stderr = ''
      child.stderr?.setEncoding?.('utf8')
      child.stderr?.on('data', (chunk: string | Buffer) => {
        stderr += String(chunk)
      })

      child.on('error', () => {
        reject(new Error('Failed to launch macOS Keychain utility'))
      })

      child.on('close', (code) => {
        if (code !== 0) {
          reject(
            new Error(
              `macOS Keychain write failed (exit code ${String(code ?? 'unknown')})`,
            ),
          )
          return
        }
        if (stderr.toLowerCase().includes('security:')) {
          reject(new Error('macOS Keychain rejected the secret update'))
          return
        }
        resolve()
      })

      if (!child.stdin) {
        reject(new Error('macOS Keychain stdin is unavailable'))
        return
      }

      child.stdin.write(commandLine, 'utf8')
      child.stdin.end()
    })
  }

  private async readRaw(account: string): Promise<string | null> {
    assertSafeIdentifier(account, 'account')
    try {
      const { stdout } = await this.execFileFn(this.securityBinary, [
        'find-generic-password',
        '-s',
        this.service,
        '-a',
        account,
        '-w',
      ])
      const trimmed = stdout.trim()
      if (!trimmed) return null
      return Buffer.from(trimmed, 'base64').toString('utf8')
    } catch (error) {
      if (isKeychainNotFoundError(error)) {
        return null
      }
      throw new Error('Failed to read secret from macOS Keychain')
    }
  }

  private async deleteRaw(account: string): Promise<void> {
    assertSafeIdentifier(account, 'account')
    try {
      await this.execFileFn(this.securityBinary, [
        'delete-generic-password',
        '-s',
        this.service,
        '-a',
        account,
      ])
    } catch (error) {
      if (isKeychainNotFoundError(error)) {
        return
      }
      throw new Error('Failed to delete secret from macOS Keychain')
    }
  }

  async get(account: string): Promise<string | null> {
    return this.readRaw(account)
  }

  async set(account: string, value: string): Promise<void> {
    if (account === MANIFEST_ACCOUNT) {
      throw new Error('Reserved Keychain account name')
    }
    await this.writeRaw(account, value)
    const accounts = await this.listAccounts()
    if (!accounts.includes(account)) {
      const updated = [...accounts, account].sort()
      await this.writeRaw(MANIFEST_ACCOUNT, JSON.stringify(updated))
    }
  }

  async delete(account: string): Promise<void> {
    if (account === MANIFEST_ACCOUNT) {
      throw new Error('Reserved Keychain account name')
    }
    await this.deleteRaw(account)
    const accounts = await this.listAccounts()
    if (accounts.includes(account)) {
      const updated = accounts.filter((entry) => entry !== account)
      await this.writeRaw(MANIFEST_ACCOUNT, JSON.stringify(updated))
    }
  }

  async listAccounts(): Promise<Array<string>> {
    const raw = await this.readRaw(MANIFEST_ACCOUNT)
    if (!raw) return []
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return parsed.filter((item): item is string => typeof item === 'string')
    } catch {
      return []
    }
  }
}

export class InMemorySecretStore implements SecretStore {
  private readonly items = new Map<string, string>()

  get(account: string): Promise<string | null> {
    return Promise.resolve(this.items.get(account) ?? null)
  }

  set(account: string, value: string): Promise<void> {
    assertSafeIdentifier(account, 'account')
    this.items.set(account, value)
    return Promise.resolve()
  }

  delete(account: string): Promise<void> {
    this.items.delete(account)
    return Promise.resolve()
  }

  listAccounts(): Promise<Array<string>> {
    return Promise.resolve([...this.items.keys()].sort())
  }
}

export function providerAccountKey(provider: RawIngestionProvider): string {
  return `provider:${provider}`
}

export async function loadIngestConfig(
  store: SecretStore,
): Promise<IngestConfig | null> {
  const raw = await store.get(INGEST_CONFIG_ACCOUNT)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<IngestConfig>
    if (typeof parsed.token !== 'string' || typeof parsed.url !== 'string') {
      return null
    }
    return { token: parsed.token, url: parsed.url }
  } catch {
    return null
  }
}

export async function saveIngestConfigToStore(
  store: SecretStore,
  config: IngestConfig,
): Promise<void> {
  await store.set(
    INGEST_CONFIG_ACCOUNT,
    JSON.stringify({ token: config.token, url: config.url }),
  )
}

export async function deleteIngestConfigFromStore(
  store: SecretStore,
): Promise<void> {
  await store.delete(INGEST_CONFIG_ACCOUNT)
}

export async function loadProviderCredentials(
  store: SecretStore,
  provider: RawIngestionProvider,
): Promise<Record<string, string> | null> {
  const raw = await store.get(providerAccountKey(provider))
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') {
        result[key] = value
      }
    }
    return result
  } catch {
    return null
  }
}

export async function saveProviderCredentialsToStore(
  store: SecretStore,
  provider: RawIngestionProvider,
  credentials: Record<string, string>,
): Promise<void> {
  await store.set(providerAccountKey(provider), JSON.stringify(credentials))
}

export async function deleteProviderCredentialsFromStore(
  store: SecretStore,
  provider: RawIngestionProvider,
): Promise<void> {
  await store.delete(providerAccountKey(provider))
}

export async function listConfiguredProviders(
  store: SecretStore,
): Promise<Array<RawIngestionProvider>> {
  const accounts = await store.listAccounts()
  const providers: Array<RawIngestionProvider> = []
  for (const account of accounts) {
    if (!account.startsWith('provider:')) continue
    const candidate = account.slice('provider:'.length)
    if (VALID_PROVIDER_SET.has(candidate)) {
      providers.push(candidate as RawIngestionProvider)
    }
  }
  return providers
}
