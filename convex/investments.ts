import { getAuthUserId } from '@convex-dev/auth/server'
import { ConvexError, v } from 'convex/values'
import {
  parseIbkrFlexXml,
  parseSchwabEacExport,
} from '../packages/shared/src/investments'
import { internal } from './_generated/api'
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server'
import { ensureHouseholdForUser, getHouseholdIdForUser } from './households'
import {
  brokeragePayloadValidator,
  equityGrantTypeValidator,
  equityPayloadValidator,
  equityVestingTrancheInputValidator,
  ingestionTransportValidator,
  investmentSourceMetadataValidator,
} from './investmentSchema'
import { canonicalJson, sha256Hex } from './rawIngestionSchema'
import type { Id } from './_generated/dataModel'
import type { MutationCtx, QueryCtx } from './_generated/server'

const INVESTMENT_RECONCILER_VERSION = 1

async function requireAuthUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx)
  if (!userId) {
    throw new ConvexError('Unauthorized')
  }
  return userId
}

function minDate(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b
  if (!b) return a
  return a <= b ? a : b
}

function maxDate(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b
  if (!b) return a
  return a >= b ? a : b
}

async function computeActivityDedupKey(input: {
  externalId?: string
  activityType: string
  date: string
  symbol?: string
  amount: number
  currency: string
  description: string
}): Promise<string> {
  if (input.externalId) {
    return `ext:${input.externalId}`
  }
  const digest = await sha256Hex(
    canonicalJson({
      activityType: input.activityType,
      date: input.date,
      symbol: input.symbol ?? null,
      amount: input.amount,
      currency: input.currency,
      description: input.description,
    }),
  )
  return `hash:${digest.slice(0, 32)}`
}

export const getAuthenticatedHouseholdForAction = internalQuery({
  args: {},
  returns: v.union(v.id('households'), v.null()),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) return null
    return await getHouseholdIdForUser(ctx, userId)
  },
})

export const ensureAuthenticatedHouseholdForAction = internalMutation({
  args: {},
  returns: v.id('households'),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx)
    if (!userId) {
      throw new ConvexError('Unauthorized')
    }
    return await ensureHouseholdForUser(ctx, userId)
  },
})

type PersistInvestmentResult = {
  status: 'ingested' | 'duplicate' | 'conflict'
  batchId: string
  batchDocId: Id<'rawIngestionBatches'>
  receivedAt: number
  inserted: number
  updated: number
  unchanged: number
  accountsUpdated: number
}

const persistInvestmentResultValidator = v.object({
  status: v.union(
    v.literal('ingested'),
    v.literal('duplicate'),
    v.literal('conflict'),
  ),
  batchId: v.string(),
  batchDocId: v.id('rawIngestionBatches'),
  receivedAt: v.number(),
  inserted: v.number(),
  updated: v.number(),
  unchanged: v.number(),
  accountsUpdated: v.number(),
})

