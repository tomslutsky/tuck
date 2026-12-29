import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseFamfinSnapshot } from '@famfin/shared'
import {
  decryptSnapshotPayload,
  deriveAes256Key,
  encryptSnapshotPayload,
} from './crypto.ts'
import type { FamfinSnapshot } from '@famfin/shared'

export interface SnapshotStore {
  get: () => Promise<FamfinSnapshot | null>
  set: (snapshot: FamfinSnapshot) => Promise<void>
}

export class InMemorySnapshotStore implements SnapshotStore {
  #snapshot: FamfinSnapshot | null

  constructor(initial: FamfinSnapshot | null = null) {
    this.#snapshot = initial ? parseFamfinSnapshot(initial) : null
  }

  get() {
    return Promise.resolve(this.#snapshot)
  }

  set(snapshot: FamfinSnapshot) {
    this.#snapshot = parseFamfinSnapshot(snapshot)
    return Promise.resolve()
  }
}

export interface FileSnapshotStoreOptions {
  /**
   * Secret used to derive an AES-256-GCM key for encryption at rest.
   * When provided, snapshots are stored encrypted in `snapshot.json.enc`.
   */
  encryptionSecret?: string
}

export class FileSnapshotStore implements SnapshotStore {
  readonly dataDir: string
  readonly filePath: string
  readonly encrypted: boolean
  readonly #key: Buffer | null

  constructor(dataDir: string, options: FileSnapshotStoreOptions = {}) {
    this.dataDir = path.resolve(dataDir)
    const secret = options.encryptionSecret?.trim()
    this.#key = secret ? deriveAes256Key(secret) : null
    this.encrypted = this.#key !== null
    this.filePath = path.join(
      this.dataDir,
      this.encrypted ? 'snapshot.json.enc' : 'snapshot.json',
    )
  }

  async get() {
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const jsonText = this.#key ? decryptSnapshotPayload(raw, this.#key) : raw
      return parseFamfinSnapshot(JSON.parse(jsonText))
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return null
      }
      throw error
    }
  }

  async set(snapshot: FamfinSnapshot) {
    const validated = parseFamfinSnapshot(snapshot)
    await mkdir(this.dataDir, { recursive: true, mode: 0o700 })

    const tmpPath = path.join(this.dataDir, `snapshot.${randomUUID()}.tmp`)
    const jsonText = `${JSON.stringify(validated, null, 2)}\n`
    const payload = this.#key
      ? encryptSnapshotPayload(jsonText, this.#key)
      : jsonText

    try {
      await writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 })
      await chmod(tmpPath, 0o600)
      await rename(tmpPath, this.filePath)
      await chmod(this.filePath, 0o600)
      if (this.encrypted) {
        // Remove any legacy plaintext file if upgrading to encrypted storage.
        await unlink(path.join(this.dataDir, 'snapshot.json')).catch(
          () => undefined,
        )
      }
    } catch (error) {
      await unlink(tmpPath).catch(() => undefined)
      throw error
    }
  }
}
