import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { SecretStore } from '@famfin/collector'

const SAFE_ACCOUNT_IDENTIFIER_RE = /^[A-Za-z0-9._:-]+$/

export interface SafeStorageLike {
  isEncryptionAvailable: () => boolean
  encryptString: (plainText: string) => Buffer
  decryptString: (encrypted: Buffer) => string
}

export interface ElectronSafeStorageSecretStoreOptions {
  filePath: string
  safeStorage: SafeStorageLike
}

interface EncryptedSecretFile {
  version: 1
  entries: Record<string, string>
}

function assertSafeAccount(account: string) {
  if (!account || !SAFE_ACCOUNT_IDENTIFIER_RE.test(account)) {
    throw new Error('Invalid secret store account identifier')
  }
}

export class ElectronSafeStorageSecretStore implements SecretStore {
  private readonly filePath: string
  private readonly safeStorage: SafeStorageLike

  constructor(options: ElectronSafeStorageSecretStoreOptions) {
    this.filePath = options.filePath
    this.safeStorage = options.safeStorage
  }

  private assertEncryptionAvailable() {
    if (!this.safeStorage.isEncryptionAvailable()) {
      throw new Error(
        'OS credential encryption is unavailable (Electron safeStorage is not ready). Refusing to store or read secrets without encryption.',
      )
    }
  }

  private readEntries() {
    if (!fs.existsSync(this.filePath)) {
      return Object.create(null) as Record<string, string>
    }

    const raw = fs.readFileSync(this.filePath, 'utf8')
    if (!raw.trim()) {
      return Object.create(null) as Record<string, string>
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Encrypted secret store file is corrupted')
    }

    const rawEntries =
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      'entries' in parsed &&
      parsed.entries &&
      typeof parsed.entries === 'object' &&
      !Array.isArray(parsed.entries)
        ? (parsed.entries as Record<string, unknown>)
        : null

    if (!rawEntries) {
      throw new Error('Encrypted secret store file has an invalid format')
    }

    const entries = Object.create(null) as Record<string, string>
    for (const [key, value] of Object.entries(rawEntries)) {
      if (SAFE_ACCOUNT_IDENTIFIER_RE.test(key) && typeof value === 'string') {
        entries[key] = value
      }
    }
    return entries
  }

  private writeEntries(entries: Record<string, string>) {
    const dir = path.dirname(this.filePath)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })

    const sortedEntries: Record<string, string> = {}
    for (const key of Object.keys(entries).sort()) {
      const value = entries[key]
      if (typeof value === 'string') {
        sortedEntries[key] = value
      }
    }

    const payload: EncryptedSecretFile = {
      version: 1,
      entries: sortedEntries,
    }
    const tmpPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`

    try {
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      })
      try {
        fs.chmodSync(tmpPath, 0o600)
      } catch {
        // Best-effort permission tightening on non-POSIX filesystems.
      }
      fs.renameSync(tmpPath, this.filePath)
    } catch (error) {
      try {
        fs.rmSync(tmpPath, { force: true })
      } catch {
        // Ignore temp file cleanup errors.
      }
      throw error
    }
  }

  async get(account: string) {
    assertSafeAccount(account)
    this.assertEncryptionAvailable()

    const entries = this.readEntries()
    const encoded = entries[account]
    if (encoded === undefined) {
      return null
    }

    const ciphertext = Buffer.from(encoded, 'base64')
    return this.safeStorage.decryptString(ciphertext)
  }

  async set(account: string, value: string) {
    assertSafeAccount(account)
    this.assertEncryptionAvailable()

    const entries = this.readEntries()
    const encrypted = this.safeStorage.encryptString(value)
    entries[account] = encrypted.toString('base64')
    this.writeEntries(entries)
  }

  async delete(account: string) {
    assertSafeAccount(account)
    if (!fs.existsSync(this.filePath)) {
      return
    }

    const entries = this.readEntries()
    if (!(account in entries)) {
      return
    }

    delete entries[account]
    this.writeEntries(entries)
  }

  async listAccounts() {
    const entries = this.readEntries()
    return Object.keys(entries).sort()
  }
}
