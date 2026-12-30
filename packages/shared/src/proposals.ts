import { z } from 'zod'
import { rawIngestionProviderSchema } from './rawIngestion.ts'

export const FAMFIN_PROPOSAL_KIND = 'famfin.proposal/v1' as const

const proposalBaseSchema = z.object({
  kind: z.literal(FAMFIN_PROPOSAL_KIND),
  proposalId: z.string().min(1),
  reason: z.string().min(1),
  summary: z.string(),
  warnings: z.array(z.string()).optional(),
})

// ---------------------------------------------------------------------------
// 1. Batch Transaction Updates
// ---------------------------------------------------------------------------

export const transactionHouseholdPatchSchema = z.object({
  oneOff: z.boolean().optional(),
  category: z.string().nullable().optional(),
  excluded: z.boolean().optional(),
  earmarkId: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
})

export type TransactionHouseholdPatch = z.infer<
  typeof transactionHouseholdPatchSchema
>

export const transactionProposalStateSchema = z.object({
  category: z.string(),
  categorySource: z.enum([
    'household',
    'rule',
    'heuristic',
    'provider',
    'uncategorized',
  ]),
  oneOff: z.boolean(),
  excluded: z.boolean(),
  earmarkId: z.string().nullable(),
  earmarkName: z.string().nullable(),
  notes: z.string().nullable(),
})

export type TransactionProposalState = z.infer<
  typeof transactionProposalStateSchema
>

export const transactionUpdateProposalItemSchema = z.object({
  transactionId: z.string().min(1),
  date: z.string(),
  description: z.string(),
  provider: rawIngestionProviderSchema,
  accountAlias: z.string(),
  chargedAmount: z.number(),
  chargedCurrency: z.string(),
  amountIls: z.number(),
  before: transactionProposalStateSchema,
  after: transactionProposalStateSchema,
  patch: transactionHouseholdPatchSchema,
})

export type TransactionUpdateProposalItem = z.infer<
  typeof transactionUpdateProposalItemSchema
>

export const batchUpdateTransactionsProposalSchema = proposalBaseSchema.extend({
  action: z.literal('batch_update_transactions'),
  totalAmountIls: z.number(),
  currencyTotals: z.record(z.string(), z.number()),
  itemCount: z.number().int().min(0),
  items: z.array(transactionUpdateProposalItemSchema),
})

export type BatchUpdateTransactionsProposal = z.infer<
  typeof batchUpdateTransactionsProposalSchema
>

// ---------------------------------------------------------------------------
// 2. Merchant Category Rules (Upsert / Delete)
// ---------------------------------------------------------------------------

export const ruleImpactSampleTransactionSchema = z.object({
  date: z.string(),
  description: z.string(),
  chargedAmount: z.number(),
  chargedCurrency: z.string(),
  currentCategory: z.string(),
})

export type RuleImpactSampleTransaction = z.infer<
  typeof ruleImpactSampleTransactionSchema
>

