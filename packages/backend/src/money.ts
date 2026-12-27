/**
 * Exact integer minor-unit conversion helpers (e.g. ILS agorot, USD cents).
 * Monetary values are stored as INTEGER minor units in SQLite to avoid
 * floating-point drift during aggregations and reconciliations.
 */
export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error(`Invalid monetary amount: ${String(amount)}`)
  }
  return Math.round(amount * 100)
}

export function toOptionalMinorUnits(
  amount: number | undefined | null,
): number | null {
  if (amount === undefined || amount === null) return null
  return toMinorUnits(amount)
}

export function fromMinorUnits(minor: number): number {
  return minor / 100
}

export function fromOptionalMinorUnits(
  minor: number | null | undefined,
): number | undefined {
  if (minor === null || minor === undefined) return undefined
  return minor / 100
}
