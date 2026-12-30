import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import type { BackendDatabase } from './db.ts'

export interface ExportDatabaseBackupResult {
  path: string
  sizeBytes: number
}

export interface BackupValidationSummary {
  accounts: number
  transactions: number
  brokerageAccounts: number
  equityGrants: number
  pensionAccounts: number
}

export type ValidateBackupFileResult =
  | { ok: true; summary: BackupValidationSummary }
  | { ok: false; error: string }

export interface AutoBackupEntry {
  fileName: string
  path: string
  kind: 'pre-migration' | 'pre-restore'
  sizeBytes: number
  modifiedAt: number
}

const REQUIRED_TABLES = [
  'households',
  'normalized_accounts',
  'normalized_transactions',
  '__drizzle_migrations',
] as const

export function exportDatabaseBackup(
  db: Pick<BackendDatabase, 'sqlite' | 'dbPath'>,
  destPath: string,
): ExportDatabaseBackupResult {
  const resolvedDest = path.resolve(destPath)
  if (db.dbPath !== ':memory:' && resolvedDest === path.resolve(db.dbPath)) {
    throw new Error('לא ניתן לשמור גיבוי על גבי קובץ מסד הנתונים הפעיל.')
  }

  fs.mkdirSync(path.dirname(resolvedDest), { recursive: true, mode: 0o700 })

  if (fs.existsSync(resolvedDest)) {
    fs.rmSync(resolvedDest, { force: true })
  }

  db.sqlite.prepare('VACUUM INTO ?').run(resolvedDest)

  try {
    fs.chmodSync(resolvedDest, 0o600)
  } catch {
    // Best-effort permission tightening on non-POSIX filesystems.
  }

  const sizeBytes = fs.statSync(resolvedDest).size
  return { path: resolvedDest, sizeBytes }
}

export function validateBackupFile(filePath: string): ValidateBackupFileResult {
  const resolvedPath = path.resolve(filePath)
  if (!fs.existsSync(resolvedPath)) {
    return { ok: false as const, error: 'קובץ הגיבוי שנבחר לא נמצא.' }
  }

  let sqlite: Database.Database | null = null
  try {
    sqlite = new Database(resolvedPath, {
      readonly: true,
      fileMustExist: true,
    })

    const integrityRows = sqlite.pragma('integrity_check') as Array<{
      integrity_check?: string
    }>
    const isOk =
      integrityRows.length === 1 &&
      integrityRows[0]?.integrity_check?.toLowerCase() === 'ok'
    if (!isOk) {
      return {
        ok: false as const,
        error: 'קובץ הגיבוי פגום ולא עבר בדיקת תקינות.',
      }
    }

    const tableRows = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>
    const tableSet = new Set(tableRows.map((row) => row.name))

    const missingTables = REQUIRED_TABLES.filter((name) => !tableSet.has(name))
    if (missingTables.length > 0) {
      return {
        ok: false as const,
        error:
          'הקובץ שנבחר אינו גיבוי תקין של Tuck (חסרות טבלאות נדרשות).',
      }
    }

    const countTable = (tableName: string) => {
      if (!tableSet.has(tableName)) return 0
      const row = sqlite!
        .prepare(`SELECT COUNT(*) AS count FROM "${tableName}"`)
        .get() as { count: number } | undefined
      return Number(row?.count ?? 0)
    }

    return {
      ok: true as const,
      summary: {
        accounts: countTable('normalized_accounts'),
        transactions: countTable('normalized_transactions'),
        brokerageAccounts: countTable('normalized_brokerage_accounts'),
        equityGrants: countTable('equity_grants'),
        pensionAccounts: countTable('pension_accounts'),
      },
    }
  } catch {
    return {
      ok: false as const,
      error: 'לא ניתן לפתוח את הקובץ כמסד נתונים תקין של SQLite.',
    }
  } finally {
    try {
      sqlite?.close()
    } catch {
      // Ignore close errors on corrupt handles.
    }
  }
}

export function listAutoBackups(dbPath: string): Array<AutoBackupEntry> {
  if (dbPath === ':memory:') return []
  const dir = path.dirname(dbPath)
  const baseName = path.basename(dbPath)
  if (!fs.existsSync(dir)) return []

  const preMigrationPrefix = `${baseName}.pre-migration-`
  const preRestorePrefix = `${baseName}.pre-restore-`
  const suffix = '.bak'

  const entries: Array<AutoBackupEntry> = []
  for (const fileName of fs.readdirSync(dir)) {
    if (!fileName.endsWith(suffix)) continue
    let kind: AutoBackupEntry['kind'] | null = null
    if (fileName.startsWith(preMigrationPrefix)) {
      kind = 'pre-migration'
    } else if (fileName.startsWith(preRestorePrefix)) {
      kind = 'pre-restore'
    }
    if (!kind) continue

    const fullPath = path.join(dir, fileName)
    try {
      const stat = fs.statSync(fullPath)
      if (!stat.isFile()) continue
      entries.push({
        fileName,
        path: fullPath,
        kind,
        sizeBytes: stat.size,
        modifiedAt: stat.mtimeMs,
      })
    } catch {
      // Ignore files removed concurrently.
    }
  }

  entries.sort(
    (a, b) =>
      b.modifiedAt - a.modifiedAt || b.fileName.localeCompare(a.fileName),
  )
  return entries
}