export const categoryRuleSnapshotSchema = z.object({
  id: z.string().min(1),
  matchKey: z.string().min(1),
  sampleDescription: z.string(),
  category: z.string(),
  excluded: z.boolean().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

export type CategoryRuleSnapshot = z.infer<typeof categoryRuleSnapshotSchema>

export const upsertCategoryRuleProposalSchema = proposalBaseSchema.extend({
  action: z.literal('upsert_category_rule'),
  mode: z.enum(['create', 'update']),
  matchKey: z.string().min(1),
  sampleDescription: z.string(),
  category: z.string().min(1),
  excluded: z.boolean(),
  previousCategory: z.string().nullable(),
  previousExcluded: z.boolean().nullable(),
  affectedCount: z.number().int().min(0),
  sampleTransactions: z.array(ruleImpactSampleTransactionSchema),
})

export type UpsertCategoryRuleProposal = z.infer<
  typeof upsertCategoryRuleProposalSchema
>

export const deleteCategoryRuleProposalSchema = proposalBaseSchema.extend({
  action: z.literal('delete_category_rule'),
  ruleId: z.string().min(1),
  matchKey: z.string().min(1),
  sampleDescription: z.string(),
  category: z.string(),
  excluded: z.boolean(),
  affectedCount: z.number().int().min(0),
  sampleTransactions: z.array(ruleImpactSampleTransactionSchema),
})

export type DeleteCategoryRuleProposal = z.infer<
  typeof deleteCategoryRuleProposalSchema
>

// ---------------------------------------------------------------------------
// 3. Cashflow Category Targets (Batch)
// ---------------------------------------------------------------------------

export const categoryTargetProposalItemSchema = z.object({
  category: z.string().min(1),
  currentTarget: z.number().nullable(),
  proposedTarget: z.number().nullable(),
  avg3m: z.number(),
  currentMonthSpend: z.number(),
})

export type CategoryTargetProposalItem = z.infer<
  typeof categoryTargetProposalItemSchema
>

export const setCategoryTargetsProposalSchema = proposalBaseSchema.extend({
  action: z.literal('set_category_targets'),
  items: z.array(categoryTargetProposalItemSchema).min(1),
})

export type SetCategoryTargetsProposal = z.infer<
  typeof setCategoryTargetsProposalSchema
>

// ---------------------------------------------------------------------------
// 4. Checking Earmarks (Upsert / Month Override / Delete)
// ---------------------------------------------------------------------------

export const earmarkStatusSchema = z.enum(['active', 'paused', 'completed'])

export const earmarkProposalFieldsSchema = z.object({
  name: z.string().min(1),
  monthlyContribution: z.number().min(0),
  targetAmount: z.number().min(0).nullable(),
  targetDate: z.string().nullable(),
  initialBalance: z.number().min(0),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/),
  status: earmarkStatusSchema,
  notes: z.string().nullable(),
})

export type EarmarkProposalFields = z.infer<typeof earmarkProposalFieldsSchema>

export const earmarkSnapshotSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  targetAmountMinor: z.number().int().nullable(),
  targetDate: z.string().nullable(),
  monthlyContributionMinor: z.number().int(),
  initialBalanceMinor: z.number().int(),
  startMonth: z.string(),
  status: earmarkStatusSchema,
  monthOverridesJson: z.string(),
  notes: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})

export type EarmarkSnapshot = z.infer<typeof earmarkSnapshotSchema>

export const upsertEarmarkProposalSchema = proposalBaseSchema.extend({
  action: z.literal('upsert_earmark'),
  mode: z.enum(['create', 'update']),
  earmarkId: z.string().min(1).optional(),
  before: earmarkProposalFieldsSchema.nullable(),
  after: earmarkProposalFieldsSchema,
})

export type UpsertEarmarkProposal = z.infer<typeof upsertEarmarkProposalSchema>

export const setEarmarkOverrideProposalSchema = proposalBaseSchema.extend({
  action: z.literal('set_earmark_override'),
  earmarkId: z.string().min(1),
  earmarkName: z.string().min(1),
  monthKey: z.string().regex(/^\d{4}-\d{2}$/),
  regularMonthlyContribution: z.number().min(0),
  beforeAmount: z.number().min(0).nullable(),
  afterAmount: z.number().min(0).nullable(),
})

export type SetEarmarkOverrideProposal = z.infer<
  typeof setEarmarkOverrideProposalSchema
>

export const deleteEarmarkProposalSchema = proposalBaseSchema.extend({
  action: z.literal('delete_earmark'),
  earmarkId: z.string().min(1),
  earmarkName: z.string().min(1),
  monthlyContribution: z.number().min(0),
  accruedBalance: z.number(),
  linkedTransactionCount: z.number().int().min(0),
})

export type DeleteEarmarkProposal = z.infer<typeof deleteEarmarkProposalSchema>

// ---------------------------------------------------------------------------
// 5. Household Cashflow & Planning Settings
// ---------------------------------------------------------------------------

export const cashflowSettingsPatchSchema = z.object({
  emergencyFloor: z.number().min(0).optional(),
  expectedSalaryDay: z.number().int().min(1).max(31).optional(),
  expectedMonthlyIncome: z.number().min(0).nullable().optional(),
  variableBudget: z.number().min(0).nullable().optional(),
  plannedSavings: z.number().min(0).nullable().optional(),
})

export type CashflowSettingsPatch = z.infer<typeof cashflowSettingsPatchSchema>

