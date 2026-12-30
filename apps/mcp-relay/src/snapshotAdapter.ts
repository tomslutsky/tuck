import {
  normalizeProviderCurrency,
  simulateMarginalTaxEvent,
} from '@famfin/shared'
import type { FamFinReadAdapter, SearchTransactionsFilter } from '@famfin/mcp/server'
import type { FamfinSnapshot, SnapshotTransaction } from '@famfin/shared'
import type { SnapshotStore } from './store.ts'

const NO_SNAPSHOT_MESSAGE =
  'No Tuck snapshot has been published to this relay yet. Open the Tuck desktop app and publish a read-only snapshot first.'

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function isoDatePrefix(value: string) {
  return value.slice(0, 10)
}

function filterTransactions(
  transactions: ReadonlyArray<SnapshotTransaction>,
  filter: SearchTransactionsFilter,
) {
  const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200)
  const includeOneOffs = filter.includeOneOffs ?? true
  const includeExcluded = filter.includeExcluded ?? false
  const searchNeedle = filter.search?.trim().toLowerCase()
  const categoryNeedle = filter.category?.trim().toLowerCase()

  const matched = transactions.filter((tx) => {
    if (!includeExcluded && tx.excluded) return false
    if (!includeOneOffs && tx.oneOff) return false
    if (filter.provider && tx.provider !== filter.provider) return false
    if (filter.status && tx.status !== filter.status) return false

    const txDate = isoDatePrefix(tx.date)
    if (filter.startDate && txDate < filter.startDate) return false
    if (filter.endDate && txDate > filter.endDate) return false

    if (searchNeedle && !tx.description.toLowerCase().includes(searchNeedle)) {
      return false
    }
    if (categoryNeedle && !tx.category.toLowerCase().includes(categoryNeedle)) {
      return false
    }

    const absAmount = Math.abs(tx.chargedAmount)
    if (filter.minAmount !== undefined && absAmount < filter.minAmount) {
      return false
    }
    if (filter.maxAmount !== undefined && absAmount > filter.maxAmount) {
      return false
    }

    return true
  })

  matched.sort((a, b) => {
    const byDate = b.date.localeCompare(a.date)
    if (byDate !== 0) return byDate
    return b.id.localeCompare(a.id)
  })

  const totalsByCurrency: Record<
    string,
    { net: number; outflows: number; inflows: number }
  > = {}
  for (const tx of matched) {
    const ccy = normalizeProviderCurrency(
      tx.chargedCurrency || tx.originalCurrency,
    )
    const bucket = (totalsByCurrency[ccy] ??= {
      net: 0,
      outflows: 0,
      inflows: 0,
    })
    bucket.net = round2(bucket.net + tx.chargedAmount)
    if (tx.chargedAmount < 0) {
      bucket.outflows = round2(bucket.outflows + -tx.chargedAmount)
    } else if (tx.chargedAmount > 0) {
      bucket.inflows = round2(bucket.inflows + tx.chargedAmount)
    }
  }

  const page = matched.slice(0, limit)
  return {
    matchedCount: matched.length,
    returnedCount: page.length,
    truncated: matched.length > page.length,
    totalsByCurrency,
    transactions: page,
  }
}

