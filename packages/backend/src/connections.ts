import { randomUUID } from 'node:crypto'
import { RAW_INGESTION_PROVIDERS } from '@famfin/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import {
  connectionAccounts,
  normalizedAccounts,
  normalizedBrokerageAccounts,
  normalizedBrokerageActivities,
  normalizedCashBalances,
  normalizedPositions,
  normalizedTransactions,
  providerConnections,
  rawIngestionBatches,
} from './schema.ts'
import { defineAction, defineMutation, defineQuery } from './server.ts'
import type { BackendRunner } from './server.ts'

const VALID_BANK_PROVIDER_SET = new Set<string>(RAW_INGESTION_PROVIDERS)

export type ConnectionSyncStatus = 'ok' | 'error' | 'running'

export interface ProviderConnectionRecord {
  id: string
  householdId: string
  provider: string
  label: string
  secretKey: string
  sessionProfileKey: string | null
  manualLogin: boolean
  configJson: string | null
  enabled: boolean
  lastSyncAt: number | null
  lastSyncStatus: ConnectionSyncStatus | null
  lastError: string | null
  createdAt: number
  updatedAt: number
  accountCount: number
}

export interface ProviderConnectionDto {
  id: string
  provider: string
  label: string
  hasCredentials: boolean
  sessionProfileKey: string | null
  manualLogin: boolean
  configJson: string | null
  enabled: boolean
  lastSyncAt: number | null
  lastSyncStatus: ConnectionSyncStatus | null
  lastError: string | null
  createdAt: number
  updatedAt: number
  accountCount: number
}

export interface ListConnectionsInput {
  provider?: string
  enabledOnly?: boolean
}

export interface CreateConnectionInput {
  id?: string
  provider: string
  label?: string
  secretKey?: string
  sessionProfileKey?: string | null
  manualLogin?: boolean
  configJson?: string | null
  enabled?: boolean
}

export interface UpdateConnectionInput {
  connectionId: string
  label?: string
  manualLogin?: boolean
  enabled?: boolean
  configJson?: string | null
}

export interface UpdateConnectionSyncStateInput {
  connectionId: string
  status: ConnectionSyncStatus
  lastError?: string | null
  lastSyncAt?: number | null
}

export interface DeleteConnectionInput {
  connectionId: string
  deleteData?: boolean
}

export interface DeleteConnectionResult {
  deleted: true
  connectionId: string
  provider: string
  sessionProfileKey: string | null
  deletedAccounts: number
  deletedTransactions: number
  deletedBatches: number
}

export function isValidConnectionProvider(provider: string) {
  return provider === 'ibkr' || VALID_BANK_PROVIDER_SET.has(provider)
}

function toConnectionRecord(
  row: typeof providerConnections.$inferSelect,
  accountCount: number,
): ProviderConnectionRecord {
  return {
    id: row.id,
    householdId: row.householdId,
    provider: row.provider,
    label: row.label,
    secretKey: row.secretKey,
    sessionProfileKey: row.sessionProfileKey ?? null,
    manualLogin: row.manualLogin,
    configJson: row.configJson ?? null,
    enabled: row.enabled,
    lastSyncAt: row.lastSyncAt ?? null,
    lastSyncStatus: (row.lastSyncStatus as ConnectionSyncStatus | null) ?? null,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    accountCount,
  }
}

export function toConnectionDto(
  record: ProviderConnectionRecord,
  secretAccountSet: ReadonlySet<string>,
): ProviderConnectionDto {
  return {
    id: record.id,
    provider: record.provider,
    label: record.label,
    hasCredentials: secretAccountSet.has(record.secretKey),
    sessionProfileKey: record.sessionProfileKey,
    manualLogin: record.manualLogin,
    configJson: record.configJson,
    enabled: record.enabled,
    lastSyncAt: record.lastSyncAt,
    lastSyncStatus: record.lastSyncStatus,
    lastError: record.lastError,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    accountCount: record.accountCount,
  }
}

export const listSecretAccounts = defineAction(async (ctx) => {
  if (!ctx.secrets.listAccounts) return [] as Array<string>
  return await ctx.secrets.listAccounts()
})

export const deleteSecretKey = defineAction(
  async (ctx, input: { key: string }) => {
    await ctx.secrets.delete(input.key)
  },
)

