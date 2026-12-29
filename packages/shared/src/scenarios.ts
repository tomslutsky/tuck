import { z } from 'zod'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export const scenarioMonthlyAdjustmentSchema = z.object({
  label: z.string().trim().min(1).max(80),
  /** Positive = more cash/savings per month; negative = additional monthly cost. */
  monthlyDeltaIls: z.number().min(-1_000_000).max(1_000_000),
  startMonth: z.string().regex(MONTH_KEY_RE),
  endMonth: z.string().regex(MONTH_KEY_RE).optional(),
})

export const scenarioOneOffEventSchema = z.object({
  label: z.string().trim().min(1).max(80),
  /** Negative = outflow, positive = inflow. */
  amountIls: z.number().min(-50_000_000).max(50_000_000),
  date: z.string().regex(ISO_DATE_RE),
})

export const scenarioParamsSchema = z.object({
  version: z.literal(1).default(1),
  /** Explicit monthly rent change vs baseline (positive = paying MORE rent). */
  monthlyRentDeltaIls: z.number().min(-500_000).max(500_000).optional(),
  /** Optional absolute listing monthly rent (e.g. 8500). */
  targetRentIls: z.number().min(0).max(500_000).optional(),
  /** Optional baseline rent override when targetRentIls is used. */
  currentRentIls: z.number().min(0).max(500_000).optional(),
  /** Monthly average arnona change vs baseline (positive = paying MORE arnona). */
  monthlyArnonaDeltaIls: z.number().min(-100_000).max(100_000).optional(),
  /** Optional absolute monthly arnona for display. */
  targetArnonaMonthlyIls: z.number().min(0).max(100_000).optional(),
  /** Move-in date (YYYY-MM-DD). */
  moveDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Permanently burned moving costs (movers, broker fee, painting). */
  oneOffMoveCostIls: z.number().min(0).max(10_000_000).default(0),
  /** Refundable deposit tied up for the new lease (reduces cash/spendable liquidity, not permanently burned). */
  newDepositIls: z.number().min(0).max(10_000_000).default(0),
  /** Date deposit leaves checking (defaults to moveDate; often earlier at lease signing). */
  newDepositDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Refund of previous apartment deposit returning to checking. */
  oldDepositRefundIls: z.number().min(0).max(10_000_000).default(0),
  /** Date previous deposit returns to checking (defaults to moveDate). */
  oldDepositRefundDate: z.string().regex(ISO_DATE_RE).optional(),
  /** Additional dated monthly adjustments (e.g. pause investing, childcare, 2nd salary). */
  monthlyAdjustments: z
    .array(scenarioMonthlyAdjustmentSchema)
    .max(20)
    .default([]),
  /** Additional dated one-off inflows or outflows. */
  oneOffEvents: z.array(scenarioOneOffEventSchema).max(20).default([]),
})

export type ScenarioParams = z.infer<typeof scenarioParamsSchema>
export type ScenarioParamsInput = z.input<typeof scenarioParamsSchema>

export interface CompareScenariosInput {
  asOfDate?: string
  horizonMonths?: number
  annualRealReturnPct?: number
  usdIlsShockPct?: number
  employerStockShockPct?: number
  includeFutureRsuVesting?: boolean
  targetAmountIls?: number
  adHocScenario?: {
    name: string
    kind?: 'rental' | 'custom'
    params: ScenarioParamsInput
  }
}
