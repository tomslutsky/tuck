import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createLocalBackend,
  exportDatabaseBackup,
  listAutoBackups,
  validateBackupFile,
} from './index.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { LocalBackend } from './index.ts'

function makeBankPayload(
  overrides: Partial<RawIngestionPayload> = {},
): RawIngestionPayload {
  return {
    batchId: overrides.batchId ?? 'backup-test-batch-1',
    source: overrides.source ?? {
      collector: 'israeli-bank-scrapers',
      collectorVersion: '6.13.3',
      provider: 'hapoalim',
      mode: 'fixture',
    },
    coverage: overrides.coverage ?? {
      startDate: '2026-12-01',
      scrapedAt: '2026-12-20T10:00:00.000Z',
      combineInstallments: false,
    },
    accounts: overrides.accounts ?? [
      {
        accountNumber: '12-345-67890',
        currency: 'ILS',
        balance: 25000,
        balanceDate: '2026-12-20',
        txns: [
          {
            type: 'normal',
            identifier: 'tx-b1',
            date: '2026-12-10',
            processedDate: '2026-12-10',
            originalAmount: -120,
            originalCurrency: 'ILS',
            chargedAmount: -120,
            chargedCurrency: 'ILS',
            description: 'סופרמרקט',
            status: 'completed',
          },
          {
            type: 'normal',
            identifier: 'tx-b2',
            date: '2026-12-12',
            processedDate: '2026-12-12',
            originalAmount: -55,
            originalCurrency: 'ILS',
            chargedAmount: -55,
            chargedCurrency: 'ILS',
            description: 'בית קפה',
            status: 'completed',
          },
        ],
      },
    ],
  }
}

describe('Local SQLite backup & restore helpers', () => {
  const openBackends: Array<LocalBackend> = []
  const tempDirs: Array<string> = []

  afterEach(() => {
    while (openBackends.length > 0) {
      openBackends.pop()?.close()
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-backup-'))
    tempDirs.push(dir)
    const dbPath = path.join(dir, 'famfin.db')
    const backend = createLocalBackend({ dbPath })
    openBackends.push(backend)
    return { dir, dbPath, backend, caller: backend.createCaller() }
  }

  it('exports a WAL-safe backup, overwrites an existing target, and validates summary counts', async () => {
    const { dir, backend, caller } = setup()

    await caller.sync.ingestBankBatch(makeBankPayload())
    await caller.investments.upsertEquityGrant({
      provider: 'schwab',
      grantId: 'G-100',
      employerSymbol: 'ACME',
      grantType: 'rsu',
      totalShares: 100,
      vestedShares: 25,
      unvestedShares: 75,
      soldShares: 0,
    })

    const destPath = path.join(dir, 'exports', 'Tuck-backup.db')
    const first = exportDatabaseBackup(backend.backendDb, destPath)
    expect(first.path).toBe(path.resolve(destPath))
    expect(first.sizeBytes).toBeGreaterThan(0)

    if (process.platform !== 'win32') {
      const mode = fs.statSync(destPath).mode & 0o777
      expect(mode).toBe(0o600)
    }

    // Overwriting an existing destination should succeed cleanly (VACUUM INTO requires pre-deletion).
    const second = exportDatabaseBackup(backend.backendDb, destPath)
    expect(second.sizeBytes).toBeGreaterThan(0)

    const validation = validateBackupFile(destPath)
    expect(validation).toEqual({
      ok: true,
      summary: {
        accounts: 1,
        transactions: 2,
        brokerageAccounts: 0,
        equityGrants: 1,
        pensionAccounts: 0,
      },
    })
  })

  it('rejects overwriting the live database file in place', () => {
    const { dbPath, backend } = setup()
    expect(() => exportDatabaseBackup(backend.backendDb, dbPath)).toThrow()
  })

  it('rejects missing, corrupt, and non-Tuck SQLite files in validateBackupFile', () => {
    const { dir } = setup()

    // Missing file
    const missing = validateBackupFile(path.join(dir, 'does-not-exist.db'))
    expect(missing.ok).toBe(false)

    // Corrupt / non-SQLite file
    const corruptPath = path.join(dir, 'corrupt.db')
    fs.writeFileSync(corruptPath, 'this is not a sqlite database file')
    const corrupt = validateBackupFile(corruptPath)
    expect(corrupt.ok).toBe(false)

    // Valid SQLite DB without Tuck schema tables
    const foreignPath = path.join(dir, 'other-app.db')
    const foreignDb = new Database(foreignPath)
    try {
      foreignDb.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);')
      foreignDb.exec("INSERT INTO notes (body) VALUES ('hello');")
    } finally {
      foreignDb.close()
    }
    const foreign = validateBackupFile(foreignPath)
    expect(foreign.ok).toBe(false)
  })

  it('lists pre-migration and pre-restore auto-backups sorted newest first', () => {
    const { dir, dbPath } = setup()

    const oldMigration = path.join(
      dir,
      'famfin.db.pre-migration-2026-12-01T08-00-00-000Z.bak',
    )
    const newerRestore = path.join(
      dir,
      'famfin.db.pre-restore-2026-12-15T12-00-00-000Z.bak',
    )
    const unrelated = path.join(dir, 'other.db.pre-restore-2026-12-20.bak')
    const nonBak = path.join(dir, 'famfin.db.pre-restore-2026-12-21.tmp')

    fs.writeFileSync(oldMigration, 'a')
    fs.writeFileSync(newerRestore, 'bb')
    fs.writeFileSync(unrelated, 'ccc')
    fs.writeFileSync(nonBak, 'dddd')

    const olderTime = new Date('2026-12-01T08:00:00Z')
    const newerTime = new Date('2026-12-15T12:00:00Z')
    fs.utimesSync(oldMigration, olderTime, olderTime)
    fs.utimesSync(newerRestore, newerTime, newerTime)

    const list = listAutoBackups(dbPath)
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      fileName: path.basename(newerRestore),
      path: newerRestore,
      kind: 'pre-restore',
      sizeBytes: 2,
    })
    expect(list[1]).toMatchObject({
      fileName: path.basename(oldMigration),
      path: oldMigration,
      kind: 'pre-migration',
      sizeBytes: 1,
    })
  })
})
