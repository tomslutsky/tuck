import crypto from 'node:crypto'
import {
  classifyPensionWealthBucket,
  maslekaIngestionPayloadSchema,
  parseMaslekaXml,
} from '@famfin/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq } from 'drizzle-orm'
import { toIsraelDateKey } from './cashflow.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import { pensionAccounts, rawIngestionBatches } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import type {
  MaslekaIngestionPayload,
  PensionProductType,
  PensionTrack,
  PensionWealthBucket,
} from '@famfin/shared'
import type { MutationCtx } from './server.ts'

export interface PensionAccountDto {
  id: string
  accountKey: string
  providerCode: string
  providerName: string
  productType: PensionProductType
  wealthBucket: PensionWealthBucket
  policyNumber: string
  planName: string
  status: 'active' | 'inactive'
  asOfDate: string
  joinDate?: string
  liquidityDate?: string
  balance: number
  currency: string
  feeDepositPct?: number
  feeAccumulationPct?: number
  ytdReturnPct?: number
  expectedMonthlyPension?: number
  expectedRetirementBalance?: number
  tracks: Array<PensionTrack>
  updatedAt: number
}

export interface PensionOverviewDto {
  accounts: Array<PensionAccountDto>
  totals: {
    accessible: number
    lockedMediumTerm: number
    retirement: number
    total: number
  }
  lastImportedAt?: number
  asOfDate?: string
}

export interface PersistPensionPayloadInput {
  payload: MaslekaIngestionPayload
  rawContent?: string
  transport?: string
}

export interface PersistPensionResult {
  status: 'ingested' | 'duplicate'
  batchId: string
  batchRowId: string
  inserted: number
  updated: number
  unchanged: number
  asOfDate: string
}

export interface UploadMaslekaResult {
  filesProcessed: number
  inserted: number
  updated: number
  unchanged: number
  asOfDate?: string
}

function persistPensionPayloadImpl(
  ctx: MutationCtx,
  input: PersistPensionPayloadInput,
) {
  const parsed = maslekaIngestionPayloadSchema.parse(input.payload)
  const now = Date.now()
  const provider = parsed.provider || 'masleka'
  const transport = input.transport ?? 'batch-import'
  const blob =
    input.rawContent !== undefined
      ? ctx.blobs.put(input.rawContent, 'xml')
      : ctx.blobs.put(JSON.stringify(parsed), 'json')
  const batchId = `${provider}:${blob.hash.slice(0, 16)}`

  const existingBatch = ctx.db
    .select({ id: rawIngestionBatches.id })
    .from(rawIngestionBatches)
    .where(
      and(
        eq(rawIngestionBatches.householdId, ctx.householdId),
        eq(rawIngestionBatches.batchId, batchId),
      ),
    )
    .get()

  let batchRowId: string
  if (existingBatch) {
    batchRowId = existingBatch.id
  } else {
    batchRowId = crypto.randomUUID()
    const scrapedAt = new Date(now).toISOString()
    ctx.db
      .insert(rawIngestionBatches)
      .values({
        id: batchRowId,
        householdId: ctx.householdId,
        batchId,
        payloadHash: blob.hash,
        payloadKind: 'pension',
        transport,
        rawBlobPath: blob.relativePath,
        receivedAt: now,
        provider,
        sourceJson: JSON.stringify({
          collector:
            input.rawContent !== undefined ? 'masleka-xml' : 'famfin-batch',
          collectorVersion: '1.0.0',
          provider,
          mode: 'live',
        }),
        coverageStartDate: parsed.asOfDate,
        coverageScrapedAt: scrapedAt,
        coverageJson: JSON.stringify({
          startDate: parsed.asOfDate,
          scrapedAt,
        }),
        accountCount: parsed.accounts.length,
        transactionCount: 0,
        reconciliationStatus: 'done',
        reconciledAt: now,
        reconcilerVersion: 1,
      })
      .run()
  }

  let inserted = 0
  let updated = 0
  let unchanged = 0

  for (const acc of parsed.accounts) {
    const existing = ctx.db
      .select()
      .from(pensionAccounts)
      .where(
        and(
          eq(pensionAccounts.householdId, ctx.householdId),
          eq(pensionAccounts.accountKey, acc.accountKey),
        ),
      )
      .get()

    const balanceMinor = toMinorUnits(acc.balance)
    const tracksJson = JSON.stringify(acc.tracks)
    const expPensionMinor = toOptionalMinorUnits(acc.expectedMonthlyPension)
    const expRetBalMinor = toOptionalMinorUnits(acc.expectedRetirementBalance)

    if (!existing) {
      ctx.db
        .insert(pensionAccounts)
        .values({
          id: crypto.randomUUID(),
          householdId: ctx.householdId,
          accountKey: acc.accountKey,
          providerCode: acc.providerCode,
          providerName: acc.providerName,
          productType: acc.productType,
          wealthBucket: acc.wealthBucket,
          policyNumber: acc.policyNumber,
          planName: acc.planName,
          status: acc.status,
          asOfDate: acc.asOfDate,
          joinDate: acc.joinDate ?? null,
          liquidityDate: acc.liquidityDate ?? null,
          balanceMinor,
          currency: acc.currency,
          feeDepositPct: acc.feeDepositPct ?? null,
          feeAccumulationPct: acc.feeAccumulationPct ?? null,
          ytdReturnPct: acc.ytdReturnPct ?? null,
          expectedMonthlyPensionMinor: expPensionMinor ?? null,
          expectedRetirementBalanceMinor: expRetBalMinor ?? null,
          tracksJson,
          lastBatchId: batchRowId,
          createdAt: now,
          updatedAt: now,
        })
        .run()
      inserted += 1
    } else if (existing.asOfDate > acc.asOfDate) {
      // Never overwrite a newer Masleka snapshot with an older export.
      unchanged += 1
    } else if (
      existing.asOfDate === acc.asOfDate &&
      existing.balanceMinor === balanceMinor &&
      existing.status === acc.status &&
      existing.tracksJson === tracksJson
    ) {
      unchanged += 1
    } else {
      ctx.db
        .update(pensionAccounts)
        .set({
          providerName: acc.providerName,
          productType: acc.productType,
          wealthBucket: acc.wealthBucket,
          planName: acc.planName,
          status: acc.status,
          asOfDate: acc.asOfDate,
          joinDate: acc.joinDate ?? existing.joinDate,
          liquidityDate: acc.liquidityDate ?? existing.liquidityDate,
          balanceMinor,
          feeDepositPct: acc.feeDepositPct ?? null,
          feeAccumulationPct: acc.feeAccumulationPct ?? null,
          ytdReturnPct: acc.ytdReturnPct ?? null,
          expectedMonthlyPensionMinor: expPensionMinor ?? null,
          expectedRetirementBalanceMinor: expRetBalMinor ?? null,
          tracksJson,
          lastBatchId: batchRowId,
          updatedAt: now,
        })
        .where(eq(pensionAccounts.id, existing.id))
        .run()
      updated += 1
    }
  }

  return {
    status: existingBatch ? ('duplicate' as const) : ('ingested' as const),
    batchId,
    batchRowId,
    inserted,
    updated,
    unchanged,
    asOfDate: parsed.asOfDate,
  }
}

