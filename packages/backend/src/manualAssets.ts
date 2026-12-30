import { randomUUID } from 'node:crypto'
import { normalizeProviderCurrency } from '@famfin/shared'
import { and, asc, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { toIsraelDateKey } from './cashflow.ts'
import { convertToIls, loadFxAndSymbolQuotes } from './fx.ts'
import { fromMinorUnits, toMinorUnits } from './money.ts'
import { manualAssets } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'

export const MANUAL_ASSET_KINDS = [
  'real_estate',
  'vehicle',
  'other_asset',
  'mortgage',
  'loan',
  'other_liability',
] as const

export type ManualAssetKind = (typeof MANUAL_ASSET_KINDS)[number]

export const MANUAL_ASSET_SIDES = ['asset', 'liability'] as const

export type ManualAssetSide = (typeof MANUAL_ASSET_SIDES)[number]

export const manualAssetKindSchema = z.enum(MANUAL_ASSET_KINDS)
export const manualAssetSideSchema = z.enum(MANUAL_ASSET_SIDES)

export function inferManualAssetSide(kind: ManualAssetKind): ManualAssetSide {
  switch (kind) {
    case 'real_estate':
    case 'vehicle':
    case 'other_asset':
      return 'asset'
    case 'mortgage':
    case 'loan':
    case 'other_liability':
      return 'liability'
  }
}

export const upsertManualAssetInputSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(120),
    kind: manualAssetKindSchema,
    side: manualAssetSideSchema.optional(),
    amount: z.number().finite().positive(),
    currency: z.string().trim().min(3).max(8).default('ILS'),
    notes: z.string().trim().max(500).nullable().optional(),
    includeInNetWorth: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const expectedSide = inferManualAssetSide(data.kind)
    if (data.side !== undefined && data.side !== expectedSide) {
      ctx.addIssue({
        code: 'custom',
        path: ['side'],
        message: `Side "${data.side}" does not match kind "${data.kind}" (expected "${expectedSide}")`,
      })
    }
    if (toMinorUnits(data.amount) <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Amount must be greater than zero',
      })
    }
  })

export type UpsertManualAssetInput = z.input<
  typeof upsertManualAssetInputSchema
>

export interface ListManualAssetsInput {
  asOfDate?: string
}

export interface DeleteManualAssetInput {
  id: string
}

export interface ManualAssetRecordDto {
  id: string
  name: string
  kind: ManualAssetKind
  side: ManualAssetSide
  amount: number
  amountMinor: number
  currency: string
  notes: string | null
  includeInNetWorth: boolean
  updatedAt: number
  createdAt: number
}

export interface ManualAssetItemDto extends ManualAssetRecordDto {
  amountIls: number | null
  fxRate: number | null
  fxAsOfDate: string | null
}

export interface ManualAssetsSummaryDto {
  totalAssetsIls: number
  totalLiabilitiesIls: number
  netManualIls: number
  excludedCount: number
  missingCurrencies: Array<string>
}

