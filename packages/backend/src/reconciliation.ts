import { randomUUID } from 'node:crypto'
import {
  CARD_PROVIDERS,
  classifyTransactionHeuristic,
  normalizeMerchantKey,
  rawIngestionPayloadSchema,
  resolveDedupStrategy,
} from '@famfin/shared'
import { and, eq, gte, lt } from 'drizzle-orm'
import { canonicalSerialize, sha256HexSync } from './blobStore.ts'
import { toMinorUnits, toOptionalMinorUnits } from './money.ts'
import {
  categoryRules,
  connectionAccounts,
  normalizedAccounts,
  normalizedTransactions,
  providerConnections,
  rawIngestionBatches,
} from './schema.ts'
import { defineMutation } from './server.ts'
import type {
  AutoClassificationResult,
  RawIngestionDedupStrategy,
  RawIngestionPayload,
  RawIngestionProvider,
} from '@famfin/shared'

export const RECONCILER_VERSION = 3

export interface DedupKeyInput {
  identifier?: string | number
  date: string
  originalAmount: number
  originalCurrency: string
  chargedAmount: number
  description: string
  installments?: {
    number: number
    total: number
  }
}

export function normalizeIdentifier(
  identifier: string | number | undefined,
) {
  if (identifier === undefined) return undefined
  const trimmed = String(identifier).trim()
  return trimmed === '' ? undefined : trimmed
}

export function computeDedupKey(
  txn: DedupKeyInput,
  provider?: RawIngestionProvider,
  dedupStrategy?: RawIngestionDedupStrategy,
) {
  const externalId = normalizeIdentifier(txn.identifier)
  const strategy = resolveDedupStrategy(provider ?? '', dedupStrategy)
  // Movement-level dedup prevents recurring bank reference numbers from colliding.
  if (strategy === 'movement' && externalId !== undefined) {
    return (
      'movement:' +
      sha256HexSync(
        JSON.stringify([
          externalId,
          txn.date,
          toMinorUnits(txn.originalAmount),
          txn.originalCurrency,
          toMinorUnits(txn.chargedAmount),
          txn.description.trim(),
          txn.installments?.number,
        ]),
      )
    )
  }
  if (externalId !== undefined) {
    const installmentSuffix = txn.installments
      ? `:${txn.installments.number}/${txn.installments.total}`
      : ''
    return `id:${externalId}${installmentSuffix}`
  }

  const installmentPart = txn.installments
    ? `${txn.installments.number}/${txn.installments.total}`
    : '0'

  return `fp:${txn.date.slice(0, 10)}|${toMinorUnits(txn.originalAmount)}|${txn.originalCurrency}|${toMinorUnits(txn.chargedAmount)}|${txn.description.trim()}|${installmentPart}`
}

export function computeRawPayloadHash(payload: RawIngestionPayload) {
  return sha256HexSync(
    canonicalSerialize({
      source: payload.source,
      coverage: { ...payload.coverage, scrapedAt: undefined },
      accounts: payload.accounts,
      futureDebits: payload.futureDebits,
    }),
  )
}

function minDate(
  a: string | null | undefined,
  b: string | undefined,
) {
  if (!b) return a ?? null
  if (!a) return b
  return a <= b ? a : b
}

function maxDate(
  a: string | null | undefined,
  b: string | undefined,
) {
  if (!b) return a ?? null
  if (!a) return b
  return a >= b ? a : b
}

export interface ReconciliationStats {
  inserted: number
  updated: number
  unchanged: number
  accountsUpdated: number
}

export interface IngestRawBankResult {
  status: 'ingested' | 'duplicate' | 'conflict'
  batchId: string
  batchRowId: string
  receivedAt: number
  accountCount: number
  transactionCount: number
  reconciliationStats?: ReconciliationStats
}

export interface IngestRawBankPayloadInput {
  rawPayload: RawIngestionPayload
  transport?: string
  receivedAt?: number
  connectionId?: string
}

/**
 * Validates, stores raw blob, inserts the batch, and reconciles accounts &
 * transactions inside ONE atomic SQLite transaction so subscribers receive
 * a single coalesced update.
 */
