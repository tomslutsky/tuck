import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MIGRATIONS_FOLDER,
  InMemoryBackendSecretStore,
  bootstrapLegacyKeychainConnections,
  computeSyncPlan,
  createConnection,
  createLocalBackend,
  deleteConnection,
  deleteIngestionBatch,
  getConnection,
  ingestRawBankPayload,
  listAccounts,
  listConnections,
  listTransactions,
  removeDataSource,
} from './index.ts'
import type { RawIngestionPayload } from '@famfin/shared'
import type { BackendSecretStore } from './secretStore.ts'

function makeBankPayload(params: {
  batchId: string
  provider: RawIngestionPayload['source']['provider']
  startDate?: string
  scrapedAt?: string
  accounts: Array<{
    accountNumber: string
    balance?: number
    txns: Array<{
      identifier: string
      date: string
      amount: number
      description: string
    }>
  }>
}): RawIngestionPayload {
  return {
    batchId: params.batchId,
    source: {
      collector: 'test-collector',
      collectorVersion: '1.0.0',
      provider: params.provider,
      mode: 'live',
    },
    coverage: {
      startDate: params.startDate ?? '2026-01-01',
      scrapedAt: params.scrapedAt ?? '2026-12-20T10:00:00.000Z',
      combineInstallments: false,
    },
    accounts: params.accounts.map((acct) => ({
      accountNumber: acct.accountNumber,
      balance: acct.balance,
      currency: 'ILS',
      txns: acct.txns.map((t) => ({
        type: 'normal',
        identifier: t.identifier,
        date: t.date,
        processedDate: t.date,
        originalAmount: t.amount,
        originalCurrency: 'ILS',
        chargedAmount: t.amount,
        chargedCurrency: 'ILS',
        description: t.description,
        status: 'completed',
      })),
    })),
  }
}

