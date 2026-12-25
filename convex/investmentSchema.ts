import { v } from 'convex/values'
import {
  BROKERAGE_ACTIVITY_TYPES,
  EQUITY_GRANT_TYPES,
  EQUITY_TRANCHE_STATUSES,
  INGESTION_PAYLOAD_KINDS,
  INGESTION_TRANSPORTS,
  INVESTMENT_PROVIDERS,
  POSITION_RESTRICTION_STATUSES,
} from '../packages/shared/src/investments'

export const investmentProviderValidator = v.union(
  ...INVESTMENT_PROVIDERS.map((p) => v.literal(p)),
)

export const ingestionPayloadKindValidator = v.union(
  ...INGESTION_PAYLOAD_KINDS.map((k) => v.literal(k)),
)

export const ingestionTransportValidator = v.union(
  ...INGESTION_TRANSPORTS.map((t) => v.literal(t)),
)

export const investmentSourceMetadataValidator = v.object({
  collector: v.union(
    v.literal('ibkr-flex'),
    v.literal('schwab-eac'),
    v.literal('trustee-export'),
  ),
  collectorVersion: v.string(),
  provider: investmentProviderValidator,
  mode: v.union(v.literal('live'), v.literal('fixture')),
})

export const brokerageActivityTypeValidator = v.union(
  ...BROKERAGE_ACTIVITY_TYPES.map((t) => v.literal(t)),
)

export const positionRestrictionStatusValidator = v.union(
  ...POSITION_RESTRICTION_STATUSES.map((s) => v.literal(s)),
)

export const equityGrantTypeValidator = v.union(
  ...EQUITY_GRANT_TYPES.map((t) => v.literal(t)),
)

export const equityTrancheStatusValidator = v.union(
  ...EQUITY_TRANCHE_STATUSES.map((s) => v.literal(s)),
)

export const brokerageCashBalanceValidator = v.object({
  currency: v.string(),
  endingCash: v.number(),
  settledCash: v.optional(v.number()),
  accruedDividends: v.optional(v.number()),
  asOfDate: v.string(),
})

export const brokeragePositionValidator = v.object({
  symbol: v.string(),
  isin: v.optional(v.string()),
  assetCategory: v.optional(v.string()),
  description: v.optional(v.string()),
  currency: v.string(),
  quantity: v.number(),
  multiplier: v.optional(v.number()),
  markPrice: v.optional(v.number()),
  marketValue: v.number(),
  costBasis: v.optional(v.number()),
  unrealizedPnl: v.optional(v.number()),
  asOfDate: v.string(),
  restrictionStatus: v.optional(positionRestrictionStatusValidator),
})

export const brokerageActivityValidator = v.object({
  externalId: v.optional(v.string()),
  activityType: brokerageActivityTypeValidator,
  date: v.string(),
  settlementDate: v.optional(v.string()),
  symbol: v.optional(v.string()),
  quantity: v.optional(v.number()),
  price: v.optional(v.number()),
  amount: v.number(),
  currency: v.string(),
  fee: v.optional(v.number()),
  fxRateToBase: v.optional(v.number()),
  description: v.string(),
})

export const fxRateSnapshotValidator = v.object({
  fromCurrency: v.string(),
  toCurrency: v.string(),
  rate: v.number(),
  reportDate: v.string(),
})

export const brokerageAccountInputValidator = v.object({
  accountNumber: v.string(),
  baseCurrency: v.string(),
  navInBase: v.optional(v.number()),
  navDate: v.optional(v.string()),
  cashBalances: v.array(brokerageCashBalanceValidator),
  positions: v.array(brokeragePositionValidator),
  activities: v.array(brokerageActivityValidator),
})

export const brokeragePayloadValidator = v.object({
  provider: investmentProviderValidator,
  coverageStart: v.string(),
  coverageEnd: v.string(),
  fxRates: v.array(fxRateSnapshotValidator),
  accounts: v.array(brokerageAccountInputValidator),
})

export const equityGrantInputValidator = v.object({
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
})

export const equityVestingTrancheInputValidator = v.object({
  grantId: v.string(),
  vestDate: v.string(),
  shares: v.number(),
  status: equityTrancheStatusValidator,
  fmvAtVest: v.optional(v.number()),
  currency: v.optional(v.string()),
  taxWithheldShares: v.optional(v.number()),
  taxWithheldAmount: v.optional(v.number()),
  netSharesDelivered: v.optional(v.number()),
  section102ReleaseDate: v.optional(v.string()),
})

export const equityPayloadValidator = v.object({
  provider: v.union(v.literal('schwab'), v.literal('trustee')),
  coverageStart: v.string(),
  coverageEnd: v.string(),
  grants: v.array(equityGrantInputValidator),
  tranches: v.array(equityVestingTrancheInputValidator),
  activities: v.array(brokerageActivityValidator),
})
