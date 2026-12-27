import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RETRY_COOLDOWN_MS,
  DEFAULT_SCHEDULE_CONFIG,
  computeMostRecentSlotAt,
  computeNextScheduledAt,
  isSyncDue,
  normalizeScheduleConfig,
} from './scheduleLogic.ts'
import type { ScheduleConfig } from './scheduleLogic.ts'

function localMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0,
): number {
  return new Date(year, month - 1, day, hour, minute, second, 0).getTime()
}

const enabledAt8: ScheduleConfig = {
  enabled: true,
  hour: 8,
  minute: 0,
  openAtLogin: false,
}

describe('normalizeScheduleConfig', () => {
  it('returns defaults for null/undefined', () => {
    expect(normalizeScheduleConfig(null)).toEqual(DEFAULT_SCHEDULE_CONFIG)
    expect(normalizeScheduleConfig(undefined)).toEqual(DEFAULT_SCHEDULE_CONFIG)
  })

  it('clamps out-of-range hours and minutes', () => {
    expect(
      normalizeScheduleConfig({
        enabled: true,
        hour: 99,
        minute: -5,
        openAtLogin: true,
      }),
    ).toEqual({
      enabled: true,
      hour: 23,
      minute: 0,
      openAtLogin: true,
    })
  })
})

describe('computeNextScheduledAt', () => {
  it('returns today when before scheduled slot', () => {
    const now = localMs(2026, 6, 15, 7, 30)
    expect(computeNextScheduledAt(enabledAt8, now)).toBe(
      localMs(2026, 6, 15, 8, 0),
    )
  })

  it('returns tomorrow when exactly at scheduled slot', () => {
    const now = localMs(2026, 6, 15, 8, 0)
    expect(computeNextScheduledAt(enabledAt8, now)).toBe(
      localMs(2026, 6, 16, 8, 0),
    )
  })

  it('returns tomorrow when after scheduled slot', () => {
    const now = localMs(2026, 6, 15, 14, 45)
    expect(computeNextScheduledAt(enabledAt8, now)).toBe(
      localMs(2026, 6, 16, 8, 0),
    )
  })

  it('rolls over month boundary cleanly', () => {
    const now = localMs(2026, 6, 30, 9, 0)
    expect(computeNextScheduledAt(enabledAt8, now)).toBe(
      localMs(2026, 7, 1, 8, 0),
    )
  })
})

describe('computeMostRecentSlotAt', () => {
  it('returns yesterday slot when before today slot', () => {
    const now = localMs(2026, 6, 15, 7, 59)
    expect(computeMostRecentSlotAt(enabledAt8, now)).toBe(
      localMs(2026, 6, 14, 8, 0),
    )
  })

  it('returns today slot when at or after today slot', () => {
    expect(
      computeMostRecentSlotAt(enabledAt8, localMs(2026, 6, 15, 8, 0)),
    ).toBe(localMs(2026, 6, 15, 8, 0))
    expect(
      computeMostRecentSlotAt(enabledAt8, localMs(2026, 6, 15, 22, 15)),
    ).toBe(localMs(2026, 6, 15, 8, 0))
  })
})

describe('isSyncDue', () => {
  it('returns not due when disabled', () => {
    const result = isSyncDue({
      config: { ...enabledAt8, enabled: false },
      lastSuccessAt: null,
      lastAttemptAt: null,
      nowMs: localMs(2026, 6, 15, 9, 0),
    })
    expect(result).toEqual({ due: false, missedCatchUp: false })
  })

  it('returns not due before today slot when yesterday already succeeded', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 14, 8, 2),
      lastAttemptAt: localMs(2026, 6, 14, 8, 2),
      nowMs: localMs(2026, 6, 15, 7, 30),
    })
    expect(result).toEqual({ due: false, missedCatchUp: false })
  })

  it('returns due without missedCatchUp right after today slot when yesterday succeeded', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 14, 8, 2),
      lastAttemptAt: localMs(2026, 6, 14, 8, 2),
      nowMs: localMs(2026, 6, 15, 8, 5),
    })
    expect(result).toEqual({ due: true, missedCatchUp: false })
  })

  it('returns due with missedCatchUp when waking up hours after today slot', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 14, 8, 2),
      lastAttemptAt: localMs(2026, 6, 14, 8, 2),
      nowMs: localMs(2026, 6, 15, 11, 30),
    })
    expect(result).toEqual({ due: true, missedCatchUp: true })
  })

  it('returns due with missedCatchUp when 1 day was missed even before today slot', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 13, 8, 5),
      lastAttemptAt: localMs(2026, 6, 13, 8, 5),
      nowMs: localMs(2026, 6, 15, 7, 0),
    })
    expect(result).toEqual({ due: true, missedCatchUp: true })
  })

  it('returns due with missedCatchUp when 5 days were missed even right at today slot', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 10, 8, 5),
      lastAttemptAt: localMs(2026, 6, 10, 8, 5),
      nowMs: localMs(2026, 6, 15, 8, 2),
    })
    expect(result).toEqual({ due: true, missedCatchUp: true })
  })

  it('returns not due when already synced today', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: localMs(2026, 6, 15, 8, 3),
      lastAttemptAt: localMs(2026, 6, 15, 8, 3),
      nowMs: localMs(2026, 6, 15, 16, 0),
    })
    expect(result).toEqual({ due: false, missedCatchUp: false })
  })

  it('returns due without missedCatchUp on very first run (lastSuccessAt is null)', () => {
    const result = isSyncDue({
      config: enabledAt8,
      lastSuccessAt: null,
      lastAttemptAt: null,
      nowMs: localMs(2026, 6, 15, 14, 0),
    })
    expect(result).toEqual({ due: true, missedCatchUp: false })
  })

  it('respects retry cooldown backoff after a failed attempt', () => {
    const failedAt = localMs(2026, 6, 15, 8, 5)

    // 10 minutes after failure -> still inside 30-min cooldown
    expect(
      isSyncDue({
        config: enabledAt8,
        lastSuccessAt: localMs(2026, 6, 14, 8, 2),
        lastAttemptAt: failedAt,
        nowMs: failedAt + 10 * 60 * 1000,
      }),
    ).toEqual({ due: false, missedCatchUp: false })

    // 29 minutes after failure -> still inside cooldown
    expect(
      isSyncDue({
        config: enabledAt8,
        lastSuccessAt: localMs(2026, 6, 14, 8, 2),
        lastAttemptAt: failedAt,
        nowMs: failedAt + DEFAULT_RETRY_COOLDOWN_MS - 1000,
      }),
    ).toEqual({ due: false, missedCatchUp: false })

    // 30 minutes after failure -> eligible to retry (and now >15m past 08:00 slot)
    expect(
      isSyncDue({
        config: enabledAt8,
        lastSuccessAt: localMs(2026, 6, 14, 8, 2),
        lastAttemptAt: failedAt,
        nowMs: failedAt + DEFAULT_RETRY_COOLDOWN_MS,
      }),
    ).toEqual({ due: true, missedCatchUp: true })
  })
})
