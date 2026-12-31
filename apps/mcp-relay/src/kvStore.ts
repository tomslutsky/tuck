import { parseTuckSnapshot } from '@tuck/shared'
import {
  decryptSnapshotPayload,
  deriveAes256Key,
  encryptSnapshotPayload,
} from './crypto.ts'
import type { TuckSnapshot } from '@tuck/shared'
import type { SnapshotStore } from './store.ts'

export interface KvNamespaceLike {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
}

const DEFAULT_KV_KEY = 'tuck:snapshot:v1'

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
    return parseTuckSnapshot(JSON.parse(plaintext))
  }

  async set(snapshot: TuckSnapshot) {
    const validated = parseTuckSnapshot(snapshot)
    const encrypted = encryptSnapshotPayload(
      JSON.stringify(validated),
      this.#key,
    )
    await this.#kv.put(this.#kvKey, encrypted)
  }
}
