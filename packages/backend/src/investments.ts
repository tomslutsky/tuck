import { randomUUID } from 'node:crypto'
import { parseIbkrFlexXml, parseSchwabEacExport } from '@famfin/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, desc, eq, isNull, notInArray } from 'drizzle-orm'
import { canonicalSerialize, sha256HexSync } from './blobStore.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import {
  equityGrants,
  equityVestingTranches,
  fxRateSnapshots,
  normalizedBrokerageAccounts,
  normalizedBrokerageActivities,
  normalizedCashBalances,
  normalizedPositions,
  providerConnections,
  rawIngestionBatches,
} from './schema.ts'
import { parseSchwabXlsxToJson } from './schwabXlsx.ts'
import { defineMutation, defineQuery } from './server.ts'
import type {
  BrokerageActivity,
  BrokerageIngestionPayload,
  EquityGrantInput,
  EquityGrantType,
  EquityIngestionPayload,
  EquityTrancheStatus,
  EquityVestingTrancheInput,
  InvestmentProvider,
  PositionRestrictionStatus,
  SchwabCollectionFile,
} from '@famfin/shared'
import type { MutationCtx } from './server.ts'

const INVESTMENT_RECONCILER_VERSION = 2
export const IBKR_FLEX_TOKEN_SECRET_KEY = 'ibkr:flex-token'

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

function computeActivityDedupKey(act: BrokerageActivity) {
  if (act.externalId) {
    return `ext:${act.externalId}`
  }
  const digest = sha256HexSync(
    canonicalSerialize({
      activityType: act.activityType,
      date: act.date,
      symbol: act.symbol ?? null,
      amountMinor: toMinorUnits(act.amount),
      currency: act.currency,
      description: act.description,
    }),
  )
  return `hash:${digest.slice(0, 32)}`
}

export interface PersistInvestmentResult {
  status: 'ingested' | 'duplicate' | 'conflict'
  batchId: string
  batchRowId: string
  receivedAt: number
  inserted: number
  updated: number
  unchanged: number
  accountsUpdated: number
}

export interface IbkrConnectionDto {
  id: string
  label: string
  flexQueryId: string
  hasToken: boolean
  enabled: boolean
  lastSyncAt?: number
  lastSyncStatus?: 'ok' | 'error' | 'running'
  lastError?: string
}

export interface IbkrConnectionRecord {
  id: string
  flexQueryId: string
  secretKey: string
  enabled: boolean
}

export interface BrokerageBatchSource {
  collector: string
  collectorVersion: string
  provider: string
  mode: 'live' | 'fixture'
}

export type PersistBrokerageBatchInput =
  | {
      batchId: string
      payloadHash: string
      transport: string
      rawBlobPath?: string
      source: BrokerageBatchSource
      scrapedAt: string
      payload: BrokerageIngestionPayload
      connectionId?: string
    }
  | {
      rawBlob: { content: string; ext: string }
      batchIdPrefix: string
      transport: string
      source: BrokerageBatchSource
      scrapedAt: string
      payload: BrokerageIngestionPayload
      connectionId?: string
    }

export interface PersistEquityBatchInput {
  batchId: string
  payloadHash: string
  transport: string
  rawBlobPath?: string
  source: {
    collector: string
    collectorVersion: string
    provider: string
    mode: 'live' | 'fixture'
  }
  scrapedAt: string
  payload: EquityIngestionPayload
}