export const planningProfilePatchSchema = z.object({
  marginalTaxRatePct: z.number().min(0).max(70).optional(),
  includeSurtax: z.boolean().optional(),
  capitalGainsTaxRatePct: z.number().min(0).max(60).optional(),
  gemelEffectiveTaxRatePct: z.number().min(0).max(50).optional(),
  currentMonthlyRent: z.number().min(0).nullable().optional(),
})

export type PlanningProfilePatch = z.infer<typeof planningProfilePatchSchema>

export const settingDiffRowSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  section: z.enum(['cashflow', 'planning']),
  before: z.union([z.number(), z.boolean(), z.null()]),
  after: z.union([z.number(), z.boolean(), z.null()]),
  unit: z.enum(['ils', 'pct', 'day', 'boolean']),
})

export type SettingDiffRow = z.infer<typeof settingDiffRowSchema>

export const updateHouseholdSettingsProposalSchema = proposalBaseSchema.extend({
  action: z.literal('update_household_settings'),
  diffs: z.array(settingDiffRowSchema).min(1),
  cashflowPatch: cashflowSettingsPatchSchema.optional(),
  planningPatch: planningProfilePatchSchema.optional(),
})

export type UpdateHouseholdSettingsProposal = z.infer<
  typeof updateHouseholdSettingsProposalSchema
>

// ---------------------------------------------------------------------------
// 6. One-Click Data Sync (Non-Undoable Async Side-Effect)
// ---------------------------------------------------------------------------

export const dataSyncTargetItemSchema = z.object({
  targetId: z.string().min(1),
  kind: z.enum(['boi_fx', 'yahoo_prices', 'ibkr', 'bank']),
  provider: rawIngestionProviderSchema.optional(),
  connectionId: z.string().min(1).optional(),
  label: z.string().min(1),
  lastSyncAt: z.string().optional(),
  detail: z.string().optional(),
})

export type DataSyncTargetItem = z.infer<typeof dataSyncTargetItemSchema>

export const runDataSyncProposalSchema = proposalBaseSchema.extend({
  action: z.literal('run_data_sync'),
  items: z.array(dataSyncTargetItemSchema).min(1),
})

export type RunDataSyncProposal = z.infer<typeof runDataSyncProposalSchema>

// ---------------------------------------------------------------------------
// 7. Equity / RSU Grant Update
// ---------------------------------------------------------------------------

export const equityGrantPatchSchema = z.object({
  grantPrice: z.number().min(0).nullable().optional(),
  grantPriceCurrency: z.string().max(8).nullable().optional(),
  section102LockupDate: z.string().nullable().optional(),
  vestedShares: z.number().min(0).optional(),
  unvestedShares: z.number().min(0).optional(),
  soldShares: z.number().min(0).optional(),
  notes: z.string().max(500).nullable().optional(),
})

export type EquityGrantPatch = z.infer<typeof equityGrantPatchSchema>

export const equityGrantDiffRowSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  before: z.union([z.string(), z.number(), z.null()]),
  after: z.union([z.string(), z.number(), z.null()]),
  unit: z.enum(['currency', 'shares', 'date', 'text']).optional(),
  currency: z.string().optional(),
})

export type EquityGrantDiffRow = z.infer<typeof equityGrantDiffRowSchema>

export const equityGrantSnapshotSchema = z.object({
  grantPriceMinor: z.number().int().nullable(),
  grantPriceCurrency: z.string().nullable(),
  section102LockupDate: z.string().nullable(),
  vestedShares: z.number(),
  unvestedShares: z.number(),
  soldShares: z.number(),
  notes: z.string().nullable(),
})

export type EquityGrantSnapshot = z.infer<typeof equityGrantSnapshotSchema>

export const updateEquityGrantProposalSchema = proposalBaseSchema.extend({
  action: z.literal('update_equity_grant'),
  grantRowId: z.string().min(1),
  grantAlias: z.string().min(1),
  employerSymbol: z.string().min(1),
  grantType: z.string().min(1),
  diffs: z.array(equityGrantDiffRowSchema).min(1),
  patch: equityGrantPatchSchema,
})

export type UpdateEquityGrantProposal = z.infer<
  typeof updateEquityGrantProposalSchema
>