export const persistPensionPayload = defineMutation(persistPensionPayloadImpl)

export const uploadMaslekaXmls = defineMutation(
  (
    ctx,
    input: { files: ReadonlyArray<{ name?: string; content: string }> },
  ) => {
    if (!input.files.length) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'לא נבחרו קובצי XML לייבוא.',
      })
    }

    const today = new Date().toISOString().slice(0, 10)

    const parsedFiles = input.files.map((file) => ({
      content: file.content,
      parsed: parseMaslekaXml(file.content, today),
    }))

    let inserted = 0
    let updated = 0
    let unchanged = 0
    let latestAsOfDate: string | undefined

    for (const { content, parsed } of parsedFiles) {
      const result = persistPensionPayloadImpl(ctx, {
        payload: parsed,
        rawContent: content,
        transport: 'file-upload',
      })
      inserted += result.inserted
      updated += result.updated
      unchanged += result.unchanged
      if (!latestAsOfDate || result.asOfDate > latestAsOfDate) {
        latestAsOfDate = result.asOfDate
      }
    }

    return {
      filesProcessed: parsedFiles.length,
      inserted,
      updated,
      unchanged,
      asOfDate: latestAsOfDate,
    }
  },
)

export const getPensionOverview = defineQuery((ctx) => {
  const today = toIsraelDateKey(new Date().toISOString())

  const rows = ctx.db
    .select()
    .from(pensionAccounts)
    .where(eq(pensionAccounts.householdId, ctx.householdId))
    .orderBy(desc(pensionAccounts.balanceMinor))
    .all()

  let accessible = 0
  let lockedMediumTerm = 0
  let retirement = 0
  let lastImportedAt: number | undefined
  let asOfDate: string | undefined

  const accounts: Array<PensionAccountDto> = rows.map((row) => {
    const productType = row.productType as PensionProductType
    const wealthBucket = classifyPensionWealthBucket(
      productType,
      row.liquidityDate ?? undefined,
      today,
    )
    const balance = fromMinorUnits(row.balanceMinor)
    if (wealthBucket === 'accessible') accessible += balance
    else if (wealthBucket === 'locked_medium_term') lockedMediumTerm += balance
    else retirement += balance

    if (!lastImportedAt || row.updatedAt > lastImportedAt) {
      lastImportedAt = row.updatedAt
    }
    if (!asOfDate || row.asOfDate > asOfDate) {
      asOfDate = row.asOfDate
    }

    let tracks: Array<PensionTrack> = []
    try {
      tracks = JSON.parse(row.tracksJson) as Array<PensionTrack>
    } catch {
      tracks = []
    }

    return {
      id: row.id,
      accountKey: row.accountKey,
      providerCode: row.providerCode,
      providerName: row.providerName,
      productType,
      wealthBucket,
      policyNumber: row.policyNumber,
      planName: row.planName,
      status: row.status === 'active' ? 'active' : 'inactive',
      asOfDate: row.asOfDate,
      joinDate: row.joinDate ?? undefined,
      liquidityDate: row.liquidityDate ?? undefined,
      balance,
      currency: row.currency,
      feeDepositPct: row.feeDepositPct ?? undefined,
      feeAccumulationPct: row.feeAccumulationPct ?? undefined,
      ytdReturnPct: row.ytdReturnPct ?? undefined,
      expectedMonthlyPension: fromOptionalMinorUnits(
        row.expectedMonthlyPensionMinor,
      ),
      expectedRetirementBalance: fromOptionalMinorUnits(
        row.expectedRetirementBalanceMinor,
      ),
      tracks,
      updatedAt: row.updatedAt,
    }
  })

  return {
    accounts,
    totals: {
      accessible: Math.round(accessible * 100) / 100,
      lockedMediumTerm: Math.round(lockedMediumTerm * 100) / 100,
      retirement: Math.round(retirement * 100) / 100,
      total: Math.round((accessible + lockedMediumTerm + retirement) * 100) / 100,
    },
    lastImportedAt,
    asOfDate,
  }
})