export interface ManualAssetsListDto {
  items: Array<ManualAssetItemDto>
  summary: ManualAssetsSummaryDto
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

export const listManualAssets = defineQuery(
  (ctx, input?: ListManualAssetsInput) => {
    const asOfDate =
      input?.asOfDate ?? toIsraelDateKey(new Date().toISOString())
    const rows = ctx.db
      .select()
      .from(manualAssets)
      .where(eq(manualAssets.householdId, ctx.householdId))
      .orderBy(
        asc(manualAssets.side),
        desc(manualAssets.amountMinor),
        desc(manualAssets.updatedAt),
      )
      .all()

    const { fxRatesToIls } = loadFxAndSymbolQuotes(
      ctx.db,
      ctx.householdId,
      asOfDate,
    )

    const missingCurrencies = new Set<string>()
    let totalAssetsIls = 0
    let totalLiabilitiesIls = 0
    let excludedCount = 0

    const items: Array<ManualAssetItemDto> = rows.map((row) => {
      const currency = normalizeProviderCurrency(row.currency)
      const amount = fromMinorUnits(row.amountMinor)
      const fxEntry = fxRatesToIls[currency]
      const converted = convertToIls(
        amount,
        currency,
        fxRatesToIls,
        row.includeInNetWorth ? missingCurrencies : undefined,
      )
      const amountIls = converted !== null ? round2(converted) : null

      if (!row.includeInNetWorth) {
        excludedCount += 1
      } else if (converted !== null) {
        if (row.side === 'liability') {
          totalLiabilitiesIls += converted
        } else {
          totalAssetsIls += converted
        }
      }

      return {
        id: row.id,
        name: row.name,
        kind: row.kind as ManualAssetKind,
        side: row.side as ManualAssetSide,
        amount,
        amountMinor: row.amountMinor,
        currency,
        amountIls,
        fxRate: fxEntry?.rate ?? null,
        fxAsOfDate: fxEntry?.asOfDate ?? null,
        notes: row.notes ?? null,
        includeInNetWorth: row.includeInNetWorth,
        updatedAt: row.updatedAt,
        createdAt: row.createdAt,
      }
    })

    const roundedAssets = round2(totalAssetsIls)
    const roundedLiabilities = round2(totalLiabilitiesIls)

    return {
      items,
      summary: {
        totalAssetsIls: roundedAssets,
        totalLiabilitiesIls: roundedLiabilities,
        netManualIls: round2(totalAssetsIls - totalLiabilitiesIls),
        excludedCount,
        missingCurrencies: Array.from(missingCurrencies).sort(),
      },
    } satisfies ManualAssetsListDto
  },
)

export const upsertManualAsset = defineMutation(
  (ctx, input: UpsertManualAssetInput) => {
    const parsed = upsertManualAssetInputSchema.parse(input)
    const now = Date.now()
    const side = parsed.side ?? inferManualAssetSide(parsed.kind)
    const currency = normalizeProviderCurrency(parsed.currency)
    const amountMinor = toMinorUnits(parsed.amount)
    const notes =
      parsed.notes === undefined
        ? undefined
        : parsed.notes === null || parsed.notes.length === 0
          ? null
          : parsed.notes

    if (parsed.id) {
      const existing = ctx.db
        .select()
        .from(manualAssets)
        .where(
          and(
            eq(manualAssets.id, parsed.id),
            eq(manualAssets.householdId, ctx.householdId),
          ),
        )
        .get()

      if (!existing) {
        throw new Error(`Manual asset not found: ${parsed.id}`)
      }

      const nextNotes = notes === undefined ? existing.notes : notes
      const nextInclude =
        parsed.includeInNetWorth ?? existing.includeInNetWorth

      ctx.db
        .update(manualAssets)
        .set({
          name: parsed.name,
          kind: parsed.kind,
          side,
          amountMinor,
          currency,
          notes: nextNotes,
          includeInNetWorth: nextInclude,
          updatedAt: now,
        })
        .where(
          and(
            eq(manualAssets.id, existing.id),
            eq(manualAssets.householdId, ctx.householdId),
          ),
        )
        .run()

      return {
        id: existing.id,
        name: parsed.name,
        kind: parsed.kind,
        side,
        amount: fromMinorUnits(amountMinor),
        amountMinor,
        currency,
        notes: nextNotes ?? null,
        includeInNetWorth: nextInclude,
        updatedAt: now,
        createdAt: existing.createdAt,
      } satisfies ManualAssetRecordDto
    }

    const id = randomUUID()
    const includeInNetWorth = parsed.includeInNetWorth ?? true
    const finalNotes = notes ?? null

    ctx.db
      .insert(manualAssets)
      .values({
        id,
        householdId: ctx.householdId,
        name: parsed.name,
        kind: parsed.kind,
        side,
        amountMinor,
        currency,
        notes: finalNotes,
        includeInNetWorth,
        updatedAt: now,
        createdAt: now,
      })
      .run()

    return {
      id,
      name: parsed.name,
      kind: parsed.kind,
      side,
      amount: fromMinorUnits(amountMinor),
      amountMinor,
      currency,
      notes: finalNotes,
      includeInNetWorth,
      updatedAt: now,
      createdAt: now,
    } satisfies ManualAssetRecordDto
  },
  { domains: ['ledger', 'planning'] },
)

export const deleteManualAsset = defineMutation(
  (ctx, input: DeleteManualAssetInput) => {
    const id = z.string().min(1).parse(input.id)
    const result = ctx.db
      .delete(manualAssets)
      .where(
        and(
          eq(manualAssets.id, id),
          eq(manualAssets.householdId, ctx.householdId),
        ),
      )
      .run()

    return {
      id,
      deleted: result.changes > 0,
    }
  },
  { domains: ['ledger', 'planning'] },
)
