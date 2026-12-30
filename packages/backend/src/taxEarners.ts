import crypto from 'node:crypto'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  calculateIsraeliIncomeTax,
  getIsraelTaxTable,
  israeliCreditPointsProfileSchema,
} from '@famfin/shared'
import { and, asc, desc, eq, ne } from 'drizzle-orm'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import { planningProfile, taxEarners } from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import { DEFAULT_PLANNING_PROFILE } from './wealthTax.ts'
import type {
  IsraeliIncomeTaxResult,
  NormalizedCreditPointsProfile,
} from '@famfin/shared'
import type { BackendDrizzleDb } from './db.ts'

export interface TaxEarnerSummaryDto {
  tax: IsraeliIncomeTaxResult
  monthlyGrossIls: number
  pensionEmployeeMonthlyIls: number
  pensionEmployerMonthlyIls: number
  pensionEmployeeAnnualIls: number
  pensionEmployerAnnualIls: number
  hishtalmutCapMonthlyIls: number
  hishtalmutRecognizedBaseMonthlyIls: number
  hishtalmutCapUtilizationPct: number
  aboveHishtalmutCap: boolean
  hishtalmutEmployeeMonthlyIls: number
  hishtalmutEmployerMonthlyIls: number
  hishtalmutEmployeeAnnualIls: number
  hishtalmutEmployerAnnualIls: number
  monthlySocialSavingsIls: number
  annualSocialSavingsIls: number
  estimatedNetTakeHomeMonthlyIls: number
  estimatedNetTakeHomeAnnualIls: number
  totalCompensationMonthlyIls: number
  totalCompensationAnnualIls: number
}

export interface TaxEarnerDto {
  id: string
  label: string
  isPrimary: boolean
  annualGrossSalaryIls: number
  taxCreditPoints: number
  creditProfile: NormalizedCreditPointsProfile | null
  pensionEmployeePct: number
  pensionEmployerPct: number
  hishtalmutEmployeePct: number
  hishtalmutEmployerPct: number
  ytdGrossIls: number | null
  lastPayslipMonth: string | null
  taxYear: number
  createdAt: number
  updatedAt: number
  summary: TaxEarnerSummaryDto
}

export interface UpsertTaxEarnerInput {
  id?: string
  label: string
  isPrimary?: boolean
  annualGrossSalaryIls: number
  taxCreditPoints?: number
  creditProfile?: NormalizedCreditPointsProfile | null
  pensionEmployeePct?: number
  pensionEmployerPct?: number
  hishtalmutEmployeePct?: number
  hishtalmutEmployerPct?: number
  ytdGrossIls?: number | null
  lastPayslipMonth?: string | null
  taxYear?: number
}