export const ingestRawBankPayload = defineMutation(
  (ctx, input: IngestRawBankPayloadInput) => {
    const payload = rawIngestionPayloadSchema.parse(input.rawPayload)
    const payloadHash = computeRawPayloadHash(payload)
    const blob = ctx.blobs.put(JSON.stringify(payload), 'json')
    const receivedAt = input.receivedAt ?? Date.now()
    const transport = input.transport ?? 'local-collector'

    const existingBatch = ctx.db
      .select()
      .from(rawIngestionBatches)
      .where(eq(rawIngestionBatches.batchId, payload.batchId))
      .get()

    if (existingBatch) {
      const status: 'duplicate' | 'conflict' =
        existingBatch.payloadHash === payloadHash ? 'duplicate' : 'conflict'
      if (status === 'duplicate' && input.connectionId) {
        ctx.db
          .update(providerConnections)
          .set({
            lastSyncAt: receivedAt,
            lastSyncStatus: 'ok',
            lastError: null,
            updatedAt: Date.now(),
          })
          .where(
            and(
              eq(providerConnections.id, input.connectionId),
              eq(providerConnections.householdId, ctx.householdId),
            ),
          )
          .run()
      }
      return {
        status,
        batchId: existingBatch.batchId,
        batchRowId: existingBatch.id,
        receivedAt: existingBatch.receivedAt,
        accountCount: existingBatch.accountCount,
        transactionCount: existingBatch.transactionCount,
      }
    }

    const accountCount = payload.accounts.length
    const transactionCount = payload.accounts.reduce(
      (sum, account) => sum + account.txns.length,
      0,
    )
    const batchRowId = randomUUID()
    const provider: RawIngestionProvider = payload.source.provider

    ctx.db
      .insert(rawIngestionBatches)
      .values({
        id: batchRowId,
        householdId: ctx.householdId,
        connectionId: input.connectionId ?? null,
        batchId: payload.batchId,
        payloadHash,
        payloadKind: 'bank',
        transport,
        rawBlobPath: blob.relativePath,
        // Raw payloads are persisted in content-addressed blobs/ via rawBlobPath;
        // keep this legacy nullable column null to avoid duplicating JSON in SQLite.
        rawAccountsJson: null,
        receivedAt,
        provider,
        sourceJson: JSON.stringify(payload.source),
        coverageStartDate: payload.coverage.startDate,
        coverageScrapedAt: payload.coverage.scrapedAt,
        coverageJson: JSON.stringify(payload.coverage),
        accountCount,
        transactionCount,
        futureDebitsJson: payload.futureDebits
          ? JSON.stringify(payload.futureDebits)
          : null,
        reconciliationStatus: 'pending',
      })
      .run()

    const now = Date.now()
    const batchStartDate = payload.coverage.startDate.slice(0, 10)
    const batchScrapedDate = payload.coverage.scrapedAt.slice(0, 10)

    let accountsUpdated = 0
    for (const snapshot of payload.accounts) {
      let batchEarliest: string | null = batchStartDate
      let batchLatest: string | null = batchScrapedDate
      for (const txn of snapshot.txns) {
        const txnDate = txn.date.slice(0, 10)
        batchEarliest = minDate(batchEarliest, txnDate)
        batchLatest = maxDate(batchLatest, txnDate)
      }

      const existingAcct = ctx.db
        .select()
        .from(normalizedAccounts)
        .where(
          and(
            eq(normalizedAccounts.householdId, ctx.householdId),
            eq(normalizedAccounts.provider, provider),
            eq(normalizedAccounts.accountNumber, snapshot.accountNumber),
          ),
        )
        .get()

      const balanceMinor = toOptionalMinorUnits(snapshot.balance)
      const cardFrameMinor = toOptionalMinorUnits(snapshot.cardFrame)
      const resolvedAccountKind =
        snapshot.accountKind ??
        payload.source.accountKind ??
        (snapshot.savingsAccount
          ? 'savings'
          : CARD_PROVIDERS.has(provider)
            ? 'card'
            : 'bank')

      if (!existingAcct) {
        const accountRowId = randomUUID()
        ctx.db
          .insert(normalizedAccounts)
          .values({
            id: accountRowId,
            householdId: ctx.householdId,
            provider,
            accountNumber: snapshot.accountNumber,
            currency: snapshot.currency ?? null,
            balanceMinor,
            balanceDate: snapshot.balanceDate ?? null,
            cardFrameMinor,
            cardType: snapshot.cardType ?? null,
            accountKind: resolvedAccountKind,
            savingsAccount: snapshot.savingsAccount ?? null,
            earliestCoveredDate: batchEarliest,
            latestCoveredDate: batchLatest,
            lastSuccessfulSyncAt: receivedAt,
            lastBatchId: batchRowId,
            updatedAt: now,
          })
          .run()
        if (input.connectionId) {
          ctx.db
            .insert(connectionAccounts)
            .values({
              connectionId: input.connectionId,
              accountId: accountRowId,
              lastSeenAt: receivedAt,
            })
            .onConflictDoUpdate({
              target: [
                connectionAccounts.connectionId,
                connectionAccounts.accountId,
              ],
              set: { lastSeenAt: receivedAt },
            })
            .run()
        }
        accountsUpdated += 1
        continue
      }

      if (input.connectionId) {
        ctx.db
          .insert(connectionAccounts)
          .values({
            connectionId: input.connectionId,
            accountId: existingAcct.id,
            lastSeenAt: receivedAt,
          })
          .onConflictDoUpdate({
            target: [
              connectionAccounts.connectionId,
              connectionAccounts.accountId,
            ],
            set: { lastSeenAt: receivedAt },
          })
          .run()
      }

      const nextEarliest = minDate(
        existingAcct.earliestCoveredDate,
        batchEarliest ?? undefined,
      )
      const nextLatest = maxDate(
        existingAcct.latestCoveredDate,
        batchLatest ?? undefined,
      )

      if (receivedAt >= existingAcct.lastSuccessfulSyncAt) {
        const nextCurrency = snapshot.currency ?? existingAcct.currency
        const nextBalanceMinor =
          balanceMinor !== null ? balanceMinor : existingAcct.balanceMinor
        const nextBalanceDate =
          snapshot.balanceDate ?? existingAcct.balanceDate
        const nextCardFrameMinor =
          cardFrameMinor !== null
            ? cardFrameMinor
            : existingAcct.cardFrameMinor
        const nextCardType = snapshot.cardType ?? existingAcct.cardType
        const nextAccountKind =
          snapshot.accountKind ??
          payload.source.accountKind ??
          existingAcct.accountKind ??
          resolvedAccountKind
        const nextSavingsAccount =
          snapshot.savingsAccount !== undefined
            ? snapshot.savingsAccount
            : existingAcct.savingsAccount

        ctx.db
          .update(normalizedAccounts)
          .set({
            currency: nextCurrency,
            balanceMinor: nextBalanceMinor,
            balanceDate: nextBalanceDate,
            cardFrameMinor: nextCardFrameMinor,
            cardType: nextCardType,
            accountKind: nextAccountKind,
            savingsAccount: nextSavingsAccount,
            earliestCoveredDate: nextEarliest,
            latestCoveredDate: nextLatest,
            lastSuccessfulSyncAt: receivedAt,
            lastBatchId: batchRowId,
            updatedAt: now,
          })
          .where(eq(normalizedAccounts.id, existingAcct.id))
          .run()
        accountsUpdated += 1
      } else if (
        nextEarliest !== existingAcct.earliestCoveredDate ||
        nextLatest !== existingAcct.latestCoveredDate
      ) {
        ctx.db
          .update(normalizedAccounts)
          .set({
            earliestCoveredDate: nextEarliest,
            latestCoveredDate: nextLatest,
            updatedAt: now,
          })
          .where(eq(normalizedAccounts.id, existingAcct.id))
          .run()
        accountsUpdated += 1
      }
    }

    // Preload category rules for this household once per batch.
    const rules = ctx.db
      .select()
      .from(categoryRules)
      .where(eq(categoryRules.householdId, ctx.householdId))
      .all()
    const rulesByKey = new Map(rules.map((r) => [r.matchKey, r]))

    let inserted = 0
    let updated = 0
    let unchanged = 0

    for (const account of payload.accounts) {
      const dedupStrategy = resolveDedupStrategy(
        payload.source.provider,
        account.dedupStrategy ?? payload.source.dedupStrategy,
      )
      const occurrences = new Map<string, number>()
      for (const rawTxn of account.txns) {
        const key = computeDedupKey(rawTxn, provider, dedupStrategy)
        const occurrence =
          dedupStrategy === 'movement' ? (occurrences.get(key) ?? 0) : 0
        occurrences.set(key, occurrence + 1)
        const dedupKey = occurrence ? `${key}:${occurrence}` : key
        const externalId = normalizeIdentifier(rawTxn.identifier) ?? null
        const normalizedKey = normalizeMerchantKey(
          rawTxn.description,
          rawTxn.memo,
        )
        const merchantKey = normalizedKey || null

        let autoClass: AutoClassificationResult | null = null
        if (merchantKey) {
          const rule = rulesByKey.get(merchantKey)
          if (rule) {
            autoClass = {
              category: rule.category,
              source: 'rule',
              excluded: Boolean(rule.excluded),
            }
          }
        }
        if (!autoClass) {
          autoClass = classifyTransactionHeuristic({
            provider,
            description: rawTxn.description,
            memo: rawTxn.memo,
            providerCategory: rawTxn.category,
            chargedAmount: rawTxn.chargedAmount,
          })
        }

        const nextAutoCategory = autoClass?.category ?? null
        const nextAutoCategorySource = autoClass?.source ?? null
        const nextAutoExcluded = autoClass?.excluded ?? null

        const originalAmountMinor = toMinorUnits(rawTxn.originalAmount)
        const chargedAmountMinor = toMinorUnits(rawTxn.chargedAmount)
        const installmentNumber = rawTxn.installments?.number ?? null
        const installmentTotal = rawTxn.installments?.total ?? null

        let existing = ctx.db
          .select()
          .from(normalizedTransactions)
          .where(
            and(
              eq(normalizedTransactions.householdId, ctx.householdId),
              eq(normalizedTransactions.provider, provider),
              eq(normalizedTransactions.accountNumber, account.accountNumber),
              eq(normalizedTransactions.dedupKey, dedupKey),
            ),
          )
          .get()

        // Handle pending -> completed transition when externalId appears on completion.
        if (
          !existing &&
          rawTxn.status === 'completed' &&
          externalId !== null
        ) {
          const datePrefix = rawTxn.date.slice(0, 10)
          const sameDateTxns = ctx.db
            .select()
            .from(normalizedTransactions)
            .where(
              and(
                eq(normalizedTransactions.householdId, ctx.householdId),
                eq(normalizedTransactions.provider, provider),
                eq(normalizedTransactions.accountNumber, account.accountNumber),
                gte(normalizedTransactions.date, datePrefix),
                lt(normalizedTransactions.date, `${datePrefix}\uffff`),
              ),
            )
            .all()

          existing = sameDateTxns.find(
            (candidate) =>
              candidate.status === 'pending' &&
              candidate.externalId === null &&
              candidate.originalAmountMinor === originalAmountMinor &&
              candidate.originalCurrency === rawTxn.originalCurrency &&
              candidate.description.trim() === rawTxn.description.trim(),
          )
        }

        if (!existing) {
          ctx.db
            .insert(normalizedTransactions)
            .values({
              id: randomUUID(),
              householdId: ctx.householdId,
              provider,
              accountNumber: account.accountNumber,
              dedupKey,
              externalId,
              type: rawTxn.type,
              date: rawTxn.date,
              processedDate: rawTxn.processedDate,
              originalAmountMinor,
              originalCurrency: rawTxn.originalCurrency,
              chargedAmountMinor,
              chargedCurrency: rawTxn.chargedCurrency ?? null,
              description: rawTxn.description,
              memo: rawTxn.memo ?? null,
              status: rawTxn.status,
              installmentNumber,
              installmentTotal,
              providerCategory: rawTxn.category ?? null,
              merchantKey,
              autoCategory: nextAutoCategory,
              autoCategorySource: nextAutoCategorySource,
              autoExcluded: nextAutoExcluded,
              firstSeenBatchId: batchRowId,
              lastSeenBatchId: batchRowId,
              firstSeenAt: receivedAt,
              lastSeenAt: receivedAt,
              updatedAt: now,
            })
            .run()
          inserted += 1
          continue
        }

        // Never downgrade completed -> pending.
        if (existing.status === 'completed' && rawTxn.status === 'pending') {
          unchanged += 1
          continue
        }

        const nextExternalId = externalId ?? existing.externalId
        const hasMaterialChange =
          dedupKey !== existing.dedupKey ||
          nextExternalId !== existing.externalId ||
          rawTxn.type !== existing.type ||
          rawTxn.date !== existing.date ||
          rawTxn.processedDate !== existing.processedDate ||
          originalAmountMinor !== existing.originalAmountMinor ||
          rawTxn.originalCurrency !== existing.originalCurrency ||
          chargedAmountMinor !== existing.chargedAmountMinor ||
          (rawTxn.chargedCurrency ?? null) !== existing.chargedCurrency ||
          rawTxn.description !== existing.description ||
          (rawTxn.memo ?? null) !== existing.memo ||
          rawTxn.status !== existing.status ||
          installmentNumber !== existing.installmentNumber ||
          installmentTotal !== existing.installmentTotal ||
          (rawTxn.category ?? null) !== existing.providerCategory ||
          merchantKey !== existing.merchantKey ||
          nextAutoCategory !== existing.autoCategory ||
          nextAutoCategorySource !== existing.autoCategorySource ||
          nextAutoExcluded !== existing.autoExcluded

        if (hasMaterialChange) {
          // Deliberately preserve householdCategory / householdNotes / householdExcluded.
          ctx.db
            .update(normalizedTransactions)
            .set({
              dedupKey,
              externalId: nextExternalId,
              type: rawTxn.type,
              date: rawTxn.date,
              processedDate: rawTxn.processedDate,
              originalAmountMinor,
              originalCurrency: rawTxn.originalCurrency,
              chargedAmountMinor,
              chargedCurrency: rawTxn.chargedCurrency ?? null,
              description: rawTxn.description,
              memo: rawTxn.memo ?? null,
              status: rawTxn.status,
              installmentNumber,
              installmentTotal,
              providerCategory: rawTxn.category ?? null,
              merchantKey,
              autoCategory: nextAutoCategory,
              autoCategorySource: nextAutoCategorySource,
              autoExcluded: nextAutoExcluded,
              lastSeenBatchId: batchRowId,
              lastSeenAt: Math.max(existing.lastSeenAt, receivedAt),
              updatedAt: now,
            })
            .where(eq(normalizedTransactions.id, existing.id))
            .run()
          updated += 1
        } else {
          if (receivedAt > existing.lastSeenAt) {
            ctx.db
              .update(normalizedTransactions)
              .set({
                lastSeenBatchId: batchRowId,
                lastSeenAt: receivedAt,
              })
              .where(eq(normalizedTransactions.id, existing.id))
              .run()
          }
          unchanged += 1
        }
      }
    }

    const reconciliationStats: ReconciliationStats = {
      inserted,
      updated,
      unchanged,
      accountsUpdated,
    }

    ctx.db
      .update(rawIngestionBatches)
      .set({
        reconciliationStatus: 'done',
        reconciledAt: now,
        reconcilerVersion: RECONCILER_VERSION,
        reconciliationStatsJson: JSON.stringify(reconciliationStats),
      })
      .where(eq(rawIngestionBatches.id, batchRowId))
      .run()

    if (input.connectionId) {
      ctx.db
        .update(providerConnections)
        .set({
          lastSyncAt: receivedAt,
          lastSyncStatus: 'ok',
          lastError: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(providerConnections.id, input.connectionId),
            eq(providerConnections.householdId, ctx.householdId),
          ),
        )
        .run()
    }

    return {
      status: 'ingested' as const,
      batchId: payload.batchId,
      batchRowId,
      receivedAt,
      accountCount,
      transactionCount,
      reconciliationStats,
    }
  },
)
