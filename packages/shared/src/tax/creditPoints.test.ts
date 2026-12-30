import { describe, expect, it } from 'vitest'
import {
  calculateIsraeliCreditPoints,
  getChildCreditPointsForAge,
} from './creditPoints.ts'

describe('calculateIsraeliCreditPoints', () => {
  it('calculates default Israeli resident base points (2.25)', () => {
    const res = calculateIsraeliCreditPoints({}, 2026)
    expect(res.totalPoints).toBe(2.25)
    expect(res.annualValueIls).toBe(6534)
    expect(res.monthlyValueIls).toBe(544.5)
    expect(res.breakdown).toHaveLength(1)
    expect(res.breakdown[0]?.points).toBe(2.25)
  })

  it('adds woman bonus (+0.5) and academic degree (+1.0)', () => {
    const res = calculateIsraeliCreditPoints(
      {
        isIsraeliResident: true,
        isWoman: true,
        hasAcademicDegree: true,
      },
      2026,
    )
    expect(res.totalPoints).toBe(3.75)
    expect(res.annualValueIls).toBe(10890)
    expect(res.monthlyValueIls).toBe(907.5)
  })

  it('applies exact 2025-2026 child credit point tiers by age in tax year', () => {
    expect(getChildCreditPointsForAge(-1)).toBe(0)
    expect(getChildCreditPointsForAge(0)).toBe(1.5)
    expect(getChildCreditPointsForAge(1)).toBe(4.5)
    expect(getChildCreditPointsForAge(2)).toBe(4.5)
    expect(getChildCreditPointsForAge(3)).toBe(3.5)
    expect(getChildCreditPointsForAge(4)).toBe(2.5)
    expect(getChildCreditPointsForAge(5)).toBe(2.5)
    expect(getChildCreditPointsForAge(6)).toBe(2.0)
    expect(getChildCreditPointsForAge(17)).toBe(2.0)
    expect(getChildCreditPointsForAge(18)).toBe(0.5)
    expect(getChildCreditPointsForAge(19)).toBe(0)

    const res = calculateIsraeliCreditPoints(
      {
        isIsraeliResident: true,
        children: [
          { birthYear: 2026, label: 'תינוק' }, // age 0 -> 1.5
          { birthYear: 2024, label: 'פעוט' }, // age 2 -> 4.5
          { birthYear: 2023, label: 'גן' }, // age 3 -> 3.5
          { birthYear: 2021, label: 'טרום חובה' }, // age 5 -> 2.5
          { birthYear: 2016, label: 'יסודי' }, // age 10 -> 2.0
          { birthYear: 2008, label: 'י״ב' }, // age 18 -> 0.5
        ],
      },
      2026,
    )
    // 2.25 + 1.5 + 4.5 + 3.5 + 2.5 + 2.0 + 0.5 = 16.75
    expect(res.totalPoints).toBe(16.75)
    expect(res.breakdown).toHaveLength(7)
    expect(res.breakdown[1]?.labelHe).toContain('תינוק')
    expect(res.breakdown[1]?.points).toBe(1.5)
  })

  it('includes reserve duty tier and manual adjustment, clamping minimum at 0', () => {
    const res = calculateIsraeliCreditPoints(
      {
        isIsraeliResident: true,
        reserveDutyPoints: 1.5,
        manualAdjustmentPoints: 0.75,
      },
      2026,
    )
    expect(res.totalPoints).toBe(4.5)

    const clamped = calculateIsraeliCreditPoints(
      {
        isIsraeliResident: false,
        manualAdjustmentPoints: -5,
      },
      2026,
    )
    expect(clamped.totalPoints).toBe(0)
    expect(clamped.annualValueIls).toBe(0)
  })
})