function persistBrokerageBatchImpl(
  ctx: MutationCtx,
  input: PersistBrokerageBatchInput,
) {
  let batchId: string
  let payloadHash: string
  let rawBlobPath: string | null

  if ('rawBlob' in input) {
    const blob = ctx.blobs.put(input.rawBlob.content, input.rawBlob.ext)
    batchId = `${input.batchIdPrefix}:${blob.hash.slice(0, 16)}`
    payloadHash = blob.hash
    rawBlobPath = blob.relativePath
  } else {
    batchId = input.batchId
    payloadHash = input.payloadHash
    rawBlobPath = input.rawBlobPath ?? null
  }

  const existing = ctx.db
    .select()
    .from(rawIngestionBatches)
    .where(eq(rawIngestionBatches.batchId, batchId))
    .get()

  if (existing) {
    return {
      status:
        existing.payloadHash === payloadHash
          ? ('duplicate' as const)
          : ('conflict' as const),
      batchId: existing.batchId,
      batchRowId: existing.id,
      receivedAt: existing.receivedAt,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      accountsUpdated: 0,
    }
  }

  const now = Date.now()
  const totalActivities = input.payload.accounts.reduce(
    (sum, acct) => sum + acct.activities.length,
    0,
  )
  const batchRowId = randomUUID()

  ctx.db
    .insert(rawIngestionBatches)
    .values({
      id: batchRowId,
      householdId: ctx.householdId,
      connectionId: input.connectionId ?? null,
      batchId,
      payloadHash,
      payloadKind: 'brokerage',
      transport: input.transport,
      rawBlobPath,
      receivedAt: now,
      provider: input.source.provider,
      sourceJson: JSON.stringify(input.source),
      coverageStartDate: input.payload.coverageStart,
      coverageScrapedAt: input.scrapedAt,
      coverageJson: JSON.stringify({
        startDate: input.payload.coverageStart,
        scrapedAt: input.scrapedAt,
        combineInstallments: false,
      }),
      accountCount: input.payload.accounts.length,
      transactionCount: totalActivities,
      reconciliationStatus: 'pending',
    })
    .run()

  let inserted = 0
  let updated = 0
  let unchanged = 0
  let accountsUpdated = 0

  for (const acct of input.payload.accounts) {
    const existingAcct = ctx.db
      .select()
      .from(normalizedBrokerageAccounts)
      .where(
        and(
          eq(normalizedBrokerageAccounts.householdId, ctx.householdId),
          eq(normalizedBrokerageAccounts.provider, input.payload.provider),
          eq(normalizedBrokerageAccounts.accountNumber, acct.accountNumber),
        ),
      )
      .get()

    const navMinor = toOptionalMinorUnits(acct.navInBase)
    const isLatestSnapshot =
      !existingAcct?.latestCoveredDate ||
      input.payload.coverageEnd >= existingAcct.latestCoveredDate

    if (existingAcct) {
      ctx.db
        .update(normalizedBrokerageAccounts)
        .set({
          baseCurrency: acct.baseCurrency,
          navInBaseMinor:
            navMinor !== null ? navMinor : existingAcct.navInBaseMinor,
          navDate: acct.navDate ?? existingAcct.navDate,
          earliestCoveredDate: minDate(
            existingAcct.earliestCoveredDate,
            input.payload.coverageStart,
          ),
          latestCoveredDate: maxDate(
            existingAcct.latestCoveredDate,
            input.payload.coverageEnd,
          ),
          lastSuccessfulSyncAt: now,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .where(eq(normalizedBrokerageAccounts.id, existingAcct.id))
        .run()
    } else {
      ctx.db
        .insert(normalizedBrokerageAccounts)
        .values({
          id: randomUUID(),
          householdId: ctx.householdId,
          provider: input.payload.provider,
          accountNumber: acct.accountNumber,
          baseCurrency: acct.baseCurrency,
          navInBaseMinor: navMinor,
          navDate: acct.navDate ?? null,
          earliestCoveredDate: input.payload.coverageStart,
          latestCoveredDate: input.payload.coverageEnd,
          lastSuccessfulSyncAt: now,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .run()
    }
    accountsUpdated += 1

    for (const cash of acct.cashBalances) {
      const existingCash = ctx.db
        .select()
        .from(normalizedCashBalances)
        .where(
          and(
            eq(normalizedCashBalances.householdId, ctx.householdId),
            eq(normalizedCashBalances.provider, input.payload.provider),
            eq(normalizedCashBalances.accountNumber, acct.accountNumber),
            eq(normalizedCashBalances.currency, cash.currency),
          ),
        )
        .get()

      if (existingCash) {
        if (cash.asOfDate >= existingCash.asOfDate) {
          ctx.db
            .update(normalizedCashBalances)
            .set({
              endingCashMinor: toMinorUnits(cash.endingCash),
              settledCashMinor: toOptionalMinorUnits(cash.settledCash),
              accruedDividendsMinor: toOptionalMinorUnits(
                cash.accruedDividends,
              ),
              asOfDate: cash.asOfDate,
              lastBatchId: batchRowId,
              updatedAt: now,
            })
            .where(eq(normalizedCashBalances.id, existingCash.id))
            .run()
          updated += 1
        } else {
          unchanged += 1
        }
      } else {
        ctx.db
          .insert(normalizedCashBalances)
          .values({
            id: randomUUID(),
            householdId: ctx.householdId,
            provider: input.payload.provider,
            accountNumber: acct.accountNumber,
            currency: cash.currency,
            endingCashMinor: toMinorUnits(cash.endingCash),
            settledCashMinor: toOptionalMinorUnits(cash.settledCash),
            accruedDividendsMinor: toOptionalMinorUnits(cash.accruedDividends),
            asOfDate: cash.asOfDate,
            lastBatchId: batchRowId,
            updatedAt: now,
          })
          .run()
        inserted += 1
      }
    }

    if (isLatestSnapshot) {
      const presentCurrencies = Array.from(
        new Set(acct.cashBalances.map((c) => c.currency)),
      )
      const cashAccountCond = and(
        eq(normalizedCashBalances.householdId, ctx.householdId),
        eq(normalizedCashBalances.provider, input.payload.provider),
        eq(normalizedCashBalances.accountNumber, acct.accountNumber),
      )
      if (presentCurrencies.length > 0) {
        ctx.db
          .delete(normalizedCashBalances)
          .where(
            and(
              cashAccountCond,
              notInArray(normalizedCashBalances.currency, presentCurrencies),
            ),
          )
          .run()
      } else {
        ctx.db.delete(normalizedCashBalances).where(cashAccountCond).run()
      }
    }

    for (const pos of acct.positions) {
      const existingPos = ctx.db
        .select()
        .from(normalizedPositions)
        .where(
          and(
            eq(normalizedPositions.householdId, ctx.householdId),
            eq(normalizedPositions.provider, input.payload.provider),
            eq(normalizedPositions.accountNumber, acct.accountNumber),
            eq(normalizedPositions.symbol, pos.symbol),
          ),
        )
        .get()

      if (existingPos) {
        if (pos.asOfDate >= existingPos.asOfDate) {
          ctx.db
            .update(normalizedPositions)
            .set({
              isin: pos.isin ?? existingPos.isin,
              assetCategory: pos.assetCategory ?? existingPos.assetCategory,
              description: pos.description ?? existingPos.description,
              currency: pos.currency,
              quantity: pos.quantity,
              multiplier: pos.multiplier ?? null,
              markPrice: pos.markPrice ?? null,
              marketValueMinor: toMinorUnits(pos.marketValue),
              costBasisMinor: toOptionalMinorUnits(pos.costBasis),
              unrealizedPnlMinor: toOptionalMinorUnits(pos.unrealizedPnl),
              asOfDate: pos.asOfDate,
              restrictionStatus:
                pos.restrictionStatus ?? existingPos.restrictionStatus,
              lastBatchId: batchRowId,
              updatedAt: now,
            })
            .where(eq(normalizedPositions.id, existingPos.id))
            .run()
          updated += 1
        } else {
          unchanged += 1
        }
      } else {
        ctx.db
          .insert(normalizedPositions)
          .values({
            id: randomUUID(),
            householdId: ctx.householdId,
            provider: input.payload.provider,
            accountNumber: acct.accountNumber,
            symbol: pos.symbol,
            isin: pos.isin ?? null,
            assetCategory: pos.assetCategory ?? null,
            description: pos.description ?? null,
            currency: pos.currency,
            quantity: pos.quantity,
            multiplier: pos.multiplier ?? null,
            markPrice: pos.markPrice ?? null,
            marketValueMinor: toMinorUnits(pos.marketValue),
            costBasisMinor: toOptionalMinorUnits(pos.costBasis),
            unrealizedPnlMinor: toOptionalMinorUnits(pos.unrealizedPnl),
            asOfDate: pos.asOfDate,
            restrictionStatus: pos.restrictionStatus ?? 'sellable',
            lastBatchId: batchRowId,
            updatedAt: now,
          })
          .run()
        inserted += 1
      }
    }

    if (isLatestSnapshot) {
      const presentSymbols = Array.from(
        new Set(acct.positions.map((p) => p.symbol)),
      )
      const posAccountCond = and(
        eq(normalizedPositions.householdId, ctx.householdId),
        eq(normalizedPositions.provider, input.payload.provider),
        eq(normalizedPositions.accountNumber, acct.accountNumber),
      )
      if (presentSymbols.length > 0) {
        ctx.db
          .delete(normalizedPositions)
          .where(
            and(
              posAccountCond,
              notInArray(normalizedPositions.symbol, presentSymbols),
            ),
          )
          .run()
      } else {
        ctx.db.delete(normalizedPositions).where(posAccountCond).run()
      }
    }

    for (const act of acct.activities) {
      const dedupKey = computeActivityDedupKey(act)
      const existingAct = ctx.db
        .select()
        .from(normalizedBrokerageActivities)
        .where(
          and(
            eq(normalizedBrokerageActivities.householdId, ctx.householdId),
            eq(normalizedBrokerageActivities.provider, input.payload.provider),
            eq(normalizedBrokerageActivities.accountNumber, acct.accountNumber),
            eq(normalizedBrokerageActivities.dedupKey, dedupKey),
          ),
        )
        .get()

      if (existingAct) {
        ctx.db
          .update(normalizedBrokerageActivities)
          .set({ lastSeenBatchId: batchRowId, updatedAt: now })
          .where(eq(normalizedBrokerageActivities.id, existingAct.id))
          .run()
        unchanged += 1
      } else {
        ctx.db
          .insert(normalizedBrokerageActivities)
          .values({
            id: randomUUID(),
            householdId: ctx.householdId,
            provider: input.payload.provider,
            accountNumber: acct.accountNumber,
            dedupKey,
            externalId: act.externalId ?? null,
            activityType: act.activityType,
            date: act.date,
            settlementDate: act.settlementDate ?? null,
            symbol: act.symbol ?? null,
            quantity: act.quantity ?? null,
            price: act.price ?? null,
            amountMinor: toMinorUnits(act.amount),
            currency: act.currency,
            feeMinor: toOptionalMinorUnits(act.fee),
            fxRateToBase: act.fxRateToBase ?? null,
            description: act.description,
            firstSeenBatchId: batchRowId,
            lastSeenBatchId: batchRowId,
            updatedAt: now,
          })
          .run()
        inserted += 1
      }
    }
  }

  for (const fx of input.payload.fxRates) {
    const existingFx = ctx.db
      .select()
      .from(fxRateSnapshots)
      .where(
        and(
          eq(fxRateSnapshots.householdId, ctx.householdId),
          eq(fxRateSnapshots.fromCurrency, fx.fromCurrency),
          eq(fxRateSnapshots.toCurrency, fx.toCurrency),
          eq(fxRateSnapshots.reportDate, fx.reportDate),
        ),
      )
      .get()

    if (existingFx) {
      ctx.db
        .update(fxRateSnapshots)
        .set({ rate: fx.rate, lastBatchId: batchRowId, updatedAt: now })
        .where(eq(fxRateSnapshots.id, existingFx.id))
        .run()
    } else {
      ctx.db
        .insert(fxRateSnapshots)
        .values({
          id: randomUUID(),
          householdId: ctx.householdId,
          provider: input.payload.provider,
          fromCurrency: fx.fromCurrency,
          toCurrency: fx.toCurrency,
          rate: fx.rate,
          reportDate: fx.reportDate,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .run()
    }
  }

  ctx.db
    .update(rawIngestionBatches)
    .set({
      reconciliationStatus: 'done',
      reconciledAt: now,
      reconcilerVersion: INVESTMENT_RECONCILER_VERSION,
      reconciliationStatsJson: JSON.stringify({
        inserted,
        updated,
        unchanged,
        accountsUpdated,
      }),
    })
    .where(eq(rawIngestionBatches.id, batchRowId))
    .run()

  return {
    status: 'ingested' as const,
    batchId,
    batchRowId,
    receivedAt: now,
    inserted,
    updated,
    unchanged,
    accountsUpdated,
  }
}

function persistEquityBatchImpl(
  ctx: MutationCtx,
  input: PersistEquityBatchInput,
) {
  const existing = ctx.db
    .select()
    .from(rawIngestionBatches)
    .where(eq(rawIngestionBatches.batchId, input.batchId))
    .get()

  if (existing) {
    return {
      status:
        existing.payloadHash === input.payloadHash
          ? ('duplicate' as const)
          : ('conflict' as const),
      batchId: existing.batchId,
      batchRowId: existing.id,
      receivedAt: existing.receivedAt,
      inserted: 0,
      updated: 0,
      unchanged: 0,
      accountsUpdated: 0,
    }
  }

  const now = Date.now()
  const batchRowId = randomUUID()

  ctx.db
    .insert(rawIngestionBatches)
    .values({
      id: batchRowId,
      householdId: ctx.householdId,
      batchId: input.batchId,
      payloadHash: input.payloadHash,
      payloadKind: 'equity',
      transport: input.transport,
      rawBlobPath: input.rawBlobPath ?? null,
      receivedAt: now,
      provider: input.source.provider,
      sourceJson: JSON.stringify(input.source),
      coverageStartDate: input.payload.coverageStart,
      coverageScrapedAt: input.scrapedAt,
      coverageJson: JSON.stringify({
        startDate: input.payload.coverageStart,
        scrapedAt: input.scrapedAt,
        combineInstallments: false,
      }),
      accountCount: input.payload.grants.length,
      transactionCount:
        input.payload.tranches.length + input.payload.activities.length,
      reconciliationStatus: 'pending',
    })
    .run()

  let inserted = 0
  let updated = 0
  let unchanged = 0
  let accountsUpdated = 0
  const grantIdToRowId = new Map<string, string>()

  for (const grant of input.payload.grants) {
    const existingGrant = ctx.db
      .select()
      .from(equityGrants)
      .where(
        and(
          eq(equityGrants.householdId, ctx.householdId),
          eq(equityGrants.grantId, grant.grantId),
        ),
      )
      .get()

    if (existingGrant) {
      // A file may contain a single vest or a subset of the future schedule.
      // Merge by grant/date before recomputing balances. A settled event
      // takes precedence over an older copy of the schedule.
      const prior = ctx.db
        .select()
        .from(equityVestingTranches)
        .where(eq(equityVestingTranches.grantRowId, existingGrant.id))
        .all()
      const merged = new Map(
        prior.map((t) => [
          t.vestDate,
          {
            status: t.status,
            shares: t.shares,
            net: t.netSharesDelivered ?? t.shares,
          },
        ]),
      )
      const incoming = input.payload.tranches.filter(
        (t) => t.grantId === grant.grantId,
      )
      let transitioned = 0
      for (const t of incoming) {
        const before = merged.get(t.vestDate)
        if (t.status === 'unvested' && before && before.status !== 'unvested')
          continue
        if (before?.status === 'unvested' && t.status === 'vested')
          transitioned += before.shares
        merged.set(t.vestDate, {
          status: t.status,
          shares: t.shares,
          net: t.netSharesDelivered ?? t.shares,
        })
      }
      let scheduled = 0
      let delivered = 0
      let gross = 0
      for (const row of merged.values()) {
        if (row.status === 'unvested') scheduled += row.shares
        else if (row.status !== 'forfeited') {
          delivered += row.net
          gross += row.shares
        }
      }
      const unvestedShares = Math.max(
        scheduled,
        existingGrant.unvestedShares - transitioned,
        incoming.length ? 0 : grant.unvestedShares,
      )
      const vestedShares = Math.max(
        existingGrant.vestedShares,
        grant.vestedShares,
        delivered,
      )
      const totalShares = Math.max(
        existingGrant.totalShares,
        grant.totalShares,
        Math.max(vestedShares, gross) + unvestedShares,
      )
      ctx.db
        .update(equityGrants)
        .set({
          employerSymbol:
            grant.employerSymbol === 'EMPLOYER'
              ? existingGrant.employerSymbol
              : grant.employerSymbol,
          grantType: grant.grantType,
          grantDate: grant.grantDate ?? existingGrant.grantDate,
          totalShares,
          vestedShares,
          unvestedShares,
          soldShares: Math.max(grant.soldShares, existingGrant.soldShares),
          section102LockupDate:
            grant.section102LockupDate ?? existingGrant.section102LockupDate,
          trusteeName: grant.trusteeName ?? existingGrant.trusteeName,
          notes: grant.notes ?? existingGrant.notes,
          // Preserve user-supplied Section 102 grantPriceMinor / grantPriceCurrency on re-import.
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .where(eq(equityGrants.id, existingGrant.id))
        .run()
      grantIdToRowId.set(grant.grantId, existingGrant.id)
      updated += 1
    } else {
      const rowId = randomUUID()
      ctx.db
        .insert(equityGrants)
        .values({
          id: rowId,
          householdId: ctx.householdId,
          provider: input.payload.provider,
          grantId: grant.grantId,
          employerSymbol: grant.employerSymbol,
          grantType: grant.grantType,
          grantDate: grant.grantDate ?? null,
          totalShares: grant.totalShares,
          vestedShares: grant.vestedShares,
          unvestedShares: grant.unvestedShares,
          soldShares: grant.soldShares,
          section102LockupDate: grant.section102LockupDate ?? null,
          trusteeName: grant.trusteeName ?? null,
          notes: grant.notes ?? null,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .run()
      grantIdToRowId.set(grant.grantId, rowId)
      inserted += 1
    }
    accountsUpdated += 1
  }

  for (const tranche of input.payload.tranches) {
    let grantRowId = grantIdToRowId.get(tranche.grantId)
    if (!grantRowId) {
      const found = ctx.db
        .select()
        .from(equityGrants)
        .where(
          and(
            eq(equityGrants.householdId, ctx.householdId),
            eq(equityGrants.grantId, tranche.grantId),
          ),
        )
        .get()
      if (!found) continue
      grantRowId = found.id
      grantIdToRowId.set(tranche.grantId, grantRowId)
    }

    const existingTranche = ctx.db
      .select()
      .from(equityVestingTranches)
      .where(
        and(
          eq(equityVestingTranches.householdId, ctx.householdId),
          eq(equityVestingTranches.grantId, tranche.grantId),
          eq(equityVestingTranches.vestDate, tranche.vestDate),
        ),
      )
      .get()

    if (
      existingTranche &&
      tranche.status === 'unvested' &&
      existingTranche.status !== 'unvested'
    ) {
      unchanged += 1
      continue
    }
    if (existingTranche) {
      ctx.db
        .update(equityVestingTranches)
        .set({
          shares: tranche.shares,
          status: tranche.status,
          fmvAtVestMinor:
            toOptionalMinorUnits(tranche.fmvAtVest) ??
            existingTranche.fmvAtVestMinor,
          currency: tranche.currency ?? existingTranche.currency,
          taxWithheldShares:
            tranche.taxWithheldShares ?? existingTranche.taxWithheldShares,
          taxWithheldAmountMinor:
            toOptionalMinorUnits(tranche.taxWithheldAmount) ??
            existingTranche.taxWithheldAmountMinor,
          netSharesDelivered:
            tranche.netSharesDelivered ?? existingTranche.netSharesDelivered,
          section102ReleaseDate:
            tranche.section102ReleaseDate ??
            existingTranche.section102ReleaseDate,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .where(eq(equityVestingTranches.id, existingTranche.id))
        .run()
      updated += 1
    } else {
      ctx.db
        .insert(equityVestingTranches)
        .values({
          id: randomUUID(),
          householdId: ctx.householdId,
          grantRowId,
          grantId: tranche.grantId,
          vestDate: tranche.vestDate,
          shares: tranche.shares,
          status: tranche.status,
          fmvAtVestMinor: toOptionalMinorUnits(tranche.fmvAtVest),
          currency: tranche.currency ?? null,
          taxWithheldShares: tranche.taxWithheldShares ?? null,
          taxWithheldAmountMinor: toOptionalMinorUnits(
            tranche.taxWithheldAmount,
          ),
          netSharesDelivered: tranche.netSharesDelivered ?? null,
          section102ReleaseDate: tranche.section102ReleaseDate ?? null,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .run()
      inserted += 1
    }
  }

  const acctNum = `${input.payload.provider.toUpperCase()}-EAC`
  for (const act of input.payload.activities) {
    const dedupKey = computeActivityDedupKey(act)
    const existingAct = ctx.db
      .select()
      .from(normalizedBrokerageActivities)
      .where(
        and(
          eq(normalizedBrokerageActivities.householdId, ctx.householdId),
          eq(normalizedBrokerageActivities.provider, input.payload.provider),
          eq(normalizedBrokerageActivities.accountNumber, acctNum),
          eq(normalizedBrokerageActivities.dedupKey, dedupKey),
        ),
      )
      .get()

    if (existingAct) {
      ctx.db
        .update(normalizedBrokerageActivities)
        .set({ lastSeenBatchId: batchRowId, updatedAt: now })
        .where(eq(normalizedBrokerageActivities.id, existingAct.id))
        .run()
      unchanged += 1
    } else {
      ctx.db
        .insert(normalizedBrokerageActivities)
        .values({
          id: randomUUID(),
          householdId: ctx.householdId,
          provider: input.payload.provider,
          accountNumber: acctNum,
          dedupKey,
          externalId: act.externalId ?? null,
          activityType: act.activityType,
          date: act.date,
          settlementDate: act.settlementDate ?? null,
          symbol: act.symbol ?? null,
          quantity: act.quantity ?? null,
          price: act.price ?? null,
          amountMinor: toMinorUnits(act.amount),
          currency: act.currency,
          feeMinor: toOptionalMinorUnits(act.fee),
          fxRateToBase: act.fxRateToBase ?? null,
          description: act.description,
          firstSeenBatchId: batchRowId,
          lastSeenBatchId: batchRowId,
          updatedAt: now,
        })
        .run()
      inserted += 1
    }
  }

  ctx.db
    .update(rawIngestionBatches)
    .set({
      reconciliationStatus: 'done',
      reconciledAt: now,
      reconcilerVersion: INVESTMENT_RECONCILER_VERSION,
      reconciliationStatsJson: JSON.stringify({
        inserted,
        updated,
        unchanged,
        accountsUpdated,
      }),
    })
    .where(eq(rawIngestionBatches.id, batchRowId))
    .run()

  return {
    status: 'ingested' as const,
    batchId: input.batchId,
    batchRowId,
    receivedAt: now,
    inserted,
    updated,
    unchanged,
    accountsUpdated,
  }
}

export const persistBrokerageBatch = defineMutation(persistBrokerageBatchImpl)

export const persistEquityBatch = defineMutation(persistEquityBatchImpl)

export const ingestSchwabCollection = defineMutation(
  (ctx, input: { files: ReadonlyArray<SchwabCollectionFile> }) => {
    const skippedKinds = new Set<SchwabCollectionFile['kind']>()
    const reports = input.files.flatMap((file) => {
      try {
        const payload = parseSchwabEacExport(file.content, file.format)
        if (file.kind === 'vesting' && !payload.tranches.length) {
          throw new Error('Empty schedule')
        }
        return [{ file, payload }]
      } catch {
        // Never expose provider data or parser diagnostics to the renderer.
        skippedKinds.add(file.kind)
        return []
      }
    })
    if (!reports.length) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'No supported Schwab EAC reports',
      })
    }

    const grants = new Set<string>()
    const tranches = new Set<string>()
    const scrapedAt = new Date().toISOString()

    for (const { file, payload } of reports) {
      const blob = ctx.blobs.put(file.content, file.format)
      persistEquityBatchImpl(ctx, {
        batchId: 'schwab-eac:' + file.kind + ':' + blob.hash,
        payloadHash: blob.hash,
        transport: 'local-collector',
        rawBlobPath: blob.relativePath,
        source: {
          collector: 'schwab-eac',
          collectorVersion: '1.0.0',
          provider: 'schwab',
          mode: 'live',
        },
        scrapedAt,
        payload,
      })
      for (const grant of payload.grants) grants.add(grant.grantId)
      for (const tranche of payload.tranches) {
        tranches.add(JSON.stringify([tranche.grantId, tranche.vestDate]))
      }
    }

    return {
      grantCount: grants.size,
      vestingCount: tranches.size,
      skippedKinds: [...skippedKinds],
    }
  },
)

export const uploadInvestmentExport = defineMutation(
  (
    ctx,
    input: {
      provider: 'ibkr' | 'schwab'
      format?: 'xml' | 'json' | 'csv' | 'xlsx'
      content: string
      batchId?: string
      mode?: 'live' | 'fixture'
    },
  ) => {
    const ext =
      input.provider === 'ibkr'
        ? 'xml'
        : input.format === 'xlsx'
          ? 'xlsx'
          : input.format === 'csv'
            ? 'csv'
            : 'json'
    const blob = ctx.blobs.put(input.content, ext)
    const batchId =
      input.batchId ?? `upload:${input.provider}:${blob.hash.slice(0, 16)}`
    const scrapedAt = new Date().toISOString()

    if (input.provider === 'ibkr') {
      const parsed = parseIbkrFlexXml(input.content)
      return persistBrokerageBatchImpl(ctx, {
        batchId,
        payloadHash: blob.hash,
        transport: 'file-upload',
        rawBlobPath: blob.relativePath,
        source: {
          collector: 'ibkr-flex',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: input.mode ?? 'live',
        },
        scrapedAt,
        payload: parsed,
      })
    }

    const parsed =
      input.format === 'xlsx'
        ? parseSchwabEacExport(parseSchwabXlsxToJson(input.content), 'json')
        : parseSchwabEacExport(
            input.content,
            input.format === 'csv' || input.format === 'json'
              ? input.format
              : undefined,
          )
    return persistEquityBatchImpl(ctx, {
      batchId,
      payloadHash: blob.hash,
      transport: 'file-upload',
      rawBlobPath: blob.relativePath,
      source: {
        collector: 'schwab-eac',
        collectorVersion: '1.0.0',
        provider: 'schwab',
        mode: input.mode ?? 'live',
      },
      scrapedAt,
      payload: parsed,
    })
  },
)

export const upsertEquityGrant = defineMutation(
  (
    ctx,
    input: EquityGrantInput & {
      provider?: 'schwab' | 'trustee'
      grantPrice?: number | null
      grantPriceCurrency?: string | null
      tranches?: Array<EquityVestingTrancheInput>
    },
  ) => {
    const now = Date.now()
    const existing = ctx.db
      .select()
      .from(equityGrants)
      .where(
        and(
          eq(equityGrants.householdId, ctx.householdId),
          eq(equityGrants.grantId, input.grantId),
        ),
      )
      .get()

    const nextGrantPriceMinor =
      input.grantPrice === undefined
        ? (existing?.grantPriceMinor ?? null)
        : input.grantPrice === null
          ? null
          : toMinorUnits(input.grantPrice)
    const nextGrantPriceCurrency =
      input.grantPriceCurrency === undefined
        ? (existing?.grantPriceCurrency ?? null)
        : input.grantPriceCurrency === null
          ? null
          : input.grantPriceCurrency.trim().toUpperCase() || null

    let grantRowId: string
    if (existing) {
      ctx.db
        .update(equityGrants)
        .set({
          employerSymbol: input.employerSymbol,
          grantType: input.grantType,
          grantDate: input.grantDate ?? existing.grantDate,
          totalShares: input.totalShares,
          vestedShares: input.vestedShares,
          unvestedShares: input.unvestedShares,
          soldShares: input.soldShares,
          grantPriceMinor: nextGrantPriceMinor,
          grantPriceCurrency: nextGrantPriceCurrency,
          section102LockupDate:
            input.section102LockupDate ?? existing.section102LockupDate,
          trusteeName: input.trusteeName ?? existing.trusteeName,
          notes: input.notes ?? existing.notes,
          updatedAt: now,
        })
        .where(eq(equityGrants.id, existing.id))
        .run()
      grantRowId = existing.id
    } else {
      grantRowId = randomUUID()
      ctx.db
        .insert(equityGrants)
        .values({
          id: grantRowId,
          householdId: ctx.householdId,
          provider: input.provider ?? 'schwab',
          grantId: input.grantId,
          employerSymbol: input.employerSymbol,
          grantType: input.grantType,
          grantDate: input.grantDate ?? null,
          totalShares: input.totalShares,
          vestedShares: input.vestedShares,
          unvestedShares: input.unvestedShares,
          soldShares: input.soldShares,
          grantPriceMinor: nextGrantPriceMinor,
          grantPriceCurrency: nextGrantPriceCurrency,
          section102LockupDate: input.section102LockupDate ?? null,
          trusteeName: input.trusteeName ?? null,
          notes: input.notes ?? null,
          updatedAt: now,
        })
        .run()
    }

    if (input.tranches !== undefined) {
      const submittedVestDates = Array.from(
        new Set(input.tranches.map((t) => t.vestDate)),
      )
      const grantTranchesCond = and(
        eq(equityVestingTranches.householdId, ctx.householdId),
        eq(equityVestingTranches.grantRowId, grantRowId),
      )
      if (submittedVestDates.length > 0) {
        ctx.db
          .delete(equityVestingTranches)
          .where(
            and(
              grantTranchesCond,
              notInArray(equityVestingTranches.vestDate, submittedVestDates),
            ),
          )
          .run()
      } else {
        ctx.db.delete(equityVestingTranches).where(grantTranchesCond).run()
      }

      for (const tranche of input.tranches) {
        const existingTranche = ctx.db
          .select()
          .from(equityVestingTranches)
          .where(
            and(
              eq(equityVestingTranches.householdId, ctx.householdId),
              eq(equityVestingTranches.grantId, input.grantId),
              eq(equityVestingTranches.vestDate, tranche.vestDate),
            ),
          )
          .get()

        if (existingTranche) {
          ctx.db
            .update(equityVestingTranches)
            .set({
              shares: tranche.shares,
              status: tranche.status,
              fmvAtVestMinor:
                toOptionalMinorUnits(tranche.fmvAtVest) ??
                existingTranche.fmvAtVestMinor,
              currency: tranche.currency ?? existingTranche.currency,
              taxWithheldShares:
                tranche.taxWithheldShares ?? existingTranche.taxWithheldShares,
              taxWithheldAmountMinor:
                toOptionalMinorUnits(tranche.taxWithheldAmount) ??
                existingTranche.taxWithheldAmountMinor,
              netSharesDelivered:
                tranche.netSharesDelivered ??
                existingTranche.netSharesDelivered,
              section102ReleaseDate:
                tranche.section102ReleaseDate ??
                existingTranche.section102ReleaseDate,
              updatedAt: now,
            })
            .where(eq(equityVestingTranches.id, existingTranche.id))
            .run()
        } else {
          ctx.db
            .insert(equityVestingTranches)
            .values({
              id: randomUUID(),
              householdId: ctx.householdId,
              grantRowId,
              grantId: input.grantId,
              vestDate: tranche.vestDate,
              shares: tranche.shares,
              status: tranche.status,
              fmvAtVestMinor: toOptionalMinorUnits(tranche.fmvAtVest),
              currency: tranche.currency ?? null,
              taxWithheldShares: tranche.taxWithheldShares ?? null,
              taxWithheldAmountMinor: toOptionalMinorUnits(
                tranche.taxWithheldAmount,
              ),
              netSharesDelivered: tranche.netSharesDelivered ?? null,
              section102ReleaseDate: tranche.section102ReleaseDate ?? null,
              updatedAt: now,
            })
            .run()
        }
      }
    }

    return grantRowId
  },
)

function parseIbkrFlexQueryId(configJson: string | null | undefined) {
  if (!configJson) return ''
  try {
    const parsed = JSON.parse(configJson) as { flexQueryId?: unknown }
    return typeof parsed.flexQueryId === 'string' ? parsed.flexQueryId : ''
  } catch {
    return ''
  }
}

export const saveIbkrConnectionRow = defineMutation(
  (
    ctx,
    input: {
      connectionId?: string
      label: string
      flexQueryId: string
      secretKey?: string
      enabled?: boolean
    },
  ) => {
    const now = Date.now()
    const configJson = JSON.stringify({
      flexQueryId: input.flexQueryId.trim(),
    })

    const existing = input.connectionId
      ? ctx.db
          .select()
          .from(providerConnections)
          .where(
            and(
              eq(providerConnections.householdId, ctx.householdId),
              eq(providerConnections.provider, 'ibkr'),
              eq(providerConnections.id, input.connectionId),
            ),
          )
          .get()
      : ctx.db
          .select()
          .from(providerConnections)
          .where(
            and(
              eq(providerConnections.householdId, ctx.householdId),
              eq(providerConnections.provider, 'ibkr'),
            ),
          )
          .orderBy(asc(providerConnections.createdAt))
          .get()

    if (existing) {
      ctx.db
        .update(providerConnections)
        .set({
          label: input.label.trim(),
          configJson,
          ...(input.secretKey ? { secretKey: input.secretKey } : {}),
          enabled: input.enabled ?? true,
          updatedAt: now,
        })
        .where(eq(providerConnections.id, existing.id))
        .run()
      return existing.id
    }

    const id = input.connectionId ?? randomUUID()
    const secretKey = input.secretKey ?? IBKR_FLEX_TOKEN_SECRET_KEY
    ctx.db
      .insert(providerConnections)
      .values({
        id,
        householdId: ctx.householdId,
        provider: 'ibkr',
        label: input.label.trim(),
        secretKey,
        sessionProfileKey: null,
        manualLogin: false,
        configJson,
        enabled: input.enabled ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .run()
    return id
  },
)

export const updateIbkrSyncState = defineMutation(
  (
    ctx,
    input: {
      connectionId: string
      status: 'ok' | 'error' | 'running'
      lastError?: string
      lastSyncAt?: number
    },
  ) => {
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
)

export const listIbkrConnections = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(providerConnections)
    .where(
      and(
        eq(providerConnections.householdId, ctx.householdId),
        eq(providerConnections.provider, 'ibkr'),
      ),
    )
    .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
    .all()

  return rows.map((conn) => ({
    id: conn.id,
    label: conn.label,
    flexQueryId: parseIbkrFlexQueryId(conn.configJson),
    hasToken: conn.secretKey.length > 0,
    enabled: conn.enabled,
    lastSyncAt: conn.lastSyncAt ?? undefined,
    lastSyncStatus:
      (conn.lastSyncStatus as 'ok' | 'error' | 'running' | null) ?? undefined,
    lastError: conn.lastError ?? undefined,
  }))
})

export const getIbkrConnection = defineQuery((ctx) => {
  const conn = ctx.db
    .select()
    .from(providerConnections)
    .where(
      and(
        eq(providerConnections.householdId, ctx.householdId),
        eq(providerConnections.provider, 'ibkr'),
      ),
    )
    .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
    .get()
  if (!conn) return null

  return {
    id: conn.id,
    label: conn.label,
    flexQueryId: parseIbkrFlexQueryId(conn.configJson),
    hasToken: conn.secretKey.length > 0,
    enabled: conn.enabled,
    lastSyncAt: conn.lastSyncAt ?? undefined,
    lastSyncStatus:
      (conn.lastSyncStatus as 'ok' | 'error' | 'running' | null) ?? undefined,
    lastError: conn.lastError ?? undefined,
  }
})

export const getIbkrConnectionRecord = defineQuery(
  (ctx, input?: { connectionId?: string }) => {
    const cond = input?.connectionId
      ? and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.provider, 'ibkr'),
          eq(providerConnections.id, input.connectionId),
        )
      : and(
          eq(providerConnections.householdId, ctx.householdId),
          eq(providerConnections.provider, 'ibkr'),
        )

    const conn = ctx.db
      .select({
        id: providerConnections.id,
        label: providerConnections.label,
        configJson: providerConnections.configJson,
        secretKey: providerConnections.secretKey,
        enabled: providerConnections.enabled,
      })
      .from(providerConnections)
      .where(cond)
      .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
      .get()
    if (!conn) return null

    return {
      id: conn.id,
      label: conn.label,
      flexQueryId: parseIbkrFlexQueryId(conn.configJson),
      secretKey: conn.secretKey,
      enabled: conn.enabled,
    }
  },
)

export const listIbkrConnectionRecords = defineQuery((ctx) => {
  const rows = ctx.db
    .select({
      id: providerConnections.id,
      label: providerConnections.label,
      configJson: providerConnections.configJson,
      secretKey: providerConnections.secretKey,
      enabled: providerConnections.enabled,
    })
    .from(providerConnections)
    .where(
      and(
        eq(providerConnections.householdId, ctx.householdId),
        eq(providerConnections.provider, 'ibkr'),
      ),
    )
    .orderBy(asc(providerConnections.createdAt), asc(providerConnections.id))
    .all()

  return rows.map((conn) => ({
    id: conn.id,
    label: conn.label,
    flexQueryId: parseIbkrFlexQueryId(conn.configJson),
    secretKey: conn.secretKey,
    enabled: conn.enabled,
  }))
})

export const getPortfolioOverview = defineQuery((ctx) => {
  const brokerageAccounts = ctx.db
    .select()
    .from(normalizedBrokerageAccounts)
    .where(eq(normalizedBrokerageAccounts.householdId, ctx.householdId))
    .all()
    .map((a) => ({
      id: a.id,
      provider: a.provider as InvestmentProvider,
      accountNumber: a.accountNumber,
      baseCurrency: a.baseCurrency,
      navInBase: fromOptionalMinorUnits(a.navInBaseMinor),
      navDate: a.navDate ?? undefined,
      earliestCoveredDate: a.earliestCoveredDate ?? undefined,
      latestCoveredDate: a.latestCoveredDate ?? undefined,
      lastSuccessfulSyncAt: a.lastSuccessfulSyncAt,
    }))

  const cashBalances = ctx.db
    .select()
    .from(normalizedCashBalances)
    .where(eq(normalizedCashBalances.householdId, ctx.householdId))
    .all()
    .map((c) => ({
      id: c.id,
      provider: c.provider as InvestmentProvider,
      accountNumber: c.accountNumber,
      currency: c.currency,
      endingCash: fromMinorUnits(c.endingCashMinor),
      settledCash: fromOptionalMinorUnits(c.settledCashMinor),
      accruedDividends: fromOptionalMinorUnits(c.accruedDividendsMinor),
      asOfDate: c.asOfDate,
    }))

  const positions = ctx.db
    .select()
    .from(normalizedPositions)
    .where(eq(normalizedPositions.householdId, ctx.householdId))
    .all()
    .map((p) => ({
      id: p.id,
      provider: p.provider as InvestmentProvider,
      accountNumber: p.accountNumber,
      symbol: p.symbol,
      isin: p.isin ?? undefined,
      assetCategory: p.assetCategory ?? undefined,
      description: p.description ?? undefined,
      currency: p.currency,
      quantity: p.quantity,
      multiplier: p.multiplier ?? undefined,
      markPrice: p.markPrice ?? undefined,
      marketValue: fromMinorUnits(p.marketValueMinor),
      costBasis: fromOptionalMinorUnits(p.costBasisMinor),
      unrealizedPnl: fromOptionalMinorUnits(p.unrealizedPnlMinor),
      asOfDate: p.asOfDate,
      restrictionStatus: p.restrictionStatus as PositionRestrictionStatus,
    }))

  const householdFx = ctx.db
    .select()
    .from(fxRateSnapshots)
    .where(eq(fxRateSnapshots.householdId, ctx.householdId))
    .orderBy(desc(fxRateSnapshots.reportDate), desc(fxRateSnapshots.updatedAt))
    .all()
  const globalFx = ctx.db
    .select()
    .from(fxRateSnapshots)
    .where(isNull(fxRateSnapshots.householdId))
    .orderBy(desc(fxRateSnapshots.reportDate), desc(fxRateSnapshots.updatedAt))
    .all()
  const allFx = [...householdFx, ...globalFx].sort((a, b) => {
    const byDate = b.reportDate.localeCompare(a.reportDate)
    if (byDate !== 0) return byDate
    return b.updatedAt - a.updatedAt
  })
  const fxRates = allFx
    .filter((fx) => fx.provider !== 'yahoo')
    .map((fx) => ({
      id: fx.id,
      provider: fx.provider as InvestmentProvider | 'boi',
      fromCurrency: fx.fromCurrency,
      toCurrency: fx.toCurrency,
      rate: fx.rate,
      reportDate: fx.reportDate,
    }))

  const symbolPrices = allFx
    .filter((fx) => fx.provider === 'yahoo')
    .map((fx) => ({
      symbol: fx.fromCurrency,
      price: fx.rate,
      currency: fx.toCurrency,
      reportDate: fx.reportDate,
    }))

  const grants = ctx.db
    .select()
    .from(equityGrants)
    .where(eq(equityGrants.householdId, ctx.householdId))
    .all()

  const tranches = ctx.db
    .select()
    .from(equityVestingTranches)
    .where(eq(equityVestingTranches.householdId, ctx.householdId))
    .all()
    .map((t) => ({
      id: t.id,
      grantId: t.grantId,
      vestDate: t.vestDate,
      shares: t.shares,
      status: t.status as EquityTrancheStatus,
      fmvAtVest: fromOptionalMinorUnits(t.fmvAtVestMinor),
      currency: t.currency ?? undefined,
      taxWithheldShares: t.taxWithheldShares ?? undefined,
      taxWithheldAmount: fromOptionalMinorUnits(t.taxWithheldAmountMinor),
      netSharesDelivered: t.netSharesDelivered ?? undefined,
      section102ReleaseDate: t.section102ReleaseDate ?? undefined,
    }))

  const tranchesByGrant = new Map<string, typeof tranches>()
  for (const t of tranches) {
    const list = tranchesByGrant.get(t.grantId) ?? []
    list.push(t)
    tranchesByGrant.set(t.grantId, list)
  }

  let vestedUnsoldShares = 0
  let unvestedSharesExcludedFromWealth = 0
  const equityGrantsDto = grants.map((g) => {
    const heldVested = Math.max(0, g.vestedShares - g.soldShares)
    vestedUnsoldShares += heldVested
    unvestedSharesExcludedFromWealth += g.unvestedShares
    return {
      id: g.id,
      provider: g.provider as 'schwab' | 'trustee',
      grantId: g.grantId,
      employerSymbol: g.employerSymbol,
      grantType: g.grantType as EquityGrantType,
      grantDate: g.grantDate ?? undefined,
      totalShares: g.totalShares,
      vestedShares: g.vestedShares,
      unvestedShares: g.unvestedShares,
      soldShares: g.soldShares,
      grantPrice: fromOptionalMinorUnits(g.grantPriceMinor),
      grantPriceCurrency: g.grantPriceCurrency ?? undefined,
      section102LockupDate: g.section102LockupDate ?? undefined,
      trusteeName: g.trusteeName ?? undefined,
      notes: g.notes ?? undefined,
      heldVestedShares: heldVested,
      tranches: tranchesByGrant.get(g.grantId) ?? [],
    }
  })

  const recentBatches = ctx.db
    .select()
    .from(rawIngestionBatches)
    .where(eq(rawIngestionBatches.householdId, ctx.householdId))
    .orderBy(desc(rawIngestionBatches.receivedAt))
    .limit(25)
    .all()
    .map((b) => ({
      id: b.id,
      batchId: b.batchId,
      payloadKind: b.payloadKind as
        | 'bank'
        | 'brokerage'
        | 'equity'
        | 'pension',
      transport: b.transport,
      provider: b.provider,
      receivedAt: b.receivedAt,
      reconciliationStatus: b.reconciliationStatus as
        | 'pending'
        | 'done'
        | 'failed',
      accountCount: b.accountCount,
      transactionCount: b.transactionCount,
    }))

  return {
    brokerageAccounts,
    cashBalances,
    positions,
    fxRates,
    symbolPrices,
    equityGrants: equityGrantsDto,
    equitySummary: {
      vestedUnsoldShares,
      unvestedSharesExcludedFromWealth,
    },
    recentBatches,
  }
})

export type PortfolioOverviewDto = ReturnType<
  typeof getPortfolioOverview.handler
>