// ---------------------------------------------------------------------------
// Unified Proposal Union & Resolution / Undo Snapshots
// ---------------------------------------------------------------------------

export const assistantProposalSchema = z.discriminatedUnion('action', [
  batchUpdateTransactionsProposalSchema,
  upsertCategoryRuleProposalSchema,
  deleteCategoryRuleProposalSchema,
  setCategoryTargetsProposalSchema,
  upsertEarmarkProposalSchema,
  setEarmarkOverrideProposalSchema,
  deleteEarmarkProposalSchema,
  updateHouseholdSettingsProposalSchema,
  runDataSyncProposalSchema,
  updateEquityGrantProposalSchema,
])

export type AssistantProposal = z.infer<typeof assistantProposalSchema>

export const transactionHouseholdOverlaySnapshotSchema = z.object({
  transactionId: z.string().min(1),
  householdCategory: z.string().nullable(),
  householdNotes: z.string().nullable(),
  householdExcluded: z.boolean().nullable(),
  householdOneOff: z.boolean().nullable(),
  householdEarmarkId: z.string().nullable(),
})

export type TransactionHouseholdOverlaySnapshot = z.infer<
  typeof transactionHouseholdOverlaySnapshotSchema
>

export const proposalUndoSnapshotSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('batch_update_transactions'),
    previousStates: z.array(transactionHouseholdOverlaySnapshotSchema),
  }),
  z.object({
    action: z.literal('upsert_category_rule'),
    ruleId: z.string().min(1),
    matchKey: z.string().min(1),
    previousRule: categoryRuleSnapshotSchema.nullable(),
  }),
  z.object({
    action: z.literal('delete_category_rule'),
    previousRule: categoryRuleSnapshotSchema,
  }),
  z.object({
    action: z.literal('set_category_targets'),
    previousTargets: z.record(z.string(), z.number().nullable()),
  }),
  z.object({
    action: z.literal('upsert_earmark'),
    earmarkId: z.string().min(1),
    previousRow: earmarkSnapshotSchema.nullable(),
  }),
  z.object({
    action: z.literal('set_earmark_override'),
    earmarkId: z.string().min(1),
    monthKey: z.string(),
    previousAmount: z.number().nullable(),
  }),
  z.object({
    action: z.literal('delete_earmark'),
    previousRow: earmarkSnapshotSchema,
    unlinkedTransactionIds: z.array(z.string()),
  }),
  z.object({
    action: z.literal('update_household_settings'),
    previousCashflow: cashflowSettingsPatchSchema.optional(),
    previousPlanning: planningProfilePatchSchema.optional(),
  }),
  z.object({
    action: z.literal('update_equity_grant'),
    grantRowId: z.string().min(1),
    previousGrant: equityGrantSnapshotSchema,
  }),
])

export type ProposalUndoSnapshot = z.infer<typeof proposalUndoSnapshotSchema>

export const proposalResolutionSchema = z.object({
  status: z.enum(['applied', 'dismissed', 'reverted', 'failed']),
  updatedAt: z.number().int(),
  selectedKeys: z.array(z.string()).optional(),
  resultSummary: z.string().optional(),
  undoSnapshot: proposalUndoSnapshotSchema.optional(),
  // Legacy v1 fields retained for backwards compatibility with persisted threads:
  appliedTransactionIds: z.array(z.string()).optional(),
  previousStates: z.array(transactionHouseholdOverlaySnapshotSchema).optional(),
})

export type ProposalResolution = z.infer<typeof proposalResolutionSchema>

/**
 * Parses a raw MCP tool text output into a validated `AssistantProposal` if it
 * conforms to `famfin.proposal/v1`. Returns `undefined` for non-proposal outputs.
 */
export function parseAssistantProposal(
  rawText: string | undefined,
): AssistantProposal | undefined {
  if (!rawText) return undefined
  const trimmed = rawText.trim()
  if (!trimmed.startsWith('{')) return undefined
  if (!trimmed.includes(FAMFIN_PROPOSAL_KIND)) return undefined
  try {
    const parsed = JSON.parse(trimmed) as unknown
    const result = assistantProposalSchema.safeParse(parsed)
    return result.success ? result.data : undefined
  } catch {
    return undefined
  }
}
