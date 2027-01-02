import { describe, expect, it } from 'vitest'
import { forecastIncome } from './incomeForecast'

function payment(
  date: string,
  amountMinor: number,
  source = 'מעסיק א',
  account = 'checking-a',
) {
  return { date, amountMinor, source, account }
}

const regular = [
  payment('2026-08-09', 1_000_000),
  payment('2026-09-08', 1_015_000),
  payment('2026-10-11', 990_000),
]

const benefit = ['08', '09', '10', '11', '12'].map((month) =>
  payment(`2026-${month}-20`, 30_000, 'קצבת ילדים'),
)

describe('forecastIncome', () => {
  it('reports low confidence for empty history and isolated receipts', () => {
    const input = { month: '2026-11', asOf: '2026-11-01' }
    expect(forecastIncome({ ...input, entries: [] })).toEqual({
      expectedMinor: 0,
      actualMinor: 0,
      projectedMinor: 0,
      confidence: 'low',
      reasons: ['no_recurring_history'],
    })
    const result = forecastIncome({
      ...input,
      entries: [
        payment('2026-09-01', 6_000),
        payment('2026-10-08', 100_000, 'Refund'),
      ],
    })
    expect(result).toMatchObject({ expectedMinor: 0, confidence: 'low' })
    expect(result.reasons).toContain('irregular_receipts')
  })

  it('uses a median for stable amounts and tolerates shifting pay dates across the year boundary', () => {
    const result = forecastIncome({
      month: '2027-01',
      asOf: '2027-01-15',
      entries: [
        ...regular,
        payment('2026-11-04', 1_010_000),
        payment('2026-12-15', 995_000),
      ],
    })
    expect(result).toMatchObject({
      expectedMinor: 1_000_000,
      confidence: 'high',
    })
  })

  it('keeps concurrent salaries and identically named payers in separate accounts', () => {
    const household = [
      ...regular,
      ...regular.map((entry) => ({
        ...entry,
        source: 'מעסיק ב',
        amountMinor: 800_000,
      })),
      ...regular.map((entry) => ({
        ...entry,
        account: 'checking-b',
        amountMinor: 600_000,
      })),
      ...benefit,
    ]
    const input = { month: '2026-11', asOf: '2026-11-01' }
    const result = forecastIncome({ ...input, entries: household })
    expect(result).toMatchObject({
      expectedMinor: 2_430_000,
      confidence: 'high',
    })
    expect(
      forecastIncome({ ...input, entries: [...household].reverse() }),
    ).toEqual(result)
  })

  it('ignores a small anomalous payment and a large bonus when regular pay continues', () => {
    const result = forecastIncome({
      month: '2026-12',
      asOf: '2026-12-01',
      entries: [
        ...regular,
        payment('2026-09-29', 85_000),
        payment('2026-10-22', 2_200_000),
        payment('2026-11-09', 1_000_000),
      ],
    })
    expect(result).toMatchObject({ expectedMinor: 1_000_000 })
    expect(result.reasons).toContain('irregular_receipts')
  })

  it.each([95_000, 2_200_000])(
    'drops a stopped payer after an anomalous final deposit of %i',
    (amount) => {
      const result = forecastIncome({
        month: '2026-12',
        asOf: '2026-12-01',
        entries: [...regular, payment('2026-11-10', amount), ...benefit],
      })
      expect(result).toMatchObject({
        expectedMinor: 30_000,
        confidence: 'medium',
      })
      expect(result.reasons).toContain('missing_regular_payment')
    },
  )

  it('forecasts the new employer’s full salary and benefit following a partial first paycheck', () => {
    const result = forecastIncome({
      month: '2027-01',
      asOf: '2027-01-02',
      entries: [
        ...regular,
        payment('2026-10-28', 2_300_000),
        payment('2026-11-10', 300_000, 'מעסיק חדש'),
        payment('2026-12-09', 1_200_000, 'מעסיק חדש'),
        payment('2026-11-19', 15_000, 'One-off A'),
        payment('2026-12-15', 215_000, 'One-off B'),
        ...benefit,
      ],
    })
    expect(result).toMatchObject({
      expectedMinor: 1_230_000,
      confidence: 'medium',
    })
    expect(result.reasons).toContain('possible_payer_change')
    expect(JSON.stringify(result)).not.toMatch(/מעסיק|checking|One-off/)
  })

  it.each([
    ['2026-12-10', 5_000],
    ['2026-12-28', 1_000_000],
  ] as const)(
    'rejects an implausible replacement payer (%s, %i)',
    (date, amount) => {
      const result = forecastIncome({
        month: '2027-01',
        asOf: '2027-01-02',
        entries: [
          ...regular,
          payment('2026-11-10', 1_000, 'other'),
          payment(date, amount, 'other'),
          ...benefit,
        ],
      })
      expect(result.expectedMinor).toBe(30_000)
      expect(result.reasons).not.toContain('possible_payer_change')
    },
  )

  it('requires more evidence when a new payer appears alongside continuing pay', () => {
    const entries = [
      ...regular,
      payment('2026-11-10', 1_000_000),
      payment('2026-12-10', 1_000_000),
      payment('2026-11-10', 250_000, 'Second payer'),
      payment('2026-12-09', 1_000_000, 'Second payer'),
    ]
    expect(
      forecastIncome({ month: '2027-01', asOf: '2027-01-01', entries }),
    ).toMatchObject({
      expectedMinor: 1_000_000,
      confidence: 'medium',
    })
    const result = forecastIncome({
      month: '2027-02',
      asOf: '2027-02-01',
      entries: [
        ...entries,
        payment('2027-01-10', 1_000_000),
        payment('2027-01-09', 1_000_000, 'Second payer'),
      ],
    })
    expect(result).toMatchObject({
      expectedMinor: 2_000_000,
      confidence: 'medium',
    })
    expect(result.reasons).toContain('limited_history')
  })

  it('counts current receipts exactly once, preserves an unpaid benefit, and ignores future entries', () => {
    const asOf = '2026-11-10'
    const entries = [
      ...regular,
      ...benefit,
      payment(asOf, 1_250_000),
      payment(asOf, 75_000, 'One-off'),
      payment('2026-11-11', 5_000_000),
    ]
    const result = forecastIncome({ month: '2026-11', asOf, entries })
    expect(result).toMatchObject({
      actualMinor: 1_325_000,
      projectedMinor: 30_000,
      expectedMinor: 1_355_000,
    })
    expect(result).toEqual(
      forecastIncome({
        month: '2026-11',
        asOf,
        entries: entries.filter((entry) => entry.date <= asOf),
      }),
    )
  })

  it('keeps a partial current receipt as actual without assuming a second paycheck', () => {
    expect(
      forecastIncome({
        month: '2026-11',
        asOf: '2026-11-10',
        entries: [...regular, payment('2026-11-10', 230_000)],
      }),
    ).toMatchObject({
      expectedMinor: 230_000,
      actualMinor: 230_000,
      projectedMinor: 0,
    })
  })

  it('drops a missed payment after allowing time for shifts in the pay date', () => {
    const input = { month: '2026-11', entries: regular }
    expect(forecastIncome({ ...input, asOf: '2026-11-18' }).expectedMinor).toBe(
      1_000_000,
    )
    expect(forecastIncome({ ...input, asOf: '2026-11-19' })).toMatchObject({
      expectedMinor: 0,
      confidence: 'low',
      reasons: expect.arrayContaining(['missing_regular_payment']),
    })
  })

  it('returns recorded receipts for a closed target month', () => {
    const input = { month: '2026-11', entries: [...regular, ...benefit] }
    for (const asOf of ['2026-11-30', '2026-12-01']) {
      expect(forecastIncome({ ...input, asOf })).toEqual({
        expectedMinor: 30_000,
        actualMinor: 30_000,
        projectedMinor: 0,
        confidence: 'high',
        reasons: ['actual_receipts', 'month_closed'],
      })
    }
  })

  it('uses a partially observed month for a next-month forecast without using unobserved payments', () => {
    const input = {
      month: '2026-12',
      asOf: '2026-11-04',
      entries: [...regular, ...benefit, payment('2026-11-09', 2_000_000)],
    }
    expect(forecastIncome(input)).toMatchObject({
      expectedMinor: 1_030_000,
      actualMinor: 0,
      confidence: 'high',
    })
  })
})