export const listConnections = defineQuery(
  (ctx, input?: ListConnectionsInput) => {
    const conditions = [eq(providerConnections.householdId, ctx.householdId)]
    if (input?.provider) {
      conditions.push(eq(providerConnections.provider, input.provider))
    }
    if (input?.enabledOnly) {
      conditions.push(eq(providerConnections.enabled, true))
    }

    const rows = ctx.db
      .select()
      .from(providerConnections)
      .where(and(...conditions))
      .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
      .all()

    if (rows.length === 0) return [] as Array<ProviderConnectionRecord>

    const connIds = rows.map((r) => r.id)
    const links = ctx.db
      .select({
        connectionId: connectionAccounts.connectionId,
      })
      .from(connectionAccounts)
      .where(inArray(connectionAccounts.connectionId, connIds))
      .all()

    const countByConn = new Map<string, number>()
    for (const link of links) {
      countByConn.set(
        link.connectionId,
        (countByConn.get(link.connectionId) ?? 0) + 1,
      )
    }

    return rows.map((row) =>
      toConnectionRecord(row, countByConn.get(row.id) ?? 0),
    )
  },
)

export const getConnection = defineQuery(
  (ctx, input: { connectionId: string }) => {
    const row = ctx.db
      .select()
      .from(providerConnections)
      .where(
        and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.id, input.connectionId),
        ),
      )
      .get()
    if (!row) return null

    const links = ctx.db
      .select({ connectionId: connectionAccounts.connectionId })
      .from(connectionAccounts)
      .where(eq(connectionAccounts.connectionId, row.id))
      .all()

    return toConnectionRecord(row, links.length)
  },
)

