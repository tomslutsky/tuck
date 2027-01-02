import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'

export type BackendDrizzleDb = BetterSQLite3Database<typeof schema>

export type CommitDomain =
  | 'assistant'
  | 'ledger'
  | 'cashflow'
  | 'investments'
  | 'pension'
  | 'planning'
  | 'sync'
  | 'fx'
  | 'visitDiff'
  | 'insights'

export interface CommitEvent {
  readonly revision: number
  readonly domains?: ReadonlyArray<CommitDomain>
}

export interface WriteTransactionOptions {
  readonly domain?: CommitDomain
  readonly domains?: ReadonlyArray<CommitDomain>
}

export type CommitListener = (event: CommitEvent) => void

export interface BackendDatabase {
  readonly dbPath: string
  readonly sqlite: Database.Database
  readonly db: BackendDrizzleDb
  /** Monotonic counter incremented after every committed write transaction. */
  getRevision: () => number
  /**
   * Executes `fn` inside a synchronous SQLite write transaction.
   * Nested calls use SQLite savepoints via `better-sqlite3` and only notify
   * listeners when the outermost transaction commits. Rollbacks never notify.
   */
  writeTransaction: <T>(
    fn: (db: BackendDrizzleDb) => T,
    options?: WriteTransactionOptions,
  ) => T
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

const MAX_PRE_MIGRATION_BACKUPS = 5

interface DrizzleJournalFile {
  entries?: Array<{ when?: unknown }>
}

function hasPendingMigrations(
  sqlite: Database.Database,
  migrationsFolder: string,
) {
  const journalPath = path.join(migrationsFolder, 'meta', '_journal.json')
  if (!fs.existsSync(journalPath)) {
    return false
  }

  let latestFolderMillis = -Infinity
  try {
    const parsed = JSON.parse(
      fs.readFileSync(journalPath, 'utf8'),
    ) as DrizzleJournalFile
    if (!Array.isArray(parsed.entries) || parsed.entries.length === 0) {
      return false
    }
    for (const entry of parsed.entries) {
      const when = Number(entry.when)
      if (Number.isFinite(when) && when > latestFolderMillis) {
        latestFolderMillis = when
      }
    }
  } catch {
    return false
  }

  if (!Number.isFinite(latestFolderMillis)) {
    return false
  }

  const migrationsTable = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
    )
    .get() as { name: string } | undefined

  if (!migrationsTable) {
    return true
  }

  const lastRow = sqlite
    .prepare(
      'SELECT created_at FROM "__drizzle_migrations" ORDER BY created_at DESC LIMIT 1',
    )
    .get() as { created_at: number | string } | undefined

  if (!lastRow) {
    return true
  }

  return Number(lastRow.created_at) < latestFolderMillis
}

function createPreMigrationBackup(
  sqlite: Database.Database,
  dbPath: string,
  maxBackups = MAX_PRE_MIGRATION_BACKUPS,
) {
  const dir = path.dirname(dbPath)
  const baseName = path.basename(dbPath)
  const prefix = `${baseName}.pre-migration-`
  const suffix = '.bak'
  const ts = new Date().toISOString().replace(/[:.]/g, '-')

  let backupPath = path.join(dir, `${prefix}${ts}${suffix}`)
  let counter = 1
  while (fs.existsSync(backupPath)) {
    backupPath = path.join(
      dir,
      `${prefix}${ts}-${String(counter).padStart(2, '0')}${suffix}`,
    )
    counter += 1
  }

  sqlite.prepare('VACUUM INTO ?').run(backupPath)
  try {
    fs.chmodSync(backupPath, 0o600)
  } catch {
    // Best-effort permission tightening on non-POSIX filesystems.
  }

  try {
    const backups = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith(prefix) && name.endsWith(suffix))
      .sort((a, b) => {
        const stemA = a.slice(0, -suffix.length)
        const stemB = b.slice(0, -suffix.length)
        if (stemA === stemB) return 0
        return stemB > stemA ? 1 : -1
      })

    for (const stale of backups.slice(maxBackups)) {
      fs.rmSync(path.join(dir, stale), { force: true })
    }
  } catch {
    // Best-effort backup rotation.
  }

  return backupPath
}

export function createBackendDb(
  options: CreateBackendDbOptions,
) {
  const isReadOnly = Boolean(options.readonly)

  if (!isReadOnly && options.dbPath !== ':memory:') {
    const dir = path.dirname(options.dbPath)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  const dbAlreadyExisted =
    !isReadOnly &&
    options.dbPath !== ':memory:' &&
    fs.existsSync(options.dbPath) &&
    fs.statSync(options.dbPath).size > 0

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
    if (
      dbAlreadyExisted &&
      hasPendingMigrations(sqlite, options.migrationsFolder)
    ) {
      createPreMigrationBackup(sqlite, options.dbPath)
    }
    migrate(db, { migrationsFolder: options.migrationsFolder })
  }

  let revision = 0
  let txDepth = 0
  let pendingDomains = new Set<CommitDomain>()
  let pendingUntagged = false
  const listeners = new Set<CommitListener>()

  const runInTransaction = sqlite.transaction((fn: () => unknown) => fn())

  function notifyListeners(domains?: ReadonlyArray<CommitDomain>) {
    revision += 1
    const event: CommitEvent =
      domains && domains.length > 0
        ? { revision, domains: [...domains] }
        : { revision }
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // Isolate listener errors from committed writes.
      }
    }
  }

  function writeTransaction<T>(
    fn: (txDb: BackendDrizzleDb) => T,
    txOptions?: WriteTransactionOptions,
  ) {
    if (isReadOnly) {
      throw new Error('Cannot execute writeTransaction on a read-only database')
    }
    if (txDepth === 0) {
      pendingDomains = new Set<CommitDomain>()
      pendingUntagged = false
    }
    const specifiedDomains: Array<CommitDomain> = []
    if (txOptions?.domain) specifiedDomains.push(txOptions.domain)
    if (txOptions?.domains) specifiedDomains.push(...txOptions.domains)
    if (specifiedDomains.length === 0) {
      pendingUntagged = true
    } else {
      for (const d of specifiedDomains) pendingDomains.add(d)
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
      if (txDepth === 0) {
        const committedDomains = pendingUntagged
          ? undefined
          : Array.from(pendingDomains)
        pendingDomains = new Set<CommitDomain>()
        pendingUntagged = false
        if (committed) {
          notifyListeners(committedDomains)
        }
      }
    }
  }

  return {
    dbPath: options.dbPath,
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
