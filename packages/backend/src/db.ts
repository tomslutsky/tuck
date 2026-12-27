import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'

export type BackendDrizzleDb = BetterSQLite3Database<typeof schema>

export type CommitListener = (revision: number) => void

export interface BackendDatabase {
  readonly sqlite: Database.Database
  readonly db: BackendDrizzleDb
  /** Monotonic counter incremented after every committed write transaction. */
  getRevision: () => number
  /**
   * Executes `fn` inside a synchronous SQLite write transaction.
   * Nested calls use SQLite savepoints via `better-sqlite3` and only notify
   * listeners when the outermost transaction commits. Rollbacks never notify.
   */
  writeTransaction: <T>(fn: (db: BackendDrizzleDb) => T) => T
  onCommit: (listener: CommitListener) => () => void
  close: () => void
}

export interface CreateBackendDbOptions {
  /** Absolute file path or ':memory:'. */
  dbPath: string
  /** Optional path to Drizzle SQL migrations folder. */
  migrationsFolder?: string
}

export function createBackendDb(
  options: CreateBackendDbOptions,
): BackendDatabase {
  if (options.dbPath !== ':memory:') {
    const dir = path.dirname(options.dbPath)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  const sqlite = new Database(options.dbPath)

  // Standard durability & concurrency pragmas for a local desktop SQLite DB.
  if (options.dbPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL')
    try {
      fs.chmodSync(options.dbPath, 0o600)
    } catch {
      // Best-effort permission tightening on non-POSIX filesystems.
    }
  }
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  sqlite.pragma('synchronous = NORMAL')

  const db = drizzle(sqlite, { schema })

  if (options.migrationsFolder) {
    migrate(db, { migrationsFolder: options.migrationsFolder })
  }

  let revision = 0
  let txDepth = 0
  const listeners = new Set<CommitListener>()

  const runInTransaction = sqlite.transaction((fn: () => unknown) => fn())

  function writeTransaction<T>(fn: (txDb: BackendDrizzleDb) => T): T {
    txDepth += 1
    let committed = false
    try {
      const result = runInTransaction(() => fn(db)) as T
      committed = true
      return result
    } finally {
      txDepth -= 1
      if (committed && txDepth === 0) {
        revision += 1
        const currentRev = revision
        for (const listener of listeners) {
          try {
            listener(currentRev)
          } catch {
            // Isolate listener errors from committed writes.
          }
        }
      }
    }
  }

  return {
    sqlite,
    db,
    getRevision: () => revision,
    writeTransaction,
    onCommit(listener: CommitListener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      listeners.clear()
      sqlite.close()
    },
  }
}
