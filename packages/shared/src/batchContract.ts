import { z } from 'zod'
import {
  brokerageIngestionPayloadSchema,
  equityIngestionPayloadSchema,
} from './investments.ts'
import { maslekaIngestionPayloadSchema } from './masleka.ts'
import { providerSlugSchema } from './provider.ts'
import { rawIngestionPayloadSchema } from './rawIngestion.ts'

export const FAMFIN_BATCH_SCHEMA_VERSION = 'famfin.batch/v1' as const

export const FAMFIN_BATCH_KINDS = [
  'bank/v1',
  'brokerage/v1',
  'equity/v1',
  'pension/v1',
  'market/v1',
] as const
export type FamfinBatchKind = (typeof FAMFIN_BATCH_KINDS)[number]

export const marketFxRateSchema = z.object({
  fromCurrency: z.string().trim().min(1).max(16),
  toCurrency: z.string().trim().min(1).max(16),
  rate: z.number().positive(),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
export type MarketFxRate = z.infer<typeof marketFxRateSchema>

export const marketSymbolPriceSchema = z.object({
  symbol: z.string().trim().min(1).max(64),
  price: z.number().positive(),
  currency: z.string().trim().min(1).max(16),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
export type MarketSymbolPrice = z.infer<typeof marketSymbolPriceSchema>

export const marketIngestionPayloadSchema = z.object({
  provider: providerSlugSchema,
  fxRates: z.array(marketFxRateSchema).default([]),
  symbolPrices: z.array(marketSymbolPriceSchema).default([]),
})
export type MarketIngestionPayload = z.infer<typeof marketIngestionPayloadSchema>

export const bankBatchSchema = z.object({
  schema: z.literal(FAMFIN_BATCH_SCHEMA_VERSION),
  kind: z.literal('bank/v1'),
  payload: rawIngestionPayloadSchema,
})

export const brokerageBatchSchema = z.object({
  schema: z.literal(FAMFIN_BATCH_SCHEMA_VERSION),
  kind: z.literal('brokerage/v1'),
  payload: brokerageIngestionPayloadSchema,
})

export const equityBatchSchema = z.object({
  schema: z.literal(FAMFIN_BATCH_SCHEMA_VERSION),
  kind: z.literal('equity/v1'),
  payload: equityIngestionPayloadSchema,
})

export const pensionBatchSchema = z.object({
  schema: z.literal(FAMFIN_BATCH_SCHEMA_VERSION),
  kind: z.literal('pension/v1'),
  payload: maslekaIngestionPayloadSchema,
})

export const marketBatchSchema = z.object({
  schema: z.literal(FAMFIN_BATCH_SCHEMA_VERSION),
  kind: z.literal('market/v1'),
  payload: marketIngestionPayloadSchema,
})

export const famfinBatchSchema = z.discriminatedUnion('kind', [
  bankBatchSchema,
  brokerageBatchSchema,
  equityBatchSchema,
  pensionBatchSchema,
  marketBatchSchema,
])

export type FamfinBatch = z.infer<typeof famfinBatchSchema>

export function parseFamfinBatch(input: unknown) {
  return famfinBatchSchema.parse(input)
}

export function getFamfinBatchJsonSchema() {
  return z.toJSONSchema(famfinBatchSchema)
}
