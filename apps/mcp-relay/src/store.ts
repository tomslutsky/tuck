import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseFamfinSnapshot } from '@famfin/shared'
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

export class FileSnapshotStore implements SnapshotStore {
  readonly dataDir: string
  readonly filePath: string

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir)
    this.filePath = path.join(this.dataDir, 'snapshot.json')
  }

  async get() {
    try {
      const raw = await readFile(this.filePath, 'utf8')
      return parseFamfinSnapshot(JSON.parse(raw))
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
    const payload = `${JSON.stringify(validated, null, 2)}\n`

    try {
      await writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 })
      await chmod(tmpPath, 0o600)
      await rename(tmpPath, this.filePath)
      await chmod(this.filePath, 0o600)
    } catch (error) {
      await unlink(tmpPath).catch(() => undefined)
      throw error
    }
  }
}
