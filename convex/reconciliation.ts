import { v } from 'convex/values'
import { internalMutation } from './_generated/server'
import { reconciliationStatsValidator } from './rawIngestionSchema'

export const RECONCILER_VERSION = 1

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
): string | undefined {
  if (identifier === undefined) {
    return undefined
  }
  const trimmed = String(identifier).trim()
  return trimmed === '' ? undefined : trimmed
}

export function computeDedupKey(txn: DedupKeyInput): string {
  const externalId = normalizeIdentifier(txn.identifier)
  if (externalId !== undefined) {
    const installmentSuffix = txn.installments
      ? `:${txn.installments.number}/${txn.installments.total}`
      : ''
    return `id:${externalId}${installmentSuffix}`
  }

  const installmentPart = txn.installments
    ? `${txn.installments.number}/${txn.installments.total}`
    : '0'

  return `fp:${txn.date.slice(0, 10)}|${txn.originalAmount}|${txn.originalCurrency}|${txn.chargedAmount}|${txn.description.trim()}|${installmentPart}`
}

function minDate(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return a <= b ? a : b
}

function maxDate(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return a >= b ? a : b
}

function installmentsEqual(
  a: { number: number; total: number } | undefined,
  b: { number: number; total: number } | undefined,
): boolean {
  if (a === undefined && b === undefined) return true
  if (a === undefined || b === undefined) return false
  return a.number === b.number && a.total === b.total
}