export const persistBrokerageBatch = internalMutation({
  args: {
    householdId: v.id('households'),
    batchId: v.string(),
    payloadHash: v.string(),
    transport: ingestionTransportValidator,
    rawFileStorageId: v.optional(v.id('_storage')),
    source: investmentSourceMetadataValidator,
    scrapedAt: v.string(),
    payload: brokeragePayloadValidator,
  },
  returns: persistInvestmentResultValidator,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('rawIngestionBatches')
      .withIndex('by_batchId', (q) => q.eq('batchId', args.batchId))
      .unique()

    if (existing) {
      const status: 'duplicate' | 'conflict' =
        existing.payloadHash === args.payloadHash ? 'duplicate' : 'conflict'
      return {
        status,
        batchId: existing.batchId,
        batchDocId: existing._id,
        receivedAt: existing.receivedAt,
        inserted: 0,
        updated: 0,
        unchanged: 0,
        accountsUpdated: 0,
      }
    }

    const now = Date.now()
    const totalActivities = args.payload.accounts.reduce(
      (sum, acct) => sum + acct.activities.length,
      0,
    )

    const batchDocId = await ctx.db.insert('rawIngestionBatches', {
      householdId: args.householdId,
      batchId: args.batchId,
      payloadHash: args.payloadHash,
      payloadKind: 'brokerage',
      transport: args.transport,
      rawFileStorageId: args.rawFileStorageId,
      receivedAt: now,
      source: args.source,
      coverage: {
        startDate: args.payload.coverageStart,
        scrapedAt: args.scrapedAt,
        combineInstallments: false,
      },
      accountCount: args.payload.accounts.length,
      transactionCount: totalActivities,
      reconciliationStatus: 'pending',
    })

    let inserted = 0
    let updated = 0
    let unchanged = 0
    let accountsUpdated = 0

    for (const acct of args.payload.accounts) {
      const existingAcct = await ctx.db
        .query('normalizedBrokerageAccounts')
        .withIndex('by_householdId_provider_accountNumber', (q) =>
          q
            .eq('householdId', args.householdId)
            .eq('provider', args.payload.provider)
            .eq('accountNumber', acct.accountNumber),
        )
        .unique()

      if (existingAcct) {
        await ctx.db.patch('normalizedBrokerageAccounts', existingAcct._id, {
          baseCurrency: acct.baseCurrency,
          navInBase: acct.navInBase ?? existingAcct.navInBase,
          navDate: acct.navDate ?? existingAcct.navDate,
          earliestCoveredDate: minDate(
            existingAcct.earliestCoveredDate,
            args.payload.coverageStart,
          ),
          latestCoveredDate: maxDate(
            existingAcct.latestCoveredDate,
            args.payload.coverageEnd,
          ),
          lastSuccessfulSyncAt: now,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
      } else {
        await ctx.db.insert('normalizedBrokerageAccounts', {
          householdId: args.householdId,
          provider: args.payload.provider,
          accountNumber: acct.accountNumber,
          baseCurrency: acct.baseCurrency,
          navInBase: acct.navInBase,
          navDate: acct.navDate,
          earliestCoveredDate: args.payload.coverageStart,
          latestCoveredDate: args.payload.coverageEnd,
          lastSuccessfulSyncAt: now,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
      }
      accountsUpdated++

      // Upsert per-currency cash balances (never double-counted with NAV)
      for (const cash of acct.cashBalances) {
        const existingCash = await ctx.db
          .query('normalizedCashBalances')
          .withIndex('by_householdId_provider_account_currency', (q) =>
            q
              .eq('householdId', args.householdId)
              .eq('provider', args.payload.provider)
              .eq('accountNumber', acct.accountNumber)
              .eq('currency', cash.currency),
          )
          .unique()

        if (existingCash) {
          if (cash.asOfDate >= existingCash.asOfDate) {
            await ctx.db.patch('normalizedCashBalances', existingCash._id, {
              endingCash: cash.endingCash,
              settledCash: cash.settledCash,
              accruedDividends: cash.accruedDividends,
              asOfDate: cash.asOfDate,
              lastBatchDocId: batchDocId,
              updatedAt: now,
            })
            updated++
          } else {
            unchanged++
          }
        } else {
          await ctx.db.insert('normalizedCashBalances', {
            householdId: args.householdId,
            provider: args.payload.provider,
            accountNumber: acct.accountNumber,
            currency: cash.currency,
            endingCash: cash.endingCash,
            settledCash: cash.settledCash,
            accruedDividends: cash.accruedDividends,
            asOfDate: cash.asOfDate,
            lastBatchDocId: batchDocId,
            updatedAt: now,
          })
          inserted++
        }
      }

      // Upsert open positions
      for (const pos of acct.positions) {
        const existingPos = await ctx.db
          .query('normalizedPositions')
          .withIndex('by_householdId_provider_account_symbol', (q) =>
            q
              .eq('householdId', args.householdId)
              .eq('provider', args.payload.provider)
              .eq('accountNumber', acct.accountNumber)
              .eq('symbol', pos.symbol),
          )
          .unique()

        if (existingPos) {
          if (pos.asOfDate >= existingPos.asOfDate) {
            await ctx.db.patch('normalizedPositions', existingPos._id, {
              isin: pos.isin ?? existingPos.isin,
              assetCategory: pos.assetCategory ?? existingPos.assetCategory,
              description: pos.description ?? existingPos.description,
              currency: pos.currency,
              quantity: pos.quantity,
              multiplier: pos.multiplier,
              markPrice: pos.markPrice,
              marketValue: pos.marketValue,
              costBasis: pos.costBasis,
              unrealizedPnl: pos.unrealizedPnl,
              asOfDate: pos.asOfDate,
              restrictionStatus:
                pos.restrictionStatus ?? existingPos.restrictionStatus,
              lastBatchDocId: batchDocId,
              updatedAt: now,
            })
            updated++
          } else {
            unchanged++
          }
        } else {
          await ctx.db.insert('normalizedPositions', {
            householdId: args.householdId,
            provider: args.payload.provider,
            accountNumber: acct.accountNumber,
            symbol: pos.symbol,
            isin: pos.isin,
            assetCategory: pos.assetCategory,
            description: pos.description,
            currency: pos.currency,
            quantity: pos.quantity,
            multiplier: pos.multiplier,
            markPrice: pos.markPrice,
            marketValue: pos.marketValue,
            costBasis: pos.costBasis,
            unrealizedPnl: pos.unrealizedPnl,
            asOfDate: pos.asOfDate,
            restrictionStatus: pos.restrictionStatus ?? 'sellable',
            lastBatchDocId: batchDocId,
            updatedAt: now,
          })
          inserted++
        }
      }

      // Deduplicate and upsert brokerage activities
      for (const act of acct.activities) {
        const dedupKey = await computeActivityDedupKey(act)
        const existingAct = await ctx.db
          .query('normalizedBrokerageActivities')
          .withIndex('by_householdId_provider_account_dedupKey', (q) =>
            q
              .eq('householdId', args.householdId)
              .eq('provider', args.payload.provider)
              .eq('accountNumber', acct.accountNumber)
              .eq('dedupKey', dedupKey),
          )
          .unique()

        if (existingAct) {
          await ctx.db.patch('normalizedBrokerageActivities', existingAct._id, {
            lastSeenBatchDocId: batchDocId,
            updatedAt: now,
          })
          unchanged++
        } else {
          await ctx.db.insert('normalizedBrokerageActivities', {
            householdId: args.householdId,
            provider: args.payload.provider,
            accountNumber: acct.accountNumber,
            dedupKey,
            externalId: act.externalId,
            activityType: act.activityType,
            date: act.date,
            settlementDate: act.settlementDate,
            symbol: act.symbol,
            quantity: act.quantity,
            price: act.price,
            amount: act.amount,
            currency: act.currency,
            fee: act.fee,
            fxRateToBase: act.fxRateToBase,
            description: act.description,
            firstSeenBatchDocId: batchDocId,
            lastSeenBatchDocId: batchDocId,
            updatedAt: now,
          })
          inserted++
        }
      }
    }

    // Store dated FX rate snapshots
    for (const fx of args.payload.fxRates) {
      const existingFx = await ctx.db
        .query('fxRateSnapshots')
        .withIndex('by_householdId_pair_date', (q) =>
          q
            .eq('householdId', args.householdId)
            .eq('fromCurrency', fx.fromCurrency)
            .eq('toCurrency', fx.toCurrency)
            .eq('reportDate', fx.reportDate),
        )
        .unique()

      if (existingFx) {
        await ctx.db.patch('fxRateSnapshots', existingFx._id, {
          rate: fx.rate,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
      } else {
        await ctx.db.insert('fxRateSnapshots', {
          householdId: args.householdId,
          provider: args.payload.provider,
          fromCurrency: fx.fromCurrency,
          toCurrency: fx.toCurrency,
          rate: fx.rate,
          reportDate: fx.reportDate,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
      }
    }

    await ctx.db.patch('rawIngestionBatches', batchDocId, {
      reconciliationStatus: 'done',
      reconciledAt: now,
      reconcilerVersion: INVESTMENT_RECONCILER_VERSION,
      reconciliationStats: {
        inserted,
        updated,
        unchanged,
        accountsUpdated,
      },
    })

    return {
      status: 'ingested' as const,
      batchId: args.batchId,
      batchDocId,
      receivedAt: now,
      inserted,
      updated,
      unchanged,
      accountsUpdated,
    }
  },
})

export const persistEquityBatch = internalMutation({
  args: {
    householdId: v.id('households'),
    batchId: v.string(),
    payloadHash: v.string(),
    transport: ingestionTransportValidator,
    rawFileStorageId: v.optional(v.id('_storage')),
    source: investmentSourceMetadataValidator,
    scrapedAt: v.string(),
    payload: equityPayloadValidator,
  },
  returns: persistInvestmentResultValidator,
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('rawIngestionBatches')
      .withIndex('by_batchId', (q) => q.eq('batchId', args.batchId))
      .unique()

    if (existing) {
      const status: 'duplicate' | 'conflict' =
        existing.payloadHash === args.payloadHash ? 'duplicate' : 'conflict'
      return {
        status,
        batchId: existing.batchId,
        batchDocId: existing._id,
        receivedAt: existing.receivedAt,
        inserted: 0,
        updated: 0,
        unchanged: 0,
        accountsUpdated: 0,
      }
    }

    const now = Date.now()
    const batchDocId = await ctx.db.insert('rawIngestionBatches', {
      householdId: args.householdId,
      batchId: args.batchId,
      payloadHash: args.payloadHash,
      payloadKind: 'equity',
      transport: args.transport,
      rawFileStorageId: args.rawFileStorageId,
      receivedAt: now,
      source: args.source,
      coverage: {
        startDate: args.payload.coverageStart,
        scrapedAt: args.scrapedAt,
        combineInstallments: false,
      },
      accountCount: args.payload.grants.length,
      transactionCount:
        args.payload.tranches.length + args.payload.activities.length,
      reconciliationStatus: 'pending',
    })

    let inserted = 0
    let updated = 0
    let unchanged = 0
    let accountsUpdated = 0

    const grantIdToDocId = new Map<string, Id<'equityGrants'>>()

    for (const grant of args.payload.grants) {
      const existingGrant = await ctx.db
        .query('equityGrants')
        .withIndex('by_householdId_grantId', (q) =>
          q.eq('householdId', args.householdId).eq('grantId', grant.grantId),
        )
        .unique()

      if (existingGrant) {
        // Preserve household-entered unvested count & Section 102 trustee overlay
        const unvestedShares = Math.max(
          grant.unvestedShares,
          existingGrant.unvestedShares,
        )
        const totalShares = Math.max(
          grant.totalShares,
          grant.vestedShares + unvestedShares,
        )
        await ctx.db.patch('equityGrants', existingGrant._id, {
          employerSymbol: grant.employerSymbol,
          grantType: grant.grantType,
          grantDate: grant.grantDate ?? existingGrant.grantDate,
          totalShares,
          vestedShares: grant.vestedShares,
          unvestedShares,
          soldShares: grant.soldShares,
          section102LockupDate:
            grant.section102LockupDate ?? existingGrant.section102LockupDate,
          trusteeName: grant.trusteeName ?? existingGrant.trusteeName,
          notes: grant.notes ?? existingGrant.notes,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
        grantIdToDocId.set(grant.grantId, existingGrant._id)
        updated++
      } else {
        const docId = await ctx.db.insert('equityGrants', {
          householdId: args.householdId,
          provider: args.payload.provider,
          grantId: grant.grantId,
          employerSymbol: grant.employerSymbol,
          grantType: grant.grantType,
          grantDate: grant.grantDate,
          totalShares: grant.totalShares,
          vestedShares: grant.vestedShares,
          unvestedShares: grant.unvestedShares,
          soldShares: grant.soldShares,
          section102LockupDate: grant.section102LockupDate,
          trusteeName: grant.trusteeName,
          notes: grant.notes,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
        grantIdToDocId.set(grant.grantId, docId)
        inserted++
      }
      accountsUpdated++
    }

    for (const tranche of args.payload.tranches) {
      let grantDocId = grantIdToDocId.get(tranche.grantId)
      if (!grantDocId) {
        const found = await ctx.db
          .query('equityGrants')
          .withIndex('by_householdId_grantId', (q) =>
            q
              .eq('householdId', args.householdId)
              .eq('grantId', tranche.grantId),
          )
          .unique()
        if (!found) continue
        grantDocId = found._id
        grantIdToDocId.set(tranche.grantId, grantDocId)
      }

      const existingTranche = await ctx.db
        .query('equityVestingTranches')
        .withIndex('by_householdId_grantId_vestDate', (q) =>
          q
            .eq('householdId', args.householdId)
            .eq('grantId', tranche.grantId)
            .eq('vestDate', tranche.vestDate),
        )
        .unique()

      if (existingTranche) {
        await ctx.db.patch('equityVestingTranches', existingTranche._id, {
          shares: tranche.shares,
          status: tranche.status,
          fmvAtVest: tranche.fmvAtVest ?? existingTranche.fmvAtVest,
          currency: tranche.currency ?? existingTranche.currency,
          taxWithheldShares:
            tranche.taxWithheldShares ?? existingTranche.taxWithheldShares,
          taxWithheldAmount:
            tranche.taxWithheldAmount ?? existingTranche.taxWithheldAmount,
          netSharesDelivered:
            tranche.netSharesDelivered ?? existingTranche.netSharesDelivered,
          section102ReleaseDate:
            tranche.section102ReleaseDate ??
            existingTranche.section102ReleaseDate,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
        updated++
      } else {
        await ctx.db.insert('equityVestingTranches', {
          householdId: args.householdId,
          grantDocId,
          grantId: tranche.grantId,
          vestDate: tranche.vestDate,
          shares: tranche.shares,
          status: tranche.status,
          fmvAtVest: tranche.fmvAtVest,
          currency: tranche.currency,
          taxWithheldShares: tranche.taxWithheldShares,
          taxWithheldAmount: tranche.taxWithheldAmount,
          netSharesDelivered: tranche.netSharesDelivered,
          section102ReleaseDate: tranche.section102ReleaseDate,
          lastBatchDocId: batchDocId,
          updatedAt: now,
        })
        inserted++
      }
    }

    for (const act of args.payload.activities) {
      const dedupKey = await computeActivityDedupKey(act)
      const existingAct = await ctx.db
        .query('normalizedBrokerageActivities')
        .withIndex('by_householdId_provider_account_dedupKey', (q) =>
          q
            .eq('householdId', args.householdId)
            .eq('provider', args.payload.provider)
            .eq('accountNumber', `${args.payload.provider.toUpperCase()}-EAC`)
            .eq('dedupKey', dedupKey),
        )
        .unique()

      if (existingAct) {
        await ctx.db.patch('normalizedBrokerageActivities', existingAct._id, {
          lastSeenBatchDocId: batchDocId,
          updatedAt: now,
        })
        unchanged++
      } else {
        await ctx.db.insert('normalizedBrokerageActivities', {
          householdId: args.householdId,
          provider: args.payload.provider,
          accountNumber: `${args.payload.provider.toUpperCase()}-EAC`,
          dedupKey,
          externalId: act.externalId,
          activityType: act.activityType,
          date: act.date,
          settlementDate: act.settlementDate,
          symbol: act.symbol,
          quantity: act.quantity,
          price: act.price,
          amount: act.amount,
          currency: act.currency,
          fee: act.fee,
          fxRateToBase: act.fxRateToBase,
          description: act.description,
          firstSeenBatchDocId: batchDocId,
          lastSeenBatchDocId: batchDocId,
          updatedAt: now,
        })
        inserted++
      }
    }

    await ctx.db.patch('rawIngestionBatches', batchDocId, {
      reconciliationStatus: 'done',
      reconciledAt: now,
      reconcilerVersion: INVESTMENT_RECONCILER_VERSION,
      reconciliationStats: {
        inserted,
        updated,
        unchanged,
        accountsUpdated,
      },
    })

    return {
      status: 'ingested' as const,
      batchId: args.batchId,
      batchDocId,
      receivedAt: now,
      inserted,
      updated,
      unchanged,
      accountsUpdated,
    }
  },
})

export const uploadInvestmentExport = action({
  args: {
    provider: v.union(v.literal('ibkr'), v.literal('schwab')),
    format: v.optional(
      v.union(v.literal('xml'), v.literal('json'), v.literal('csv')),
    ),
    content: v.string(),
    batchId: v.optional(v.string()),
    mode: v.optional(v.union(v.literal('live'), v.literal('fixture'))),
  },
  returns: persistInvestmentResultValidator,
  handler: async (ctx, args): Promise<PersistInvestmentResult> => {
    const householdId: Id<'households'> = await ctx.runMutation(
      internal.investments.ensureAuthenticatedHouseholdForAction,
      {},
    )

    const payloadHash = await sha256Hex(args.content)
    const batchId =
      args.batchId ??
      `upload:${args.provider}:${payloadHash.slice(0, 16)}`
    const scrapedAt = new Date().toISOString()

    const mimeType =
      args.provider === 'ibkr'
        ? 'application/xml'
        : args.format === 'csv'
          ? 'text/csv'
          : 'application/json'
    const rawFileStorageId = await ctx.storage.store(
      new Blob([args.content], { type: mimeType }),
    )

    if (args.provider === 'ibkr') {
      const parsed = parseIbkrFlexXml(args.content)
      return await ctx.runMutation(internal.investments.persistBrokerageBatch, {
        householdId,
        batchId,
        payloadHash,
        transport: 'file-upload',
        rawFileStorageId,
        source: {
          collector: 'ibkr-flex',
          collectorVersion: '1.0.0',
          provider: 'ibkr',
          mode: args.mode ?? 'live',
        },
        scrapedAt,
        payload: parsed,
      })
    }

    const schwabFormat =
      args.format === 'csv' || args.format === 'json' ? args.format : undefined
    const parsed = parseSchwabEacExport(args.content, schwabFormat)
    return await ctx.runMutation(internal.investments.persistEquityBatch, {
      householdId,
      batchId,
      payloadHash,
      transport: 'file-upload',
      rawFileStorageId,
      source: {
        collector: 'schwab-eac',
        collectorVersion: '1.0.0',
        provider: 'schwab',
        mode: args.mode ?? 'live',
      },
      scrapedAt,
      payload: parsed,
    })
  },
})

export const upsertEquityGrant = mutation({
  args: {
    provider: v.optional(v.union(v.literal('schwab'), v.literal('trustee'))),
    grantId: v.string(),
    employerSymbol: v.string(),
    grantType: equityGrantTypeValidator,
    grantDate: v.optional(v.string()),
    totalShares: v.number(),
    vestedShares: v.number(),
    unvestedShares: v.number(),
    soldShares: v.number(),
    section102LockupDate: v.optional(v.string()),
    trusteeName: v.optional(v.string()),
    notes: v.optional(v.string()),
    tranches: v.optional(v.array(equityVestingTrancheInputValidator)),
  },
  returns: v.id('equityGrants'),
  handler: async (ctx, args) => {
    const userId = await requireAuthUser(ctx)
    const householdId = await ensureHouseholdForUser(ctx, userId)
    const now = Date.now()

    const existing = await ctx.db
      .query('equityGrants')
      .withIndex('by_householdId_grantId', (q) =>
        q.eq('householdId', householdId).eq('grantId', args.grantId),
      )
      .unique()

    let grantDocId: Id<'equityGrants'>
    if (existing) {
      await ctx.db.patch('equityGrants', existing._id, {
        employerSymbol: args.employerSymbol,
        grantType: args.grantType,
        grantDate: args.grantDate ?? existing.grantDate,
        totalShares: args.totalShares,
        vestedShares: args.vestedShares,
        unvestedShares: args.unvestedShares,
        soldShares: args.soldShares,
        section102LockupDate:
          args.section102LockupDate ?? existing.section102LockupDate,
        trusteeName: args.trusteeName ?? existing.trusteeName,
        notes: args.notes ?? existing.notes,
        updatedAt: now,
      })
      grantDocId = existing._id
    } else {
      grantDocId = await ctx.db.insert('equityGrants', {
        householdId,
        provider: args.provider ?? 'schwab',
        grantId: args.grantId,
        employerSymbol: args.employerSymbol,
        grantType: args.grantType,
        grantDate: args.grantDate,
        totalShares: args.totalShares,
        vestedShares: args.vestedShares,
        unvestedShares: args.unvestedShares,
        soldShares: args.soldShares,
        section102LockupDate: args.section102LockupDate,
        trusteeName: args.trusteeName,
        notes: args.notes,
        updatedAt: now,
      })
    }

    if (args.tranches) {
      for (const tranche of args.tranches) {
        const existingTranche = await ctx.db
          .query('equityVestingTranches')
          .withIndex('by_householdId_grantId_vestDate', (q) =>
            q
              .eq('householdId', householdId)
              .eq('grantId', args.grantId)
              .eq('vestDate', tranche.vestDate),
          )
          .unique()

        if (existingTranche) {
          await ctx.db.patch('equityVestingTranches', existingTranche._id, {
            shares: tranche.shares,
            status: tranche.status,
            fmvAtVest: tranche.fmvAtVest ?? existingTranche.fmvAtVest,
            currency: tranche.currency ?? existingTranche.currency,
            taxWithheldShares:
              tranche.taxWithheldShares ?? existingTranche.taxWithheldShares,
            taxWithheldAmount:
              tranche.taxWithheldAmount ?? existingTranche.taxWithheldAmount,
            netSharesDelivered:
              tranche.netSharesDelivered ?? existingTranche.netSharesDelivered,
            section102ReleaseDate:
              tranche.section102ReleaseDate ??
              existingTranche.section102ReleaseDate,
            updatedAt: now,
          })
        } else {
          await ctx.db.insert('equityVestingTranches', {
            householdId,
            grantDocId,
            grantId: args.grantId,
            vestDate: tranche.vestDate,
            shares: tranche.shares,
            status: tranche.status,
            fmvAtVest: tranche.fmvAtVest,
            currency: tranche.currency,
            taxWithheldShares: tranche.taxWithheldShares,
            taxWithheldAmount: tranche.taxWithheldAmount,
            netSharesDelivered: tranche.netSharesDelivered,
            section102ReleaseDate: tranche.section102ReleaseDate,
            updatedAt: now,
          })
        }
      }
    }

    return grantDocId
  },
})

export const saveIbkrConnection = mutation({
  args: {
    label: v.string(),
    flexQueryId: v.string(),
    flexToken: v.string(),
    enabled: v.optional(v.boolean()),
  },
  returns: v.id('ibkrConnections'),
  handler: async (ctx, args) => {
    const userId = await requireAuthUser(ctx)
    const householdId = await ensureHouseholdForUser(ctx, userId)
    const now = Date.now()

    const existing = await ctx.db
      .query('ibkrConnections')
      .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
      .first()

    if (existing) {
      await ctx.db.patch('ibkrConnections', existing._id, {
        label: args.label.trim(),
        flexQueryId: args.flexQueryId.trim(),
        flexToken: args.flexToken.trim(),
        enabled: args.enabled ?? true,
        updatedAt: now,
      })
      return existing._id
    }

    return await ctx.db.insert('ibkrConnections', {
      householdId,
      label: args.label.trim(),
      flexQueryId: args.flexQueryId.trim(),
      flexToken: args.flexToken.trim(),
      enabled: args.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    })
  },
})

export const getIbkrConnection = query({
  args: {},
  returns: v.union(
    v.object({
      _id: v.id('ibkrConnections'),
      label: v.string(),
      flexQueryId: v.string(),
      hasToken: v.boolean(),
      enabled: v.boolean(),
      lastSyncAt: v.optional(v.number()),
      lastSyncStatus: v.optional(
        v.union(v.literal('ok'), v.literal('error'), v.literal('running')),
      ),
      lastError: v.optional(v.string()),
    }),
    v.null(),
  ),
  handler: async (ctx) => {
    const userId = await requireAuthUser(ctx)
    const householdId = await getHouseholdIdForUser(ctx, userId)
    if (!householdId) return null

    const conn = await ctx.db
      .query('ibkrConnections')
      .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
      .first()
    if (!conn) return null

    return {
      _id: conn._id,
      label: conn.label,
      flexQueryId: conn.flexQueryId,
      hasToken: conn.flexToken.length > 0,
      enabled: conn.enabled,
      lastSyncAt: conn.lastSyncAt,
      lastSyncStatus: conn.lastSyncStatus,
      lastError: conn.lastError,
    }
  },
})

export const getPortfolioOverview = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireAuthUser(ctx)
    const householdId = await getHouseholdIdForUser(ctx, userId)
    if (!householdId) {
      return {
        brokerageAccounts: [],
        cashBalances: [],
        positions: [],
        fxRates: [],
        equityGrants: [],
        equitySummary: {
          vestedUnsoldShares: 0,
          unvestedSharesExcludedFromWealth: 0,
        },
        recentBatches: [],
      }
    }

    const [
      brokerageAccounts,
      cashBalances,
      positions,
      householdFxRates,
      globalFxRates,
      grants,
      tranches,
      recentBatches,
    ] = await Promise.all([
      ctx.db
        .query('normalizedBrokerageAccounts')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(50),
      ctx.db
        .query('normalizedCashBalances')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(100),
      ctx.db
        .query('normalizedPositions')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(200),
      ctx.db
        .query('fxRateSnapshots')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(100),
      ctx.db
        .query('fxRateSnapshots')
        .withIndex('by_householdId', (q) => q.eq('householdId', undefined))
        .take(100),
      ctx.db
        .query('equityGrants')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(100),
      ctx.db
        .query('equityVestingTranches')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .take(500),
      ctx.db
        .query('rawIngestionBatches')
        .withIndex('by_householdId_receivedAt', (q) =>
          q.eq('householdId', householdId),
        )
        .order('desc')
        .take(25),
    ])

    const fxRates = [...householdFxRates, ...globalFxRates]

    const tranchesByGrantId = new Map<string, typeof tranches>()
    for (const tranche of tranches) {
      const list = tranchesByGrantId.get(tranche.grantId) ?? []
      list.push(tranche)
      tranchesByGrantId.set(tranche.grantId, list)
    }

    let vestedUnsoldShares = 0
    let unvestedSharesExcludedFromWealth = 0

    const equityGrants = grants.map((grant) => {
      const heldVested = Math.max(0, grant.vestedShares - grant.soldShares)
      vestedUnsoldShares += heldVested
      unvestedSharesExcludedFromWealth += grant.unvestedShares
      return {
        ...grant,
        heldVestedShares: heldVested,
        tranches: tranchesByGrantId.get(grant.grantId) ?? [],
      }
    })

    return {
      brokerageAccounts,
      cashBalances,
      positions,
      fxRates,
      equityGrants,
      equitySummary: {
        vestedUnsoldShares,
        unvestedSharesExcludedFromWealth,
      },
      recentBatches: recentBatches.map((b) => ({
        _id: b._id,
        batchId: b.batchId,
        payloadKind: b.payloadKind ?? 'bank',
        transport: b.transport ?? 'companion',
        provider: b.source.provider,
        receivedAt: b.receivedAt,
        reconciliationStatus: b.reconciliationStatus ?? 'pending',
        accountCount: b.accountCount,
        transactionCount: b.transactionCount,
      })),
    }
  },
})