describe('First-class provider_connections & multi-login support', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('migrates legacy bank batches, normalized accounts, and ibkr_connections in migration 0011', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'famfin-mig0011-'))
    tempDirs.push(tempDir)
    const dbPath = path.join(tempDir, 'legacy.db')

    // Copy migrations 0000..0010 into a temporary folder to build a pre-0011 DB.
    const preMigrationsDir = path.join(tempDir, 'pre-drizzle')
    fs.mkdirSync(path.join(preMigrationsDir, 'meta'), { recursive: true })
    const journalRaw = JSON.parse(
      fs.readFileSync(
        path.join(DEFAULT_MIGRATIONS_FOLDER, 'meta', '_journal.json'),
        'utf8',
      ),
    ) as { entries: Array<{ idx: number; tag: string; [k: string]: unknown }> }
    const preEntries = journalRaw.entries.filter((e) => e.idx <= 10)
    for (const entry of preEntries) {
      fs.copyFileSync(
        path.join(DEFAULT_MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        path.join(preMigrationsDir, `${entry.tag}.sql`),
      )
    }
    fs.writeFileSync(
      path.join(preMigrationsDir, 'meta', '_journal.json'),
      JSON.stringify({ ...journalRaw, entries: preEntries }),
    )

    // Boot pre-0011 DB with migrations 0000..0010
    const preBackend = createLocalBackend({
      dbPath,
      migrationsFolder: preMigrationsDir,
    })
    const householdId = preBackend.backendDb.sqlite
      .prepare('SELECT id FROM households LIMIT 1')
      .get() as { id: string }
    const hid = householdId.id
    const t1 = 1_760_000_000_000
    const t2 = 1_760_100_000_000

    // Seed pre-0011 raw_ingestion_batches (hapoalim local-collector, visaCal local-cron, leumi file-upload, ibkr brokerage)
    const insertBatch = preBackend.backendDb.sqlite.prepare(`
      INSERT INTO raw_ingestion_batches (
        id, household_id, batch_id, payload_hash, payload_kind, transport,
        received_at, provider, source_json, coverage_start_date, coverage_scraped_at,
        coverage_json, account_count, transaction_count, reconciliation_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', '2026-01-01', '2026-12-01T00:00:00.000Z', '{}', 1, 2, 'done')
    `)
    insertBatch.run('b-hap-1', hid, 'batch-hap-1', 'h1', 'bank', 'local-collector', t1, 'hapoalim')
    insertBatch.run('b-hap-2', hid, 'batch-hap-2', 'h2', 'bank', 'local-collector', t2, 'hapoalim')
    insertBatch.run('b-cal-1', hid, 'batch-cal-1', 'h3', 'bank', 'local-cron', t1, 'visaCal')
    insertBatch.run('b-leu-file', hid, 'batch-leu-1', 'h4', 'bank', 'file-upload', t1, 'leumi')
    insertBatch.run('b-ibkr-1', hid, 'batch-ibkr-1', 'h5', 'brokerage', 'local-cron', t2, 'ibkr')

    // Seed normalized_accounts
    const insertAcct = preBackend.backendDb.sqlite.prepare(`
      INSERT INTO normalized_accounts (
        id, household_id, provider, account_number, last_successful_sync_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `)
    insertAcct.run('acct-hap', hid, 'hapoalim', '12-345-67890', t2, t2)
    insertAcct.run('acct-cal', hid, 'visaCal', '4580', t1, t1)
    insertAcct.run('acct-leu', hid, 'leumi', '10-200-300', t1, t1)

    // Seed ibkr_connections
    preBackend.backendDb.sqlite
      .prepare(`
        INSERT INTO ibkr_connections (
          id, household_id, label, flex_query_id, secret_key, enabled,
          last_sync_at, last_sync_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, 'ok', ?, ?)
      `)
      .run('ibkr-1', hid, 'תיק משותף', '123456', 'ibkr:flex-token', t2, t1, t2)

    preBackend.close()

    // Now open with full migrations (applies 0011)
    const migrated = createLocalBackend({ dbPath })
    try {
      // ibkr_connections must be dropped
      const oldTable = migrated.backendDb.sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ibkr_connections'",
        )
        .get()
      expect(oldTable).toBeUndefined()

      // Verify migrated provider_connections
      const conns = migrated.runQuery(listConnections)
      expect(conns).toHaveLength(3)

      const hap = conns.find((c) => c.provider === 'hapoalim')
      expect(hap).toBeDefined()
      expect(hap?.id).toBe(`legacy:${hid}:hapoalim`)
      expect(hap?.secretKey).toBe('provider:hapoalim')
      expect(hap?.sessionProfileKey).toBe('hapoalim')
      expect(hap?.lastSyncAt).toBe(t2)
      expect(hap?.accountCount).toBe(1)

      const cal = conns.find((c) => c.provider === 'visaCal')
      expect(cal).toBeDefined()
      expect(cal?.id).toBe(`legacy:${hid}:visaCal`)
      expect(cal?.secretKey).toBe('provider:visaCal')
      expect(cal?.sessionProfileKey).toBeNull()
      expect(cal?.accountCount).toBe(1)

      const ibkr = conns.find((c) => c.provider === 'ibkr')
      expect(ibkr).toBeDefined()
      expect(ibkr?.id).toBe('ibkr-1')
      expect(ibkr?.label).toBe('תיק משותף')
      expect(ibkr?.secretKey).toBe('ibkr:flex-token')
      expect(JSON.parse(ibkr?.configJson ?? '{}')).toEqual({
        flexQueryId: '123456',
      })

      // file-upload leumi must NOT have created a connection
      expect(conns.find((c) => c.provider === 'leumi')).toBeUndefined()

      // Verify raw_ingestion_batches.connection_id backfill
      const batchConnRows = migrated.backendDb.sqlite
        .prepare('SELECT id, connection_id FROM raw_ingestion_batches')
        .all() as Array<{ id: string; connection_id: string | null }>
      const connByBatch = new Map(
        batchConnRows.map((r) => [r.id, r.connection_id]),
      )
      expect(connByBatch.get('b-hap-1')).toBe(`legacy:${hid}:hapoalim`)
      expect(connByBatch.get('b-hap-2')).toBe(`legacy:${hid}:hapoalim`)
      expect(connByBatch.get('b-cal-1')).toBe(`legacy:${hid}:visaCal`)
      expect(connByBatch.get('b-leu-file')).toBeNull()
      expect(connByBatch.get('b-ibkr-1')).toBe('ibkr-1')

      // Verify connection_accounts join table
      const links = migrated.backendDb.sqlite
        .prepare('SELECT connection_id, account_id FROM connection_accounts')
        .all() as Array<{ connection_id: string; account_id: string }>
      expect(links).toHaveLength(2)
      expect(links).toContainEqual({
        connection_id: `legacy:${hid}:hapoalim`,
        account_id: 'acct-hap',
      })
      expect(links).toContainEqual({
        connection_id: `legacy:${hid}:visaCal`,
        account_id: 'acct-cal',
      })
    } finally {
      migrated.close()
    }
  })

  it('preserves joint accounts across multi-login ingestion and exclusive-only deletion', async () => {
    const secretStore = new InMemoryBackendSecretStore()
    const backend = createLocalBackend({ dbPath: ':memory:', secretStore })

    try {
      const connA = backend.runMutation(createConnection, {
        provider: 'hapoalim',
        label: 'בן זוג א',
      })
      const connB = backend.runMutation(createConnection, {
        provider: 'hapoalim',
        label: 'בת זוג ב',
      })

      expect(connA.secretKey).not.toBe(connB.secretKey)
      expect(connA.sessionProfileKey).toBe(`hapoalim-${connA.id}`)
      expect(connB.sessionProfileKey).toBe(`hapoalim-${connB.id}`)

      await secretStore.set(connA.secretKey, JSON.stringify({ userCode: 'u1', password: 'p1' }))
      await secretStore.set(connB.secretKey, JSON.stringify({ userCode: 'u2', password: 'p2' }))

      // Both logins see the SAME joint account '12-345-67890' plus each has an exclusive account.
      backend.runMutation(ingestRawBankPayload, {
        connectionId: connA.id,
        rawPayload: makeBankPayload({
          batchId: 'batch-joint-a',
          provider: 'hapoalim',
          accounts: [
            {
              accountNumber: '12-345-67890',
              balance: 10_000,
              txns: [
                {
                  identifier: 'joint-tx-1',
                  date: '2026-12-01',
                  amount: -250,
                  description: 'סופר משותף',
                },
              ],
            },
            {
              accountNumber: '12-345-11111',
              balance: 2_000,
              txns: [
                {
                  identifier: 'excl-a-1',
                  date: '2026-12-02',
                  amount: -80,
                  description: 'קפה א',
                },
              ],
            },
          ],
        }),
      })

      backend.runMutation(ingestRawBankPayload, {
        connectionId: connB.id,
        rawPayload: makeBankPayload({
          batchId: 'batch-joint-b',
          provider: 'hapoalim',
          accounts: [
            {
              accountNumber: '12-345-67890',
              balance: 10_000,
              txns: [
                {
                  identifier: 'joint-tx-1',
                  date: '2026-12-01',
                  amount: -250,
                  description: 'סופר משותף',
                },
              ],
            },
            {
              accountNumber: '12-345-22222',
              balance: 3_000,
              txns: [
                {
                  identifier: 'excl-b-1',
                  date: '2026-12-03',
                  amount: -120,
                  description: 'קפה ב',
                },
              ],
            },
          ],
        }),
      })

      // Joint account must remain ONE single normalized_accounts row (never double-counted!)
      const allAccounts = backend.runQuery(listAccounts)
      expect(allAccounts).toHaveLength(3)
      expect(allAccounts.map((a) => a.accountNumber).sort()).toEqual([
        '12-345-11111',
        '12-345-22222',
        '12-345-67890',
      ])

      // Delete connA WITH deleteData=true -> must remove ONLY exclusive account 11111
      const delRes = await deleteConnection(backend, {
        connectionId: connA.id,
        deleteData: true,
      })
      expect(delRes.deletedAccounts).toBe(1)
      expect(delRes.deletedTransactions).toBe(1)
      expect(delRes.deletedBatches).toBe(1)

      // Joint account 67890 and connB's exclusive account 22222 MUST survive!
      const remainingAccounts = backend.runQuery(listAccounts)
      expect(remainingAccounts.map((a) => a.accountNumber).sort()).toEqual([
        '12-345-22222',
        '12-345-67890',
      ])

      const remainingTxns = backend.runQuery(listTransactions, {})
      expect(remainingTxns.map((t) => t.description).sort()).toEqual([
        'סופר משותף',
        'קפה ב',
      ])

      // Keychain secret for connA was deleted, connB untouched
      expect(await secretStore.get(connA.secretKey)).toBeNull()
      expect(await secretStore.get(connB.secretKey)).not.toBeNull()
    } finally {
      backend.close()
    }
  })

  it('gives a newly added second login a full 12-month backfill without inheriting sibling batches', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const conn1 = backend.runMutation(createConnection, {
        provider: 'visaCal',
        label: 'כרטיס 1',
      })
      const conn2 = backend.runMutation(createConnection, {
        provider: 'visaCal',
        label: 'כרטיס 2',
      })

      const now = Date.parse('2026-12-30T10:00:00.000Z')

      // Sync conn1 once
      backend.runMutation(ingestRawBankPayload, {
        connectionId: conn1.id,
        receivedAt: now - 2 * 86_400_000,
        rawPayload: makeBankPayload({
          batchId: 'batch-cal-conn1',
          provider: 'visaCal',
          startDate: '2026-11-01',
          scrapedAt: '2026-12-28T10:00:00.000Z',
          accounts: [
            {
              accountNumber: '1111',
              txns: [
                {
                  identifier: 'c1-tx1',
                  date: '2026-12-15',
                  amount: -100,
                  description: 'קנייה 1',
                },
              ],
            },
          ],
        }),
      })

      // Also insert a NULL-connection batch for visaCal (e.g. file upload)
      backend.runMutation(ingestRawBankPayload, {
        transport: 'file-upload',
        receivedAt: now - 86_400_000,
        rawPayload: makeBankPayload({
          batchId: 'batch-cal-null',
          provider: 'visaCal',
          startDate: '2026-12-01',
          scrapedAt: '2026-12-29T10:00:00.000Z',
          accounts: [
            {
              accountNumber: '9999',
              txns: [],
            },
          ],
        }),
      })

      const plan = backend.runQuery(computeSyncPlan, {
        providers: ['visaCal'],
        now,
      })

      const plan1 = plan.connections.find((c) => c.connectionId === conn1.id)
      const plan2 = plan.connections.find((c) => c.connectionId === conn2.id)

      expect(plan1?.batchCount).toBe(1)
      expect(plan1?.recommendedSync.kind).toBe('incremental')

      // conn2 has 0 batches -> MUST get full 12-month backfill!
      expect(plan2?.batchCount).toBe(0)
      expect(plan2?.lastSuccessfulSyncAt).toBeNull()
      expect(plan2?.recommendedSync.kind).toBe('backfill')
      expect(plan2?.recommendedSync.startDate).toBe('2025-12-30')
    } finally {
      backend.close()
    }
  })

  it('enforces crash-safe Keychain-first delete order and aborts SQLite delete if Keychain delete fails', async () => {
    const events: Array<string> = []
    let failSecretDelete = true
    const store = new Map<string, string>()

    const customSecretStore: BackendSecretStore = {
      async get(account) {
        return store.get(account) ?? null
      },
      async set(account, value) {
        store.set(account, value)
      },
      async delete(account) {
        events.push(`secret.delete:${account}`)
        if (failSecretDelete) {
          throw new Error('Keychain locked')
        }
        store.delete(account)
      },
      async listAccounts() {
        return [...store.keys()]
      },
    }

    const backend = createLocalBackend({
      dbPath: ':memory:',
      secretStore: customSecretStore,
    })

    try {
      const conn = backend.runMutation(createConnection, {
        provider: 'hapoalim',
        label: 'ראשי',
      })
      await customSecretStore.set(conn.secretKey, '{"userCode":"a"}')

      // 1. If Keychain delete throws, SQLite row MUST remain intact
      await expect(
        deleteConnection(backend, { connectionId: conn.id }),
      ).rejects.toThrow('Keychain locked')
      expect(backend.runQuery(getConnection, { connectionId: conn.id })).not.toBeNull()

      // 2. When Keychain delete succeeds, order is: secret.delete -> session reset -> SQLite delete
      failSecretDelete = false
      events.length = 0
      await deleteConnection(
        backend,
        { connectionId: conn.id },
        {
          onResetSession: async (profileKey) => {
            events.push(`session.reset:${profileKey}`)
            // Connection row should still exist during session reset (deleted right after)
            expect(
              backend.runQuery(getConnection, { connectionId: conn.id }),
            ).not.toBeNull()
          },
        },
      )

      expect(events).toEqual([
        `secret.delete:${conn.secretKey}`,
        `session.reset:hapoalim-${conn.id}`,
      ])
      expect(backend.runQuery(getConnection, { connectionId: conn.id })).toBeNull()
    } finally {
      backend.close()
    }
  })

  it('idempotently bootstraps legacy Keychain provider:<slug> entries with 0 batches and derives hasCredentials live', async () => {
    const secretStore = new InMemoryBackendSecretStore()
    await secretStore.set('provider:max', '{"username":"u","password":"p"}')
    await secretStore.set('provider:hapoalim', '{"userCode":"u","password":"p"}')
    await secretStore.set('ibkr:flex-token', 'tok')

    const backend = createLocalBackend({ dbPath: ':memory:', secretStore })
    try {
      const first = await bootstrapLegacyKeychainConnections(backend)
      expect(first.createdCount).toBe(2)

      const second = await bootstrapLegacyKeychainConnections(backend)
      expect(second.createdCount).toBe(0)

      const caller = backend.createCaller()
      const list = await caller.connections.list()
      expect(list).toHaveLength(2)

      const hap = list.find((c) => c.provider === 'hapoalim')
      const max = list.find((c) => c.provider === 'max')
      expect(hap?.hasCredentials).toBe(true)
      expect(hap?.sessionProfileKey).toBe('hapoalim')
      expect(max?.hasCredentials).toBe(true)
      expect(max?.sessionProfileKey).toBeNull()

      // Deleting from Keychain immediately flips derived hasCredentials to false
      await secretStore.delete('provider:max')
      const updatedList = await caller.connections.list()
      expect(updatedList.find((c) => c.provider === 'max')?.hasCredentials).toBe(false)
    } finally {
      backend.close()
    }
  })

  it('recomputes connection.lastSyncAt on deleteIngestionBatch and resets it on removeDataSource', () => {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    try {
      const conn = backend.runMutation(createConnection, {
        provider: 'max',
        label: 'אישי',
      })
      const t1 = 1_760_000_000_000
      const t2 = 1_760_200_000_000

      const b1 = backend.runMutation(ingestRawBankPayload, {
        connectionId: conn.id,
        receivedAt: t1,
        rawPayload: makeBankPayload({
          batchId: 'batch-max-1',
          provider: 'max',
          accounts: [
            {
              accountNumber: '3333',
              txns: [
                {
                  identifier: 'm1',
                  date: '2026-12-01',
                  amount: -50,
                  description: 'חנות 1',
                },
              ],
            },
          ],
        }),
      })

      const b2 = backend.runMutation(ingestRawBankPayload, {
        connectionId: conn.id,
        receivedAt: t2,
        rawPayload: makeBankPayload({
          batchId: 'batch-max-2',
          provider: 'max',
          accounts: [
            {
              accountNumber: '3333',
              txns: [
                {
                  identifier: 'm2',
                  date: '2026-12-05',
                  amount: -75,
                  description: 'חנות 2',
                },
              ],
            },
          ],
        }),
      })

      expect(
        backend.runQuery(getConnection, { connectionId: conn.id })?.lastSyncAt,
      ).toBe(t2)

      // Deleting latest batch b2 recomputes lastSyncAt back to t1
      backend.runMutation(deleteIngestionBatch, { batchRowId: b2.batchRowId })
      expect(
        backend.runQuery(getConnection, { connectionId: conn.id })?.lastSyncAt,
      ).toBe(t1)

      // Wiping source for connectionId resets lastSyncAt to null
      backend.runMutation(removeDataSource, {
        provider: 'max',
        kind: 'bank',
        connectionId: conn.id,
      })
      const afterWipe = backend.runQuery(getConnection, {
        connectionId: conn.id,
      })
      expect(afterWipe?.lastSyncAt).toBeNull()
      expect(afterWipe?.lastSyncStatus).toBeNull()
      expect(b1.batchRowId).toBeTruthy()
    } finally {
      backend.close()
    }
  })
})