export const reconcileBatch = internalMutation({
  args: {
    batchDocId: v.id('rawIngestionBatches'),
  },
  returns: reconciliationStatsValidator,
  handler: async (ctx, args) => {
    const batch = await ctx.db.get('rawIngestionBatches', args.batchDocId)
    if (!batch) {
      throw new Error(`rawIngestionBatches document not found: ${args.batchDocId}`)
    }

    const now = Date.now()
    const accountSnapshots = await ctx.db
      .query('rawAccountSnapshots')
      .withIndex('by_batchDocId', (q) => q.eq('batchDocId', args.batchDocId))
      .collect()

    const rawTransactions = await ctx.db
      .query('rawTransactions')
      .withIndex('by_batchDocId', (q) => q.eq('batchDocId', args.batchDocId))
      .collect()

    const txnsByAccount = new Map<string, typeof rawTransactions>()
    for (const txn of rawTransactions) {
      const list = txnsByAccount.get(txn.accountNumber)
      if (list) {
        list.push(txn)
      } else {
        txnsByAccount.set(txn.accountNumber, [txn])
      }
    }

    const batchStartDate = batch.coverage.startDate.slice(0, 10)
    const batchScrapedDate = batch.coverage.scrapedAt.slice(0, 10)

    let accountsUpdated = 0
    for (const snapshot of accountSnapshots) {
      const accountTxns = txnsByAccount.get(snapshot.accountNumber) ?? []
      let batchEarliest: string | undefined = batchStartDate
      let batchLatest: string | undefined = batchScrapedDate
      for (const txn of accountTxns) {
        const txnDate = txn.date.slice(0, 10)
        batchEarliest = minDate(batchEarliest, txnDate)
        batchLatest = maxDate(batchLatest, txnDate)
      }

      const existing = await ctx.db
        .query('normalizedAccounts')
        .withIndex('by_provider_accountNumber', (q) =>
          q
            .eq('provider', snapshot.provider)
            .eq('accountNumber', snapshot.accountNumber),
        )
        .unique()

      if (!existing) {
        await ctx.db.insert('normalizedAccounts', {
          provider: snapshot.provider,
          accountNumber: snapshot.accountNumber,
          currency: snapshot.currency,
          balance: snapshot.balance,
          balanceDate: snapshot.balanceDate,
          cardFrame: snapshot.cardFrame,
          cardType: snapshot.cardType,
          savingsAccount: snapshot.savingsAccount,
          earliestCoveredDate: batchEarliest,
          latestCoveredDate: batchLatest,
          lastSuccessfulSyncAt: batch.receivedAt,
          lastBatchDocId: batch._id,
          updatedAt: now,
        })
        accountsUpdated += 1
        continue
      }

      const nextEarliest = minDate(existing.earliestCoveredDate, batchEarliest)
      const nextLatest = maxDate(existing.latestCoveredDate, batchLatest)

      if (batch.receivedAt >= existing.lastSuccessfulSyncAt) {
        const nextCurrency = snapshot.currency ?? existing.currency
        const nextBalance = snapshot.balance ?? existing.balance
        const nextBalanceDate = snapshot.balanceDate ?? existing.balanceDate
        const nextCardFrame = snapshot.cardFrame ?? existing.cardFrame
        const nextCardType = snapshot.cardType ?? existing.cardType
        const nextSavingsAccount =
          snapshot.savingsAccount ?? existing.savingsAccount

        const changed =
          nextCurrency !== existing.currency ||
          nextBalance !== existing.balance ||
          nextBalanceDate !== existing.balanceDate ||
          nextCardFrame !== existing.cardFrame ||
          nextCardType !== existing.cardType ||
          nextSavingsAccount !== existing.savingsAccount ||
          nextEarliest !== existing.earliestCoveredDate ||
          nextLatest !== existing.latestCoveredDate ||
          batch.receivedAt !== existing.lastSuccessfulSyncAt ||
          batch._id !== existing.lastBatchDocId

        if (changed) {
          await ctx.db.patch('normalizedAccounts', existing._id, {
            currency: nextCurrency,
            balance: nextBalance,
            balanceDate: nextBalanceDate,
            cardFrame: nextCardFrame,
            cardType: nextCardType,
            savingsAccount: nextSavingsAccount,
            earliestCoveredDate: nextEarliest,
            latestCoveredDate: nextLatest,
            lastSuccessfulSyncAt: batch.receivedAt,
            lastBatchDocId: batch._id,
            updatedAt: now,
          })
          accountsUpdated += 1
        }
      } else {
        const coverageChanged =
          nextEarliest !== existing.earliestCoveredDate ||
          nextLatest !== existing.latestCoveredDate
        if (coverageChanged) {
          await ctx.db.patch('normalizedAccounts', existing._id, {
            earliestCoveredDate: nextEarliest,
            latestCoveredDate: nextLatest,
            updatedAt: now,
          })
          accountsUpdated += 1
        }
      }
    }

    let inserted = 0
    let updated = 0
    let unchanged = 0

    for (const rawTxn of rawTransactions) {
      const dedupKey = computeDedupKey(rawTxn)
      const externalId = normalizeIdentifier(rawTxn.identifier)

      let existing = await ctx.db
        .query('normalizedTransactions')
        .withIndex('by_provider_accountNumber_dedupKey', (q) =>
          q
            .eq('provider', rawTxn.provider)
            .eq('accountNumber', rawTxn.accountNumber)
            .eq('dedupKey', dedupKey),
        )
        .unique()

      // Handle pending -> completed transition when a completed transaction
      // arrives with an externalId that was not present while pending.
      if (
        !existing &&
        rawTxn.status === 'completed' &&
        externalId !== undefined
      ) {
        const datePrefix = rawTxn.date.slice(0, 10)
        const sameDateTxns = await ctx.db
          .query('normalizedTransactions')
          .withIndex('by_provider_accountNumber_date', (q) =>
            q
              .eq('provider', rawTxn.provider)
              .eq('accountNumber', rawTxn.accountNumber)
              .gte('date', datePrefix)
              .lt('date', `${datePrefix}\uffff`),
          )
          .collect()

        existing =
          sameDateTxns.find(
            (candidate) =>
              candidate.status === 'pending' &&
              candidate.externalId === undefined &&
              candidate.originalAmount === rawTxn.originalAmount &&
              candidate.originalCurrency === rawTxn.originalCurrency &&
              candidate.description.trim() === rawTxn.description.trim(),
          ) ?? null
      }

      if (!existing) {
        await ctx.db.insert('normalizedTransactions', {
          provider: rawTxn.provider,
          accountNumber: rawTxn.accountNumber,
          dedupKey,
          externalId,
          type: rawTxn.type,
          date: rawTxn.date,
          processedDate: rawTxn.processedDate,
          originalAmount: rawTxn.originalAmount,
          originalCurrency: rawTxn.originalCurrency,
          chargedAmount: rawTxn.chargedAmount,
          chargedCurrency: rawTxn.chargedCurrency,
          description: rawTxn.description,
          memo: rawTxn.memo,
          status: rawTxn.status,
          installments: rawTxn.installments,
          providerCategory: rawTxn.category,
          firstSeenBatchDocId: batch._id,
          lastSeenBatchDocId: batch._id,
          firstSeenAt: batch.receivedAt,
          lastSeenAt: batch.receivedAt,
          updatedAt: now,
        })
        inserted += 1
        continue
      }

      // Never downgrade a completed transaction back to pending.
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
        rawTxn.originalAmount !== existing.originalAmount ||
        rawTxn.originalCurrency !== existing.originalCurrency ||
        rawTxn.chargedAmount !== existing.chargedAmount ||
        rawTxn.chargedCurrency !== existing.chargedCurrency ||
        rawTxn.description !== existing.description ||
        rawTxn.memo !== existing.memo ||
        rawTxn.status !== existing.status ||
        !installmentsEqual(rawTxn.installments, existing.installments) ||
        rawTxn.category !== existing.providerCategory

      if (hasMaterialChange) {
        // Deliberately omit `household` so user annotations are never overwritten.
        await ctx.db.patch('normalizedTransactions', existing._id, {
          dedupKey,
          externalId: nextExternalId,
          type: rawTxn.type,
          date: rawTxn.date,
          processedDate: rawTxn.processedDate,
          originalAmount: rawTxn.originalAmount,
          originalCurrency: rawTxn.originalCurrency,
          chargedAmount: rawTxn.chargedAmount,
          chargedCurrency: rawTxn.chargedCurrency,
          description: rawTxn.description,
          memo: rawTxn.memo,
          status: rawTxn.status,
          installments: rawTxn.installments,
          providerCategory: rawTxn.category,
          lastSeenBatchDocId: batch._id,
          lastSeenAt: Math.max(existing.lastSeenAt, batch.receivedAt),
          updatedAt: now,
        })
        updated += 1
      } else {
        if (batch.receivedAt > existing.lastSeenAt) {
          await ctx.db.patch('normalizedTransactions', existing._id, {
            lastSeenBatchDocId: batch._id,
            lastSeenAt: batch.receivedAt,
          })
        }
        unchanged += 1
      }
    }

    const stats = {
      inserted,
      updated,
      unchanged,
      accountsUpdated,
    }

    await ctx.db.patch('rawIngestionBatches', batch._id, {
      reconciliationStatus: 'done',
      reconciledAt: now,
      reconcilerVersion: RECONCILER_VERSION,
      reconciliationStats: stats,
    })

    return stats
  },
})
