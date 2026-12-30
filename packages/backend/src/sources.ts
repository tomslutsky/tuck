import { TRPCError } from '@trpc/server'
import { and, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import {
  connectionAccounts,
  equityGrants,
  equityVestingTranches,
  normalizedAccounts,
  normalizedBrokerageAccounts,
  normalizedBrokerageActivities,
  normalizedCashBalances,
  normalizedPositions,
  normalizedTransactions,
  pensionAccounts,
  providerConnections,
  rawIngestionBatches,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'

export type DataSourceKind = 'bank' | 'brokerage' | 'equity' | 'pension'

export interface DataSourceSummaryDto {
  provider: string
  kind: DataSourceKind
  accountCount: number
  recordCount: number
  batchCount: number
  latestBatchAt: number | null
}

export interface RemoveDataSourceInput {
  provider: string
  kind: DataSourceKind
  connectionId?: string
}

export interface RemoveDataSourceResult {
  deletedAccounts: number
  deletedRecords: number
  deletedBatches: number
}

export interface DeleteIngestionBatchInput {
  batchRowId: string
}

export interface DeleteIngestionBatchResult {
  deletedRecords: number
  provider: string
  payloadKind: string
}

const VALID_KINDS = new Set<string>(['bank', 'brokerage', 'equity', 'pension'])

function isDataSourceKind(value: string): value is DataSourceKind {
  return VALID_KINDS.has(value)
}

export const listDataSources = defineQuery((ctx) => {
  const summaries = new Map<string, DataSourceSummaryDto>()

  const getOrCreate = (provider: string, kind: DataSourceKind) => {
    const key = `${kind}:${provider}`
    let entry = summaries.get(key)
    if (!entry) {
      entry = {
        provider,
        kind,
        accountCount: 0,
        recordCount: 0,
        batchCount: 0,
        latestBatchAt: null,
      }
      summaries.set(key, entry)
    }
    return entry
  }

  // 1. Batches (and build batchId -> provider map for pensionAccounts attribution)
  const batchProviderById = new Map<string, string>()
  const batches = ctx.db
    .select({
      id: rawIngestionBatches.id,
      provider: rawIngestionBatches.provider,
      payloadKind: rawIngestionBatches.payloadKind,
      receivedAt: rawIngestionBatches.receivedAt,
    })
    .from(rawIngestionBatches)
    .where(eq(rawIngestionBatches.householdId, ctx.householdId))
    .all()

  for (const batch of batches) {
    batchProviderById.set(batch.id, batch.provider)
    if (!isDataSourceKind(batch.payloadKind)) continue
    const entry = getOrCreate(batch.provider, batch.payloadKind)
    entry.batchCount += 1
    if (
      entry.latestBatchAt === null ||
      batch.receivedAt > entry.latestBatchAt
    ) {
      entry.latestBatchAt = batch.receivedAt
    }
  }

  // 2. Bank accounts & transactions
  const bankAccts = ctx.db
    .select({ provider: normalizedAccounts.provider })
    .from(normalizedAccounts)
    .where(eq(normalizedAccounts.householdId, ctx.householdId))
    .all()
  for (const row of bankAccts) {
    getOrCreate(row.provider, 'bank').accountCount += 1
  }

  const bankTxns = ctx.db
    .select({ provider: normalizedTransactions.provider })
    .from(normalizedTransactions)
    .where(eq(normalizedTransactions.householdId, ctx.householdId))
    .all()
  for (const row of bankTxns) {
    getOrCreate(row.provider, 'bank').recordCount += 1
  }

  // 3. Brokerage accounts, positions, cash balances, activities
  const brokAccts = ctx.db
    .select({ provider: normalizedBrokerageAccounts.provider })
    .from(normalizedBrokerageAccounts)
    .where(eq(normalizedBrokerageAccounts.householdId, ctx.householdId))
    .all()
  for (const row of brokAccts) {
    getOrCreate(row.provider, 'brokerage').accountCount += 1
  }

  const positions = ctx.db
    .select({ provider: normalizedPositions.provider })
    .from(normalizedPositions)
    .where(eq(normalizedPositions.householdId, ctx.householdId))
    .all()
  for (const row of positions) {
    getOrCreate(row.provider, 'brokerage').recordCount += 1
  }

  const cashBalances = ctx.db
    .select({ provider: normalizedCashBalances.provider })
    .from(normalizedCashBalances)
    .where(eq(normalizedCashBalances.householdId, ctx.householdId))
    .all()
  for (const row of cashBalances) {
    getOrCreate(row.provider, 'brokerage').recordCount += 1
  }

  const brokActivities = ctx.db
    .select({ provider: normalizedBrokerageActivities.provider })
    .from(normalizedBrokerageActivities)
    .where(eq(normalizedBrokerageActivities.householdId, ctx.householdId))
    .all()
  for (const row of brokActivities) {
    getOrCreate(row.provider, 'brokerage').recordCount += 1
  }

  // 4. Equity grants
  const grants = ctx.db
    .select({ provider: equityGrants.provider })
    .from(equityGrants)
    .where(eq(equityGrants.householdId, ctx.householdId))
    .all()
  for (const row of grants) {
    getOrCreate(row.provider, 'equity').recordCount += 1
  }

  // 5. Pension accounts (attributed via lastBatchId -> batch.provider, fallback 'masleka')
  const pensions = ctx.db
    .select({ lastBatchId: pensionAccounts.lastBatchId })
    .from(pensionAccounts)
    .where(eq(pensionAccounts.householdId, ctx.householdId))
    .all()
  for (const row of pensions) {
    const provider =
      (row.lastBatchId ? batchProviderById.get(row.lastBatchId) : undefined) ??
      'masleka'
    getOrCreate(provider, 'pension').accountCount += 1
  }

  const kindOrder: Record<DataSourceKind, number> = {
    bank: 0,
    brokerage: 1,
    equity: 2,
    pension: 3,
  }

  return Array.from(summaries.values()).sort((a, b) => {
    const kindDiff = kindOrder[a.kind] - kindOrder[b.kind]
    if (kindDiff !== 0) return kindDiff
    const timeDiff = (b.latestBatchAt ?? 0) - (a.latestBatchAt ?? 0)
    if (timeDiff !== 0) return timeDiff
    return a.provider.localeCompare(b.provider)
  })
})

export const removeDataSource = defineMutation<
  RemoveDataSourceInput,
  RemoveDataSourceResult
>(
  (ctx, input) => {
    const { provider, kind, connectionId } = input
    let deletedAccounts = 0
    let deletedRecords = 0

    switch (kind) {
      case 'bank': {
        if (connectionId) {
          const linkedRows = ctx.db
            .select({ accountId: connectionAccounts.accountId })
            .from(connectionAccounts)
            .where(eq(connectionAccounts.connectionId, connectionId))
            .all()

          const exclusiveAccountIds: Array<string> = []
          for (const { accountId } of linkedRows) {
            const shared = ctx.db
              .select({ connectionId: connectionAccounts.connectionId })
              .from(connectionAccounts)
              .where(
                and(
                  eq(connectionAccounts.accountId, accountId),
                  ne(connectionAccounts.connectionId, connectionId),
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
              deletedRecords += ctx.db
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

          ctx.db
            .delete(connectionAccounts)
            .where(eq(connectionAccounts.connectionId, connectionId))
            .run()

          ctx.db
            .update(providerConnections)
            .set({
              lastSyncAt: null,
              lastSyncStatus: null,
              lastError: null,
              updatedAt: Date.now(),
            })
            .where(
              and(
                eq(providerConnections.id, connectionId),
                eq(providerConnections.householdId, ctx.householdId),
              ),
            )
            .run()
        } else {
          const txRes = ctx.db
            .delete(normalizedTransactions)
            .where(
              and(
                eq(normalizedTransactions.householdId, ctx.householdId),
                eq(normalizedTransactions.provider, provider),
              ),
            )
            .run()
          const acctRes = ctx.db
            .delete(normalizedAccounts)
            .where(
              and(
                eq(normalizedAccounts.householdId, ctx.householdId),
                eq(normalizedAccounts.provider, provider),
              ),
            )
            .run()
          deletedRecords = txRes.changes
          deletedAccounts = acctRes.changes

          ctx.db
            .update(providerConnections)
            .set({
              lastSyncAt: null,
              lastSyncStatus: null,
              lastError: null,
              updatedAt: Date.now(),
            })
            .where(
              and(
                eq(providerConnections.householdId, ctx.householdId),
                eq(providerConnections.provider, provider),
              ),
            )
            .run()
        }
        break
      }

      case 'brokerage': {
        const posRes = ctx.db
          .delete(normalizedPositions)
          .where(
            and(
              eq(normalizedPositions.householdId, ctx.householdId),
              eq(normalizedPositions.provider, provider),
            ),
          )
          .run()
        const cashRes = ctx.db
          .delete(normalizedCashBalances)
          .where(
            and(
              eq(normalizedCashBalances.householdId, ctx.householdId),
              eq(normalizedCashBalances.provider, provider),
            ),
          )
          .run()
        const actRes = ctx.db
          .delete(normalizedBrokerageActivities)
          .where(
            and(
              eq(normalizedBrokerageActivities.householdId, ctx.householdId),
              eq(normalizedBrokerageActivities.provider, provider),
            ),
          )
          .run()
        const acctRes = ctx.db
          .delete(normalizedBrokerageAccounts)
          .where(
            and(
              eq(normalizedBrokerageAccounts.householdId, ctx.householdId),
              eq(normalizedBrokerageAccounts.provider, provider),
            ),
          )
          .run()
        deletedRecords = posRes.changes + cashRes.changes + actRes.changes
        deletedAccounts = acctRes.changes

        if (provider === 'ibkr') {
          const ibkrCond = connectionId
            ? and(
                eq(providerConnections.id, connectionId),
                eq(providerConnections.householdId, ctx.householdId),
              )
            : and(
                eq(providerConnections.householdId, ctx.householdId),
                eq(providerConnections.provider, 'ibkr'),
              )
          ctx.db
            .update(providerConnections)
            .set({
              lastSyncAt: null,
              lastSyncStatus: null,
              lastError: null,
              updatedAt: Date.now(),
            })
            .where(ibkrCond)
            .run()
        }
        break
      }

      case 'equity': {
        const grantRes = ctx.db
          .delete(equityGrants)
          .where(
            and(
              eq(equityGrants.householdId, ctx.householdId),
              eq(equityGrants.provider, provider),
            ),
          )
          .run()
        deletedRecords = grantRes.changes
        break
      }

      case 'pension': {
        const pensionBatchRows = ctx.db
          .select({ id: rawIngestionBatches.id })
          .from(rawIngestionBatches)
          .where(
            and(
              eq(rawIngestionBatches.householdId, ctx.householdId),
              eq(rawIngestionBatches.provider, provider),
              eq(rawIngestionBatches.payloadKind, 'pension'),
            ),
          )
          .all()
        const batchIds = pensionBatchRows.map((b) => b.id)

        if (batchIds.length > 0) {
          const cond =
            provider === 'masleka'
              ? and(
                  eq(pensionAccounts.householdId, ctx.householdId),
                  or(
                    inArray(pensionAccounts.lastBatchId, batchIds),
                    isNull(pensionAccounts.lastBatchId),
                  ),
                )
              : and(
                  eq(pensionAccounts.householdId, ctx.householdId),
                  inArray(pensionAccounts.lastBatchId, batchIds),
                )
          const res = ctx.db.delete(pensionAccounts).where(cond).run()
          deletedAccounts = res.changes
        } else if (provider === 'masleka') {
          const res = ctx.db
            .delete(pensionAccounts)
            .where(
              and(
                eq(pensionAccounts.householdId, ctx.householdId),
                isNull(pensionAccounts.lastBatchId),
              ),
            )
            .run()
          deletedAccounts = res.changes
        }
        break
      }
    }

    const batchRes = ctx.db
      .delete(rawIngestionBatches)
      .where(
        connectionId
          ? and(
              eq(rawIngestionBatches.householdId, ctx.householdId),
              eq(rawIngestionBatches.connectionId, connectionId),
            )
          : and(
              eq(rawIngestionBatches.householdId, ctx.householdId),
              eq(rawIngestionBatches.provider, provider),
              eq(rawIngestionBatches.payloadKind, kind),
            ),
      )
      .run()

    return {
      deletedAccounts,
      deletedRecords,
      deletedBatches: batchRes.changes,
    }
  },
  { domains: ['sync'] },
)

export const deleteIngestionBatch = defineMutation<
  DeleteIngestionBatchInput,
  DeleteIngestionBatchResult
>(
  (ctx, input) => {
    const batch = ctx.db
      .select({
        id: rawIngestionBatches.id,
        provider: rawIngestionBatches.provider,
        payloadKind: rawIngestionBatches.payloadKind,
        connectionId: rawIngestionBatches.connectionId,
      })
      .from(rawIngestionBatches)
      .where(
        and(
          eq(rawIngestionBatches.householdId, ctx.householdId),
          eq(rawIngestionBatches.id, input.batchRowId),
        ),
      )
      .get()

    if (!batch) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'רשומת הייבוא לא נמצאה.',
      })
    }

    let deletedRecords = 0

    // Delete transactions introduced solely by this batch
    deletedRecords += ctx.db
      .delete(normalizedTransactions)
      .where(
        and(
          eq(normalizedTransactions.householdId, ctx.householdId),
          eq(normalizedTransactions.firstSeenBatchId, batch.id),
        ),
      )
      .run().changes

    // Delete brokerage activities introduced solely by this batch
    deletedRecords += ctx.db
      .delete(normalizedBrokerageActivities)
      .where(
        and(
          eq(normalizedBrokerageActivities.householdId, ctx.householdId),
          eq(normalizedBrokerageActivities.firstSeenBatchId, batch.id),
        ),
      )
      .run().changes

    // Delete brokerage positions & cash balances last updated by this batch
    deletedRecords += ctx.db
      .delete(normalizedPositions)
      .where(
        and(
          eq(normalizedPositions.householdId, ctx.householdId),
          eq(normalizedPositions.lastBatchId, batch.id),
        ),
      )
      .run().changes

    deletedRecords += ctx.db
      .delete(normalizedCashBalances)
      .where(
        and(
          eq(normalizedCashBalances.householdId, ctx.householdId),
          eq(normalizedCashBalances.lastBatchId, batch.id),
        ),
      )
      .run().changes

    // Delete equity grants (tranches cascade) & standalone tranches last updated by this batch
    deletedRecords += ctx.db
      .delete(equityGrants)
      .where(
        and(
          eq(equityGrants.householdId, ctx.householdId),
          eq(equityGrants.lastBatchId, batch.id),
        ),
      )
      .run().changes

    ctx.db
      .delete(equityVestingTranches)
      .where(
        and(
          eq(equityVestingTranches.householdId, ctx.householdId),
          eq(equityVestingTranches.lastBatchId, batch.id),
        ),
      )
      .run()

    // Delete pension accounts last updated by this batch
    deletedRecords += ctx.db
      .delete(pensionAccounts)
      .where(
        and(
          eq(pensionAccounts.householdId, ctx.householdId),
          eq(pensionAccounts.lastBatchId, batch.id),
        ),
      )
      .run().changes

    // Delete bank accounts whose lastBatchId matches AND no transactions remain
    const candidateBankAccts = ctx.db
      .select({
        id: normalizedAccounts.id,
        provider: normalizedAccounts.provider,
        accountNumber: normalizedAccounts.accountNumber,
      })
      .from(normalizedAccounts)
      .where(
        and(
          eq(normalizedAccounts.householdId, ctx.householdId),
          eq(normalizedAccounts.lastBatchId, batch.id),
        ),
      )
      .all()

    for (const acct of candidateBankAccts) {
      const remainingTxn = ctx.db
        .select({ id: normalizedTransactions.id })
        .from(normalizedTransactions)
        .where(
          and(
            eq(normalizedTransactions.householdId, ctx.householdId),
            eq(normalizedTransactions.provider, acct.provider),
            eq(normalizedTransactions.accountNumber, acct.accountNumber),
          ),
        )
        .get()
      if (!remainingTxn) {
        ctx.db
          .delete(normalizedAccounts)
          .where(eq(normalizedAccounts.id, acct.id))
          .run()
      }
    }

    // Delete brokerage accounts whose lastBatchId matches AND no positions/cash/activities remain
    const candidateBrokAccts = ctx.db
      .select({
        id: normalizedBrokerageAccounts.id,
        provider: normalizedBrokerageAccounts.provider,
        accountNumber: normalizedBrokerageAccounts.accountNumber,
      })
      .from(normalizedBrokerageAccounts)
      .where(
        and(
          eq(normalizedBrokerageAccounts.householdId, ctx.householdId),
          eq(normalizedBrokerageAccounts.lastBatchId, batch.id),
        ),
      )
      .all()

    for (const acct of candidateBrokAccts) {
      const hasPos = ctx.db
        .select({ id: normalizedPositions.id })
        .from(normalizedPositions)
        .where(
          and(
            eq(normalizedPositions.householdId, ctx.householdId),
            eq(normalizedPositions.provider, acct.provider),
            eq(normalizedPositions.accountNumber, acct.accountNumber),
          ),
        )
        .get()
      const hasCash = ctx.db
        .select({ id: normalizedCashBalances.id })
        .from(normalizedCashBalances)
        .where(
          and(
            eq(normalizedCashBalances.householdId, ctx.householdId),
            eq(normalizedCashBalances.provider, acct.provider),
            eq(normalizedCashBalances.accountNumber, acct.accountNumber),
          ),
        )
        .get()
      const hasAct = ctx.db
        .select({ id: normalizedBrokerageActivities.id })
        .from(normalizedBrokerageActivities)
        .where(
          and(
            eq(normalizedBrokerageActivities.householdId, ctx.householdId),
            eq(normalizedBrokerageActivities.provider, acct.provider),
            eq(normalizedBrokerageActivities.accountNumber, acct.accountNumber),
          ),
        )
        .get()

      if (!hasPos && !hasCash && !hasAct) {
        ctx.db
          .delete(normalizedBrokerageAccounts)
          .where(eq(normalizedBrokerageAccounts.id, acct.id))
          .run()
      }
    }

    // Delete the batch row itself
    ctx.db
      .delete(rawIngestionBatches)
      .where(
        and(
          eq(rawIngestionBatches.householdId, ctx.householdId),
          eq(rawIngestionBatches.id, batch.id),
        ),
      )
      .run()

    // Recompute connection.lastSyncAt from remaining batches if attributed.
    if (batch.connectionId) {
      const latestRemaining = ctx.db
        .select({ receivedAt: rawIngestionBatches.receivedAt })
        .from(rawIngestionBatches)
        .where(
          and(
            eq(rawIngestionBatches.householdId, ctx.householdId),
            eq(rawIngestionBatches.connectionId, batch.connectionId),
          ),
        )
        .orderBy(desc(rawIngestionBatches.receivedAt))
        .limit(1)
        .get()

      ctx.db
        .update(providerConnections)
        .set({
          lastSyncAt: latestRemaining?.receivedAt ?? null,
          ...(latestRemaining ? {} : { lastSyncStatus: null }),
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(providerConnections.id, batch.connectionId),
            eq(providerConnections.householdId, ctx.householdId),
          ),
        )
        .run()
    }

    return {
      deletedRecords,
      provider: batch.provider,
      payloadKind: batch.payloadKind,
    }
  },
  { domains: ['sync'] },
)