export const createConnection = defineMutation(
  (ctx, input: CreateConnectionInput) => {
    const provider = input.provider.trim()
    if (!isValidConnectionProvider(provider)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Unsupported connection provider: ${provider}`,
      })
    }

    const now = Date.now()
    const id = input.id?.trim() || randomUUID()
    const secretKey = input.secretKey?.trim() || `conn:${id}`
    const sessionProfileKey =
      input.sessionProfileKey !== undefined
        ? input.sessionProfileKey
        : provider === 'hapoalim'
          ? `hapoalim-${id}`
          : null

    ctx.db
      .insert(providerConnections)
      .values({
        id,
        householdId: ctx.householdId,
        provider,
        label: (input.label ?? '').trim(),
        secretKey,
        sessionProfileKey,
        manualLogin: Boolean(input.manualLogin),
        configJson: input.configJson ?? null,
        enabled: input.enabled ?? true,
        lastSyncAt: null,
        lastSyncStatus: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      })
      .run()

    const inserted = ctx.db
      .select()
      .from(providerConnections)
      .where(eq(providerConnections.id, id))
      .get()!

    return toConnectionRecord(inserted, 0)
  },
  { domains: ['sync'] },
)

export const updateConnection = defineMutation(
  (ctx, input: UpdateConnectionInput) => {
    const existing = ctx.db
      .select()
      .from(providerConnections)
      .where(
        and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.id, input.connectionId),
        ),
      )
      .get()

    if (!existing) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'החיבור המבוקש לא נמצא.',
      })
    }

    const now = Date.now()
    ctx.db
      .update(providerConnections)
      .set({
        ...(input.label !== undefined ? { label: input.label.trim() } : {}),
        ...(input.manualLogin !== undefined
          ? { manualLogin: input.manualLogin }
          : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.configJson !== undefined
          ? { configJson: input.configJson }
          : {}),
        updatedAt: now,
      })
      .where(eq(providerConnections.id, existing.id))
      .run()

    const updated = ctx.db
      .select()
      .from(providerConnections)
      .where(eq(providerConnections.id, existing.id))
      .get()!

    const links = ctx.db
      .select({ connectionId: connectionAccounts.connectionId })
      .from(connectionAccounts)
      .where(eq(connectionAccounts.connectionId, existing.id))
      .all()

    return toConnectionRecord(updated, links.length)
  },
  { domains: ['sync'] },
)

export const updateConnectionSyncState = defineMutation(
  (ctx, input: UpdateConnectionSyncStateInput) => {
    ctx.db
      .update(providerConnections)
      .set({
        lastSyncStatus: input.status,
        lastError: input.lastError ?? null,
        ...(input.lastSyncAt !== undefined
          ? { lastSyncAt: input.lastSyncAt }
          : {}),
        updatedAt: Date.now(),
      })
      .where(
        and(
          eq(providerConnections.id, input.connectionId),
          eq(providerConnections.householdId, ctx.householdId),
        ),
      )
      .run()
    return null
  },
  { domains: ['sync'] },
)

/**
 * Atomic SQLite side of connection deletion. Callers MUST delete the Keychain
 * secret FIRST (via `deleteConnection` or `deleteSecretKey`) so a crash never
 * leaves orphaned credentials without a connection row.
 */
export const deleteConnectionRow = defineMutation<
  DeleteConnectionInput,
  DeleteConnectionResult
>(
  (ctx, input) => {
    const conn = ctx.db
      .select()
      .from(providerConnections)
      .where(
        and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.id, input.connectionId),
        ),
      )
      .get()

    if (!conn) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'החיבור המבוקש לא נמצא.',
      })
    }

    let deletedAccounts = 0
    let deletedTransactions = 0
    let deletedBatches = 0

    if (input.deleteData) {
      if (conn.provider === 'ibkr') {
        const otherIbkr = ctx.db
          .select({ id: providerConnections.id })
          .from(providerConnections)
          .where(
            and(
              eq(providerConnections.householdId, ctx.householdId),
              eq(providerConnections.provider, 'ibkr'),
              ne(providerConnections.id, conn.id),
            ),
          )
          .get()

        if (!otherIbkr) {
          ctx.db
            .delete(normalizedPositions)
            .where(
              and(
                eq(normalizedPositions.householdId, ctx.householdId),
                eq(normalizedPositions.provider, 'ibkr'),
              ),
            )
            .run()
          ctx.db
            .delete(normalizedCashBalances)
            .where(
              and(
                eq(normalizedCashBalances.householdId, ctx.householdId),
                eq(normalizedCashBalances.provider, 'ibkr'),
              ),
            )
            .run()
          ctx.db
            .delete(normalizedBrokerageActivities)
            .where(
              and(
                eq(normalizedBrokerageActivities.householdId, ctx.householdId),
                eq(normalizedBrokerageActivities.provider, 'ibkr'),
              ),
            )
            .run()
          deletedAccounts += ctx.db
            .delete(normalizedBrokerageAccounts)
            .where(
              and(
                eq(normalizedBrokerageAccounts.householdId, ctx.householdId),
                eq(normalizedBrokerageAccounts.provider, 'ibkr'),
              ),
            )
            .run().changes
        }

        deletedBatches += ctx.db
          .delete(rawIngestionBatches)
          .where(
            and(
              eq(rawIngestionBatches.householdId, ctx.householdId),
              eq(rawIngestionBatches.connectionId, conn.id),
            ),
          )
          .run().changes
      } else {
        const linkedRows = ctx.db
          .select({ accountId: connectionAccounts.accountId })
          .from(connectionAccounts)
          .where(eq(connectionAccounts.connectionId, conn.id))
          .all()

        const exclusiveAccountIds: Array<string> = []
        for (const { accountId } of linkedRows) {
          const shared = ctx.db
            .select({ connectionId: connectionAccounts.connectionId })
            .from(connectionAccounts)
            .where(
              and(
                eq(connectionAccounts.accountId, accountId),
                ne(connectionAccounts.connectionId, conn.id),
              ),
            )
            .get()
          if (!shared) {
            exclusiveAccountIds.push(accountId)
          }
        }

        if (exclusiveAccountIds.length > 0) {
          const exclusiveAccounts = ctx.db
            .select({
              id: normalizedAccounts.id,
              provider: normalizedAccounts.provider,
              accountNumber: normalizedAccounts.accountNumber,
            })
            .from(normalizedAccounts)
            .where(
              and(
                eq(normalizedAccounts.householdId, ctx.householdId),
                inArray(normalizedAccounts.id, exclusiveAccountIds),
              ),
            )
            .all()

          for (const acct of exclusiveAccounts) {
            deletedTransactions += ctx.db
              .delete(normalizedTransactions)
              .where(
                and(
                  eq(normalizedTransactions.householdId, ctx.householdId),
                  eq(normalizedTransactions.provider, acct.provider),
                  eq(normalizedTransactions.accountNumber, acct.accountNumber),
                ),
              )
              .run().changes
          }

          deletedAccounts += ctx.db
            .delete(normalizedAccounts)
            .where(
              and(
                eq(normalizedAccounts.householdId, ctx.householdId),
                inArray(normalizedAccounts.id, exclusiveAccountIds),
              ),
            )
            .run().changes
        }

        deletedBatches += ctx.db
          .delete(rawIngestionBatches)
          .where(
            and(
              eq(rawIngestionBatches.householdId, ctx.householdId),
              eq(rawIngestionBatches.connectionId, conn.id),
            ),
          )
          .run().changes
      }
    }

    ctx.db
      .delete(providerConnections)
      .where(
        and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.id, conn.id),
        ),
      )
      .run()

    return {
      deleted: true,
      connectionId: conn.id,
      provider: conn.provider,
      sessionProfileKey: conn.sessionProfileKey ?? null,
      deletedAccounts,
      deletedTransactions,
      deletedBatches,
    }
  },
  { domains: ['sync', 'ledger'] },
)

/**
 * Crash-safe connection deletion:
 * 1. Delete Keychain secret FIRST (so a crash never leaves orphaned secrets).
 * 2. Best-effort browser session cleanup if a callback is provided.
 * 3. Atomic SQLite transaction removing the connection (and exclusive data if requested).
 */
export async function deleteConnection(
  runner: Pick<BackendRunner, 'runQuery' | 'runMutation' | 'runAction'>,
  input: DeleteConnectionInput,
  options?: {
    onResetSession?: (profileKey: string) => Promise<void>
  },
): Promise<DeleteConnectionResult> {
  const conn = runner.runQuery(getConnection, {
    connectionId: input.connectionId,
  })
  if (!conn) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'החיבור המבוקש לא נמצא.',
    })
  }

  await runner.runAction(deleteSecretKey, { key: conn.secretKey })

  if (conn.sessionProfileKey && options?.onResetSession) {
    try {
      await options.onResetSession(conn.sessionProfileKey)
    } catch {
      // Best-effort browser profile cleanup.
    }
  }

  return runner.runMutation(deleteConnectionRow, input)
}

export const ensureLegacyKeychainConnections = defineMutation(
  (ctx, input: { secretAccounts: ReadonlyArray<string> }) => {
    const now = Date.now()
    const createdIds: Array<string> = []

    const existingRows = ctx.db
      .select({
        id: providerConnections.id,
        secretKey: providerConnections.secretKey,
      })
      .from(providerConnections)
      .where(eq(providerConnections.householdId, ctx.householdId))
      .all()

    const existingSecretKeys = new Set(existingRows.map((r) => r.secretKey))
    const existingIds = new Set(existingRows.map((r) => r.id))

    for (const account of input.secretAccounts) {
      if (!account.startsWith('provider:')) continue
      const slug = account.slice('provider:'.length)
      if (!VALID_BANK_PROVIDER_SET.has(slug)) continue
      if (existingSecretKeys.has(account)) continue

      const legacyId = `legacy:${ctx.householdId}:${slug}`
      if (existingIds.has(legacyId)) continue

      ctx.db
        .insert(providerConnections)
        .values({
          id: legacyId,
          householdId: ctx.householdId,
          provider: slug,
          label: '',
          secretKey: account,
          sessionProfileKey: slug === 'hapoalim' ? 'hapoalim' : null,
          manualLogin: false,
          configJson: null,
          enabled: true,
          lastSyncAt: null,
          lastSyncStatus: null,
          lastError: null,
          createdAt: now,
          updatedAt: now,
        })
        .run()

      existingSecretKeys.add(account)
      existingIds.add(legacyId)
      createdIds.push(legacyId)
    }

    return {
      createdCount: createdIds.length,
      createdIds,
    }
  },
  { domains: ['sync'] },
)

/**
 * Idempotent startup scan of Keychain `provider:<slug>` entries that have 0
 * batches yet (so migration 0011 didn't create rows for them). Creates their
 * `provider_connections` rows without ever reading or touching passwords.
 */
export async function bootstrapLegacyKeychainConnections(
  runner: Pick<BackendRunner, 'runMutation' | 'runAction'>,
) {
  const secretAccounts = await runner.runAction(listSecretAccounts)
  if (secretAccounts.length === 0) {
    return { createdCount: 0, createdIds: [] as Array<string> }
  }
  return runner.runMutation(ensureLegacyKeychainConnections, { secretAccounts })
}
