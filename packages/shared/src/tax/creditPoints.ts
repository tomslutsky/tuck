import { z } from 'zod'
import { DEFAULT_ISRAEL_TAX_YEAR, getIsraelTaxTable } from './israelTaxTables.ts'

export const creditPointsChildSchema = z.object({
  /** Calendar year of birth (e.g. 2023). Age in taxYear = taxYear - birthYear. */
  birthYear: z.number().int().min(1990).max(2100),
  /** Optional label for display (e.g. "ילד 1"). */
  label: z.string().max(40).optional(),
})

export const israeliCreditPointsProfileSchema = z.object({
  /** Israeli resident base (2.25 points). Defaults to true. */
  isIsraeliResident: z.boolean().default(true),
  /** Woman bonus (+0.5 points under Section 36a). Defaults to false. */
  isWoman: z.boolean().default(false),
  /** Children by birth year (2025–2026 Income Tax Ordinance rules). */
  children: z.array(creditPointsChildSchema).default([]),
  /** Eligible recent academic degree graduate (+1.0 point). */
  hasAcademicDegree: z.boolean().default(false),
  /** Active reserve duty (שירות מילואים פעיל) tier points: 0, 0.5, 1, 1.5, 2, etc. */
  reserveDutyPoints: z.number().min(0).max(10).default(0),
  /** Manual extra points adjustment (e.g. single parent, new immigrant, discharged soldier). */
  manualAdjustmentPoints: z.number().min(-10).max(20).default(0),
})

export type CreditPointsChild = z.infer<typeof creditPointsChildSchema>
export type IsraeliCreditPointsProfile = z.input<
  typeof israeliCreditPointsProfileSchema
>
export type NormalizedCreditPointsProfile = z.infer<
  typeof israeliCreditPointsProfileSchema
>

export interface CreditPointsBreakdownItem {
  labelHe: string
  points: number
}

export interface IsraeliCreditPointsResult {
  taxYear: number
  totalPoints: number
  annualValueIls: number
  monthlyValueIls: number
  pointAnnualValueIls: number
  pointMonthlyValueIls: number
  breakdown: Array<CreditPointsBreakdownItem>
}

export const RESERVE_DUTY_TIERS = [
  { points: 0, labelHe: 'ללא זכאות מילואים (0)' },
  { points: 0.5, labelHe: 'שירות מילואים פעיל — מדרגה בסיסית (+0.5)' },
  { points: 1, labelHe: 'שירות מילואים פעיל — מדרגה בינונית (+1.0)' },
  { points: 1.5, labelHe: 'שירות מילואים פעיל — מדרגה מוגדלת (+1.5)' },
  { points: 2, labelHe: 'שירות מילואים פעיל — מדרגה מרבית (+2.0)' },
] as const

function round2(n: number) {
  return Math.round(n * 100) / 100
}

/**
 * 2025–2026 Israeli Income Tax Ordinance child credit points by calendar age
 * (`taxYear - birthYear`):
 * - Age 0 (year of birth): 1.5 points
 * - Ages 1–2: 4.5 points
 * - Age 3: 3.5 points
 * - Ages 4–5: 2.5 points
 * - Ages 6–17: 2.0 points
 * - Age 18: 0.5 points
 * - Outside 0..18: 0 points
 */
export function getChildCreditPointsForAge(ageInTaxYear: number): number {
  if (ageInTaxYear < 0 || ageInTaxYear > 18) return 0
  if (ageInTaxYear === 0) return 1.5
  if (ageInTaxYear <= 2) return 4.5
  if (ageInTaxYear === 3) return 3.5
  if (ageInTaxYear <= 5) return 2.5
  if (ageInTaxYear <= 17) return 2.0
  return 0.5
}

export function calculateIsraeliCreditPoints(
  profile: IsraeliCreditPointsProfile,
  taxYear: number = DEFAULT_ISRAEL_TAX_YEAR,
): IsraeliCreditPointsResult {
  const normalized = israeliCreditPointsProfileSchema.parse(profile)
  const table = getIsraelTaxTable(taxYear)
  const breakdown: Array<CreditPointsBreakdownItem> = []

  if (normalized.isIsraeliResident) {
    breakdown.push({
      labelHe: 'תושב/ת ישראל (בסיס)',
      points: table.creditPoint.defaultResidentPoints,
    })
  }

  if (normalized.isWoman) {
    breakdown.push({
      labelHe: 'תוספת לאישה (סעיף 36א)',
      points: 0.5,
    })
  }

  normalized.children.forEach((child, index) => {
    const age = table.taxYear - child.birthYear
    const pts = getChildCreditPointsForAge(age)
    const childName = child.label?.trim() || `ילד/ה ${index + 1}`
    if (age < 0) {
      breakdown.push({
        labelHe: `${childName} (יליד/ת ${child.birthYear} — טרם נולד בשנת המס)`,
        points: 0,
      })
    } else if (age > 18) {
      breakdown.push({
        labelHe: `${childName} (גיל ${age}, יליד/ת ${child.birthYear} — מעל גיל 18)`,
        points: 0,
      })
    } else {
      breakdown.push({
        labelHe: `${childName} (גיל ${age}, יליד/ת ${child.birthYear})`,
        points: pts,
      })
    }
  })

  if (normalized.hasAcademicDegree) {
    breakdown.push({
      labelHe: 'תואר אקדמי (זכאות בוגר/ת)',
      points: 1.0,
    })
  }

  if (normalized.reserveDutyPoints > 0) {
    breakdown.push({
      labelHe: 'שירות מילואים פעיל',
      points: round2(normalized.reserveDutyPoints),
    })
  }

  if (normalized.manualAdjustmentPoints !== 0) {
    breakdown.push({
      labelHe: 'התאמה ידנית נוספת',
      points: round2(normalized.manualAdjustmentPoints),
    })
  }

  const rawTotal = breakdown.reduce((sum, item) => sum + item.points, 0)
  const totalPoints = round2(Math.max(0, rawTotal))
  const annualValueIls = round2(totalPoints * table.creditPoint.annualValueIls)
  const monthlyValueIls = round2(
    totalPoints * table.creditPoint.monthlyValueIls,
  )

  return {
    taxYear: table.taxYear,
    totalPoints,
    annualValueIls,
    monthlyValueIls,
    pointAnnualValueIls: table.creditPoint.annualValueIls,
    pointMonthlyValueIls: table.creditPoint.monthlyValueIls,
    breakdown,
  }
}