export function createSnapshotReadAdapter(
  store: SnapshotStore,
): FamFinReadAdapter {
  async function requireSnapshot(): Promise<FamfinSnapshot> {
    const snapshot = await store.get()
    if (!snapshot) {
      throw new Error(NO_SNAPSHOT_MESSAGE)
    }
    return snapshot
  }

  return {
    async getHouseholdOverview() {
      const snapshot = await requireSnapshot()
      return {
        ...snapshot.overview,
        snapshotGeneratedAt: snapshot.generatedAt,
      }
    },

    async getNetWealth(input) {
      const snapshot = await requireSnapshot()
      const hasDynamicArgs = Boolean(
        input?.asOfDate ||
          input?.usdIlsShockPct !== undefined ||
          input?.employerStockShockPct !== undefined,
      )
      if (!hasDynamicArgs) {
        return snapshot.netWealth
      }
      return {
        ...snapshot.netWealth,
        caveats: [
          ...snapshot.netWealth.caveats,
          'Cloud snapshot relay serves a precomputed read-only net-wealth snapshot and does not recompute dynamic date/FX/stock stress shocks. Use the Tuck desktop app for live stress tests.',
        ],
      }
    },

    async compareScenarios(input) {
      const snapshot = await requireSnapshot()
      const hasDynamicArgs = Boolean(
        input?.adHocScenario ||
          input?.asOfDate ||
          input?.horizonMonths !== undefined ||
          input?.annualRealReturnPct !== undefined ||
          input?.usdIlsShockPct !== undefined ||
          input?.employerStockShockPct !== undefined ||
          input?.includeFutureRsuVesting !== undefined ||
          input?.targetAmountIls !== undefined,
      )
      if (!hasDynamicArgs) {
        return snapshot.scenarios
      }
      return {
        ...snapshot.scenarios,
        caveats: [
          ...snapshot.scenarios.caveats,
          'Cloud snapshot relay serves the precomputed baseline and saved scenario comparison snapshot. Use the Tuck desktop app to evaluate ad-hoc scenarios or custom shock parameters.',
        ],
      }
    },

    async simulateIsraeliTax(input) {
      const snapshot = await store.get()
      const profile = snapshot?.netWealth.profile
      return simulateMarginalTaxEvent({
        taxYear: input?.taxYear ?? profile?.taxYear,
        baseAnnualGrossIls:
          input?.baseAnnualGrossIls ?? profile?.annualGrossSalaryIls ?? 0,
        creditPoints: input?.creditPoints ?? profile?.taxCreditPoints,
        ordinaryIncomeDeltaIls: input?.ordinaryIncomeDeltaIls ?? 0,
        capitalGainsDeltaIls: input?.capitalGainsDeltaIls ?? 0,
        capitalGainsBaseRatePct:
          input?.capitalGainsBaseRatePct ?? profile?.capitalGainsTaxRatePct,
      })
    },

    async getMonthlyCashFlow(month) {
      const snapshot = await requireSnapshot()
      const availableMonths = Object.keys(snapshot.monthlyCashflows).sort()
      if (availableMonths.length === 0) {
        return {
          available: false,
          message:
            'No monthly cashflow periods are included in the published snapshot.',
          availableMonths: [],
        }
      }

      const targetMonth = month ?? availableMonths[availableMonths.length - 1]
      const entry = snapshot.monthlyCashflows[targetMonth]
      if (entry === undefined) {
        return {
          available: false,
          requestedMonth: targetMonth,
          message: `Monthly cashflow for ${targetMonth} is not included in the published snapshot.`,
          availableMonths,
        }
      }
      return entry
    },

    async listAccounts() {
      const snapshot = await requireSnapshot()
      return snapshot.accounts
    },

    async listEarmarks() {
      const snapshot = await requireSnapshot()
      return snapshot.earmarks
    },

    async listCategoryRules() {
      const snapshot = await requireSnapshot()
      return snapshot.categoryRules
    },

    async listRecurringCharges() {
      const snapshot = await requireSnapshot()
      return (
        snapshot.recurringCharges ?? {
          summary: {
            activeCount: 0,
            monthlyTotalIls: 0,
            annualTotalIls: 0,
            priceIncreaseCount: 0,
          },
          items: [],
        }
      )
    },

    async getInvestmentsAndEquity() {
      const snapshot = await requireSnapshot()
      return snapshot.investmentsAndEquity
    },

    async getPensionOverview() {
      const snapshot = await requireSnapshot()
      return snapshot.pensionOverview
    },

    async searchTransactions(filter) {
      const snapshot = await requireSnapshot()
      return filterTransactions(snapshot.transactions, filter)
    },
  }
}
