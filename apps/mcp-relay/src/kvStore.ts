import { parseFamfinSnapshot } from '@famfin/shared'
import {
  decryptSnapshotPayload,
  deriveAes256Key,
  encryptSnapshotPayload,
} from './crypto.ts'
import type { FamfinSnapshot } from '@famfin/shared'
import type { SnapshotStore } from './store.ts'

export interface KvNamespaceLike {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
}

const DEFAULT_KV_KEY = 'famfin:snapshot:v1'

export class KvSnapshotStore implements SnapshotStore {
  readonly #kv: KvNamespaceLike
  readonly #key: Buffer
  readonly #kvKey: string

  constructor(
    kv: KvNamespaceLike,
    options: { encryptionSecret: string; kvKey?: string },
  ) {
    const secret = options.encryptionSecret.trim()
    if (!secret) {
      throw new Error(
        'KvSnapshotStore requires a non-empty encryptionSecret for encryption at rest.',
      )
    }
    this.#kv = kv
    this.#key = deriveAes256Key(secret)
    this.#kvKey = options.kvKey ?? DEFAULT_KV_KEY
  }

  async get() {
    const raw = await this.#kv.get(this.#kvKey)
    if (!raw) return null
    const plaintext = decryptSnapshotPayload(raw, this.#key)
    return parseFamfinSnapshot(JSON.parse(plaintext))
  }

  async set(snapshot: FamfinSnapshot) {
    const validated = parseFamfinSnapshot(snapshot)
    const encrypted = encryptSnapshotPayload(
      JSON.stringify(validated),
      this.#key,
    )
    await this.#kv.put(this.#kvKey, encrypted)
  }
}
