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
  /** Notifies in-process listeners when an external process (e.g. local MCP) commits a write. */
  notifyExternalCommit: () => void
  onCommit: (listener: CommitListener) => () => void
  close: () => void
}

export interface CreateBackendDbOptions {
  /** Absolute file path or ':memory:'. */
  dbPath: string
  /** Optional path to Drizzle SQL migrations folder. */
  migrationsFolder?: string
  /** Open SQLite strictly read-only (enforced at the file handle level). */
  readonly?: boolean
}

export function createBackendDb(
  options: CreateBackendDbOptions,
) {
  const isReadOnly = Boolean(options.readonly)

  if (!isReadOnly && options.dbPath !== ':memory:') {
    const dir = path.dirname(options.dbPath)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  const sqlite = isReadOnly
    ? new Database(options.dbPath, { readonly: true, fileMustExist: true })
    : new Database(options.dbPath)

  // Standard durability & concurrency pragmas for a local desktop SQLite DB.
  // Always set busy_timeout BEFORE journal_mode so concurrent WAL openers wait instead of throwing SQLITE_BUSY.
  sqlite.pragma('busy_timeout = 5000')
  if (!isReadOnly && options.dbPath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL')
    try {
      fs.chmodSync(options.dbPath, 0o600)
    } catch {
      // Best-effort permission tightening on non-POSIX filesystems.
    }
  }
  if (!isReadOnly) {
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma('synchronous = NORMAL')
  }

  const db = drizzle(sqlite, { schema })

  if (!isReadOnly && options.migrationsFolder) {
    migrate(db, { migrationsFolder: options.migrationsFolder })
  }

  let revision = 0
  let txDepth = 0
  const listeners = new Set<CommitListener>()

  const runInTransaction = sqlite.transaction((fn: () => unknown) => fn())

  function notifyListeners() {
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

  function writeTransaction<T>(fn: (txDb: BackendDrizzleDb) => T) {
    if (isReadOnly) {
      throw new Error('Cannot execute writeTransaction on a read-only database')
    }
    txDepth += 1
    let committed = false
    try {
      const result = (
        txDepth === 1
          ? runInTransaction.immediate(() => fn(db))
          : runInTransaction(() => fn(db))
      ) as T
      committed = true
      return result
    } finally {
      txDepth -= 1
      if (committed && txDepth === 0) {
        notifyListeners()
      }
    }
  }

  return {
    sqlite,
    db,
    getRevision: () => revision,
    writeTransaction,
    notifyExternalCommit: notifyListeners,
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