export interface DeleteTaxEarnerInput {
  id: string
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function parseCreditProfileJson(
  raw: string | null | undefined,
): NormalizedCreditPointsProfile | null {
  if (!raw) return null
  try {
    const parsed = israeliCreditPointsProfileSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function computeTaxEarnerSummary(params: {
  annualGrossSalaryIls: number
  taxCreditPoints: number
  pensionEmployeePct: number
  pensionEmployerPct: number
  hishtalmutEmployeePct: number
  hishtalmutEmployerPct: number
  taxYear: number
}): TaxEarnerSummaryDto {
  const table = getIsraelTaxTable(params.taxYear)
  const annualGross = Math.max(0, params.annualGrossSalaryIls)
  const monthlyGross = annualGross / 12

  const tax = calculateIsraeliIncomeTax({
    taxYear: table.taxYear,
    annualGrossIls: annualGross,
    creditPoints: params.taxCreditPoints,
  })

  const pensionEmployeeMonthly = monthlyGross * (params.pensionEmployeePct / 100)
  const pensionEmployerMonthly = monthlyGross * (params.pensionEmployerPct / 100)

  const hishtalmutCap = table.recognizedCaps.kerenHishtalmutMonthlyCapIls
  const hishtalmutBase = Math.min(monthlyGross, hishtalmutCap)
  const hishtalmutCapUtilizationPct =
    hishtalmutCap > 0 ? Math.min(100, (monthlyGross / hishtalmutCap) * 100) : 0

  const hishtalmutEmployeeMonthly =
    hishtalmutBase * (params.hishtalmutEmployeePct / 100)
  const hishtalmutEmployerMonthly =
    hishtalmutBase * (params.hishtalmutEmployerPct / 100)

  const monthlySocialSavings =
    pensionEmployeeMonthly +
    pensionEmployerMonthly +
    hishtalmutEmployeeMonthly +
    hishtalmutEmployerMonthly

  const estimatedNetTakeHomeMonthly = Math.max(
    0,
    tax.netMonthlyIls - pensionEmployeeMonthly - hishtalmutEmployeeMonthly,
  )
  const totalCompensationMonthly =
    monthlyGross + pensionEmployerMonthly + hishtalmutEmployerMonthly

  return {
    tax,
    monthlyGrossIls: round2(monthlyGross),
    pensionEmployeeMonthlyIls: round2(pensionEmployeeMonthly),
    pensionEmployerMonthlyIls: round2(pensionEmployerMonthly),
    pensionEmployeeAnnualIls: round2(pensionEmployeeMonthly * 12),
    pensionEmployerAnnualIls: round2(pensionEmployerMonthly * 12),
    hishtalmutCapMonthlyIls: hishtalmutCap,
    hishtalmutRecognizedBaseMonthlyIls: round2(hishtalmutBase),
    hishtalmutCapUtilizationPct: round2(hishtalmutCapUtilizationPct),
    aboveHishtalmutCap: monthlyGross > hishtalmutCap,
    hishtalmutEmployeeMonthlyIls: round2(hishtalmutEmployeeMonthly),
    hishtalmutEmployerMonthlyIls: round2(hishtalmutEmployerMonthly),
    hishtalmutEmployeeAnnualIls: round2(hishtalmutEmployeeMonthly * 12),
    hishtalmutEmployerAnnualIls: round2(hishtalmutEmployerMonthly * 12),
    monthlySocialSavingsIls: round2(monthlySocialSavings),
    annualSocialSavingsIls: round2(monthlySocialSavings * 12),
    estimatedNetTakeHomeMonthlyIls: round2(estimatedNetTakeHomeMonthly),
    estimatedNetTakeHomeAnnualIls: round2(estimatedNetTakeHomeMonthly * 12),
    totalCompensationMonthlyIls: round2(totalCompensationMonthly),
    totalCompensationAnnualIls: round2(totalCompensationMonthly * 12),
  }
}

function toTaxEarnerDto(row: typeof taxEarners.$inferSelect): TaxEarnerDto {
  const annualGrossSalaryIls = fromMinorUnits(row.annualGrossSalaryMinor)
  const summary = computeTaxEarnerSummary({
    annualGrossSalaryIls,
    taxCreditPoints: row.taxCreditPoints,
    pensionEmployeePct: row.pensionEmployeePct,
    pensionEmployerPct: row.pensionEmployerPct,
    hishtalmutEmployeePct: row.hishtalmutEmployeePct,
    hishtalmutEmployerPct: row.hishtalmutEmployerPct,
    taxYear: row.taxYear,
  })

  return {
    id: row.id,
    label: row.label,
    isPrimary: row.isPrimary,
    annualGrossSalaryIls,
    taxCreditPoints: row.taxCreditPoints,
    creditProfile: parseCreditProfileJson(row.creditProfileJson),
    pensionEmployeePct: row.pensionEmployeePct,
    pensionEmployerPct: row.pensionEmployerPct,
    hishtalmutEmployeePct: row.hishtalmutEmployeePct,
    hishtalmutEmployerPct: row.hishtalmutEmployerPct,
    ytdGrossIls: fromOptionalMinorUnits(row.ytdGrossMinor) ?? null,
    lastPayslipMonth: row.lastPayslipMonth ?? null,
    taxYear: row.taxYear,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    summary,
  }
}

function syncPrimaryToPlanningProfile(
  db: BackendDrizzleDb,
  householdId: string,
  primary: {
    annualGrossSalaryMinor: number
    taxCreditPoints: number
    taxYear: number
  },
  now: number,
) {
  const existing = db
    .select()
    .from(planningProfile)
    .where(eq(planningProfile.householdId, householdId))
    .get()

  if (existing) {
    db.update(planningProfile)
      .set({
        annualGrossSalaryMinor: primary.annualGrossSalaryMinor,
        taxCreditPoints: primary.taxCreditPoints,
        taxYear: primary.taxYear,
        updatedAt: now,
      })
      .where(eq(planningProfile.householdId, householdId))
      .run()
  } else {
    db.insert(planningProfile)
      .values({
        householdId,
        marginalTaxRatePct: DEFAULT_PLANNING_PROFILE.marginalTaxRatePct,
        includeSurtax: DEFAULT_PLANNING_PROFILE.includeSurtax,
        capitalGainsTaxRatePct: DEFAULT_PLANNING_PROFILE.capitalGainsTaxRatePct,
        gemelEffectiveTaxRatePct:
          DEFAULT_PLANNING_PROFILE.gemelEffectiveTaxRatePct,
        currentMonthlyRentMinor: null,
        annualGrossSalaryMinor: primary.annualGrossSalaryMinor,
        taxCreditPoints: primary.taxCreditPoints,
        taxYear: primary.taxYear,
        updatedAt: now,
      })
      .run()
  }
}

export const listTaxEarners = defineQuery((ctx) => {
  const rows = ctx.db
    .select()
    .from(taxEarners)
    .where(eq(taxEarners.householdId, ctx.householdId))
    .orderBy(desc(taxEarners.isPrimary), asc(taxEarners.createdAt))
    .all()

  return rows.map(toTaxEarnerDto)
})

export const upsertTaxEarner = defineMutation(
  (ctx, input: UpsertTaxEarnerInput) => {
    const now = Date.now()
    const existingRows = ctx.db
      .select()
      .from(taxEarners)
      .where(eq(taxEarners.householdId, ctx.householdId))
      .all()

    const existing = input.id
      ? existingRows.find((r) => r.id === input.id)
      : undefined

    const id = existing?.id ?? input.id ?? crypto.randomUUID()
    const label = input.label.trim() || 'מפרנס ראשי'
    const annualGrossSalaryMinor = Math.max(
      0,
      toMinorUnits(input.annualGrossSalaryIls),
    )
    const taxCreditPoints = clamp(
      input.taxCreditPoints ?? existing?.taxCreditPoints ?? 2.25,
      0,
      30,
    )
    const creditProfileJson =
      input.creditProfile !== undefined
        ? input.creditProfile === null
          ? null
          : JSON.stringify(
              israeliCreditPointsProfileSchema.parse(input.creditProfile),
            )
        : (existing?.creditProfileJson ?? null)
    const pensionEmployeePct = clamp(
      input.pensionEmployeePct ?? existing?.pensionEmployeePct ?? 6,
      0,
      25,
    )
    const pensionEmployerPct = clamp(
      input.pensionEmployerPct ?? existing?.pensionEmployerPct ?? 6.5,
      0,
      25,
    )
    const hishtalmutEmployeePct = clamp(
      input.hishtalmutEmployeePct ?? existing?.hishtalmutEmployeePct ?? 2.5,
      0,
      15,
    )
    const hishtalmutEmployerPct = clamp(
      input.hishtalmutEmployerPct ?? existing?.hishtalmutEmployerPct ?? 7.5,
      0,
      15,
    )
    const ytdGrossMinor =
      input.ytdGrossIls !== undefined
        ? input.ytdGrossIls === null
          ? null
          : Math.max(0, toOptionalMinorUnits(input.ytdGrossIls) ?? 0)
        : (existing?.ytdGrossMinor ?? null)
    const lastPayslipMonth =
      input.lastPayslipMonth !== undefined
        ? input.lastPayslipMonth
        : (existing?.lastPayslipMonth ?? null)
    const taxYear = getIsraelTaxTable(
      input.taxYear ?? existing?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR,
    ).taxYear

    const isFirstEarner = existingRows.length === 0
    const isPrimary =
      input.isPrimary !== undefined
        ? input.isPrimary
        : (existing?.isPrimary ?? isFirstEarner)

    if (isPrimary) {
      ctx.db
        .update(taxEarners)
        .set({ isPrimary: false, updatedAt: now })
        .where(
          and(
            eq(taxEarners.householdId, ctx.householdId),
            ne(taxEarners.id, id),
          ),
        )
        .run()
    }

    if (existing) {
      ctx.db
        .update(taxEarners)
        .set({
          label,
          isPrimary,
          annualGrossSalaryMinor,
          taxCreditPoints,
          creditProfileJson,
          pensionEmployeePct,
          pensionEmployerPct,
          hishtalmutEmployeePct,
          hishtalmutEmployerPct,
          ytdGrossMinor,
          lastPayslipMonth,
          taxYear,
          updatedAt: now,
        })
        .where(
          and(
            eq(taxEarners.id, id),
            eq(taxEarners.householdId, ctx.householdId),
          ),
        )
        .run()
    } else {
      ctx.db
        .insert(taxEarners)
        .values({
          id,
          householdId: ctx.householdId,
          label,
          isPrimary,
          annualGrossSalaryMinor,
          taxCreditPoints,
          creditProfileJson,
          pensionEmployeePct,
          pensionEmployerPct,
          hishtalmutEmployeePct,
          hishtalmutEmployerPct,
          ytdGrossMinor,
          lastPayslipMonth,
          taxYear,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }

    if (isPrimary) {
      syncPrimaryToPlanningProfile(
        ctx.db,
        ctx.householdId,
        { annualGrossSalaryMinor, taxCreditPoints, taxYear },
        now,
      )
    }

    const saved = ctx.db
      .select()
      .from(taxEarners)
      .where(eq(taxEarners.id, id))
      .get()!

    return toTaxEarnerDto(saved)
  },
  { domain: 'planning' },
)

export const deleteTaxEarner = defineMutation(
  (ctx, input: DeleteTaxEarnerInput) => {
    const now = Date.now()
    const existing = ctx.db
      .select()
      .from(taxEarners)
      .where(
        and(
          eq(taxEarners.id, input.id),
          eq(taxEarners.householdId, ctx.householdId),
        ),
      )
      .get()

    if (!existing) {
      return { deleted: false }
    }

    ctx.db
      .delete(taxEarners)
      .where(
        and(
          eq(taxEarners.id, input.id),
          eq(taxEarners.householdId, ctx.householdId),
        ),
      )
      .run()

    if (existing.isPrimary) {
      const nextPrimary = ctx.db
        .select()
        .from(taxEarners)
        .where(eq(taxEarners.householdId, ctx.householdId))
        .orderBy(asc(taxEarners.createdAt))
        .get()

      if (nextPrimary) {
        ctx.db
          .update(taxEarners)
          .set({ isPrimary: true, updatedAt: now })
          .where(eq(taxEarners.id, nextPrimary.id))
          .run()

        syncPrimaryToPlanningProfile(
          ctx.db,
          ctx.householdId,
          {
            annualGrossSalaryMinor: nextPrimary.annualGrossSalaryMinor,
            taxCreditPoints: nextPrimary.taxCreditPoints,
            taxYear: nextPrimary.taxYear,
          },
          now,
        )
      }
    }

    return { deleted: true }
  },
  { domain: 'planning' },
)
