import { randomUUID } from 'node:crypto'
import {
  classifyTransactionHeuristic,
  normalizeMerchantKey,
  proposalUndoSnapshotSchema,
} from '@famfin/shared'
import { TRPCError } from '@trpc/server'
import { and, eq, inArray } from 'drizzle-orm'
import {
  parseAssistantPartsJson,
  serializeAssistantPartsJson,
} from './assistant.ts'
import {
  parseCategoryTargetsJson,
  parseEarmarkMonthOverridesJson,
  serializeCategoryTargetsJson,
  serializeEarmarkMonthOverridesJson,
} from './cashflow.ts'
import {
  fromMinorUnits,
  fromOptionalMinorUnits,
  toMinorUnits,
  toOptionalMinorUnits,
} from './money.ts'
import {
  assistantMessages,
  assistantThreads,
  cashflowEarmarks,
  cashflowSettings,
  categoryRules,
  equityGrants,
  normalizedTransactions,
  planningProfile,
  proposalExecutions,
} from './schema.ts'
import { defineMutation } from './server.ts'
import { DEFAULT_PLANNING_PROFILE } from './wealthTax.ts'
import type {
  AssistantProposal,
  CashflowSettingsPatch,
  PlanningProfilePatch,
  ProposalResolution,
  ProposalUndoSnapshot,
  TransactionHouseholdOverlaySnapshot,
} from '@famfin/shared'
import type { MutationCtx } from './server.ts'

export interface ApplyProposalInput {
  threadId?: string
  messageId?: string
  proposal: AssistantProposal
  selectedKeys?: Array<string>
}

export interface ApplyProposalResult {
  alreadyApplied: boolean
  resolution: ProposalResolution
}

export interface UndoProposalInput {
  threadId?: string
  messageId?: string
  proposalId: string
  resolution: ProposalResolution
}

export interface UndoProposalResult {
  alreadyUndone: boolean
  resolution: ProposalResolution
}

function parseUndoSnapshotJson(
  raw: string | null | undefined,
): ProposalUndoSnapshot | undefined {
  if (!raw) return undefined
  try {
    const parsed = proposalUndoSnapshotSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

function clampPct(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function persistResolutionInMessage(
  ctx: MutationCtx,
  threadId: string | undefined,
  messageId: string | undefined,
  proposalId: string,
  resolution: ProposalResolution,
) {
  if (!threadId || !messageId) return
  const thread = ctx.db
    .select({ id: assistantThreads.id })
    .from(assistantThreads)
    .where(
      and(
        eq(assistantThreads.id, threadId),
        eq(assistantThreads.householdId, ctx.householdId),
      ),
    )
    .get()
  if (!thread) return

  const msg = ctx.db
    .select()
    .from(assistantMessages)
    .where(
      and(
        eq(assistantMessages.id, messageId),
        eq(assistantMessages.threadId, threadId),
      ),
    )
    .get()
  if (!msg) return

  const parts = parseAssistantPartsJson(msg.partsJson)
  let matched = false
  const nextParts = parts.map((part) => {
    if (part.kind === 'tool' && part.proposal?.proposalId === proposalId) {
      matched = true
      return { ...part, proposalResolution: resolution }
    }
    return part
  })
  if (!matched) return

  ctx.db
    .update(assistantMessages)
    .set({
      partsJson: serializeAssistantPartsJson(nextParts),
      updatedAt: Date.now(),
    })
    .where(eq(assistantMessages.id, msg.id))
    .run()
}

function findExistingResolution(
  ctx: MutationCtx,
  threadId: string | undefined,
  messageId: string | undefined,
  proposalId: string,
): ProposalResolution | undefined {
  if (!threadId || !messageId) return undefined
  const msg = ctx.db
    .select({ partsJson: assistantMessages.partsJson })
    .from(assistantMessages)
    .where(
      and(
        eq(assistantMessages.id, messageId),
        eq(assistantMessages.threadId, threadId),
      ),
    )
    .get()
  if (!msg) return undefined
  const parts = parseAssistantPartsJson(msg.partsJson)
  const found = parts.find(
    (p) => p.kind === 'tool' && p.proposal?.proposalId === proposalId,
  )
  return found?.kind === 'tool' ? found.proposalResolution : undefined
}

function reclassifyMatchingKey(
  ctx: MutationCtx,
  matchKey: string,
  rule: { category: string; excluded: boolean | null } | null,
  now: number,
) {
  const rows = ctx.db
    .select()
    .from(normalizedTransactions)
    .where(eq(normalizedTransactions.householdId, ctx.householdId))
    .all()

  let count = 0
  for (const row of rows) {
    if (normalizeMerchantKey(row.description, row.memo) !== matchKey) continue
    count += 1
    if (rule) {
      ctx.db
        .update(normalizedTransactions)
        .set({
          merchantKey: matchKey,
          autoCategory: rule.category,
          autoCategorySource: 'rule',
          autoExcluded: Boolean(rule.excluded),
          updatedAt: now,
        })
        .where(eq(normalizedTransactions.id, row.id))
        .run()
    } else {
      const autoClass = classifyTransactionHeuristic({
        provider: row.provider,
        description: row.description,
        memo: row.memo ?? undefined,
        providerCategory: row.providerCategory ?? undefined,
        chargedAmount: fromMinorUnits(row.chargedAmountMinor),
      })
      ctx.db
        .update(normalizedTransactions)
        .set({
          autoCategory: autoClass?.category ?? null,
          autoCategorySource: autoClass?.source ?? null,
          autoExcluded: autoClass?.excluded ?? null,
          updatedAt: now,
        })
        .where(eq(normalizedTransactions.id, row.id))
        .run()
    }
  }
  return count
}

function applyCashflowPatch(
  ctx: MutationCtx,
  patch: CashflowSettingsPatch,
  now: number,
): CashflowSettingsPatch {
  const existing = ctx.db
    .select()
    .from(cashflowSettings)
    .where(eq(cashflowSettings.householdId, ctx.householdId))
    .get()

  const previous: CashflowSettingsPatch = {}
  if (patch.emergencyFloor !== undefined) {
    previous.emergencyFloor = fromMinorUnits(existing?.emergencyFloorMinor ?? 0)
  }
  if (patch.expectedSalaryDay !== undefined) {
    previous.expectedSalaryDay = existing?.expectedSalaryDay ?? 10
  }
  if (patch.expectedMonthlyIncome !== undefined) {
    previous.expectedMonthlyIncome =
      fromOptionalMinorUnits(existing?.expectedMonthlyIncomeMinor) ?? null
  }
  if (patch.variableBudget !== undefined) {
    previous.variableBudget =
      fromOptionalMinorUnits(existing?.variableBudgetMinor) ?? null
  }
  if (patch.plannedSavings !== undefined) {
    previous.plannedSavings =
      fromOptionalMinorUnits(existing?.plannedSavingsMinor) ?? null
  }

  const nextEmergencyFloorMinor =
    patch.emergencyFloor !== undefined
      ? Math.max(0, toMinorUnits(patch.emergencyFloor))
      : (existing?.emergencyFloorMinor ?? 0)
  const nextExpectedSalaryDay =
    patch.expectedSalaryDay !== undefined
      ? Math.max(1, Math.min(31, Math.round(patch.expectedSalaryDay)))
      : (existing?.expectedSalaryDay ?? 10)
  const nextExpectedIncomeMinor =
    patch.expectedMonthlyIncome !== undefined
      ? patch.expectedMonthlyIncome === null
        ? null
        : Math.max(0, toMinorUnits(patch.expectedMonthlyIncome))
      : (existing?.expectedMonthlyIncomeMinor ?? null)
  const nextVariableBudgetMinor =
    patch.variableBudget !== undefined
      ? patch.variableBudget === null
        ? null
        : Math.max(0, toMinorUnits(patch.variableBudget))
      : (existing?.variableBudgetMinor ?? null)
  const nextPlannedSavingsMinor =
    patch.plannedSavings !== undefined
      ? patch.plannedSavings === null
        ? null
        : Math.max(0, toMinorUnits(patch.plannedSavings))
      : (existing?.plannedSavingsMinor ?? null)

  if (existing) {
    ctx.db
      .update(cashflowSettings)
      .set({
        emergencyFloorMinor: nextEmergencyFloorMinor,
        expectedSalaryDay: nextExpectedSalaryDay,
        expectedMonthlyIncomeMinor: nextExpectedIncomeMinor,
        variableBudgetMinor: nextVariableBudgetMinor,
        plannedSavingsMinor: nextPlannedSavingsMinor,
        updatedAt: now,
      })
      .where(eq(cashflowSettings.householdId, ctx.householdId))
      .run()
  } else {
    ctx.db
      .insert(cashflowSettings)
      .values({
        householdId: ctx.householdId,
        emergencyFloorMinor: nextEmergencyFloorMinor,
        expectedSalaryDay: nextExpectedSalaryDay,
        expectedMonthlyIncomeMinor: nextExpectedIncomeMinor,
        variableBudgetMinor: nextVariableBudgetMinor,
        plannedSavingsMinor: nextPlannedSavingsMinor,
        categoryTargetsJson: serializeCategoryTargetsJson({}),
        updatedAt: now,
      })
      .run()
  }

  return previous
}

function applyPlanningPatch(
  ctx: MutationCtx,
  patch: PlanningProfilePatch,
  now: number,
): PlanningProfilePatch {
  const existing = ctx.db
    .select()
    .from(planningProfile)
    .where(eq(planningProfile.householdId, ctx.householdId))
    .get()

  const previous: PlanningProfilePatch = {}
  if (patch.marginalTaxRatePct !== undefined) {
    previous.marginalTaxRatePct =
      existing?.marginalTaxRatePct ??
      DEFAULT_PLANNING_PROFILE.marginalTaxRatePct
  }
  if (patch.includeSurtax !== undefined) {
    previous.includeSurtax =
      existing?.includeSurtax ?? DEFAULT_PLANNING_PROFILE.includeSurtax
  }
  if (patch.capitalGainsTaxRatePct !== undefined) {
    previous.capitalGainsTaxRatePct =
      existing?.capitalGainsTaxRatePct ??
      DEFAULT_PLANNING_PROFILE.capitalGainsTaxRatePct
  }
  if (patch.gemelEffectiveTaxRatePct !== undefined) {
    previous.gemelEffectiveTaxRatePct =
      existing?.gemelEffectiveTaxRatePct ??
      DEFAULT_PLANNING_PROFILE.gemelEffectiveTaxRatePct
  }
  if (patch.currentMonthlyRent !== undefined) {
    previous.currentMonthlyRent =
      fromOptionalMinorUnits(existing?.currentMonthlyRentMinor) ?? null
  }

  const marginalTaxRatePct =
    patch.marginalTaxRatePct !== undefined
      ? clampPct(patch.marginalTaxRatePct, 0, 70)
      : (existing?.marginalTaxRatePct ??
        DEFAULT_PLANNING_PROFILE.marginalTaxRatePct)
  const includeSurtax =
    patch.includeSurtax !== undefined
      ? patch.includeSurtax
      : (existing?.includeSurtax ?? DEFAULT_PLANNING_PROFILE.includeSurtax)
  const capitalGainsTaxRatePct =
    patch.capitalGainsTaxRatePct !== undefined
      ? clampPct(patch.capitalGainsTaxRatePct, 0, 60)
      : (existing?.capitalGainsTaxRatePct ??
        DEFAULT_PLANNING_PROFILE.capitalGainsTaxRatePct)
  const gemelEffectiveTaxRatePct =
    patch.gemelEffectiveTaxRatePct !== undefined
      ? clampPct(patch.gemelEffectiveTaxRatePct, 0, 50)
      : (existing?.gemelEffectiveTaxRatePct ??
        DEFAULT_PLANNING_PROFILE.gemelEffectiveTaxRatePct)
  const currentMonthlyRentMinor =
    patch.currentMonthlyRent !== undefined
      ? patch.currentMonthlyRent === null
        ? null
        : Math.max(0, toOptionalMinorUnits(patch.currentMonthlyRent) ?? 0)
      : (existing?.currentMonthlyRentMinor ?? null)

  if (existing) {
    ctx.db
      .update(planningProfile)
      .set({
        marginalTaxRatePct,
        includeSurtax,
        capitalGainsTaxRatePct,
        gemelEffectiveTaxRatePct,
        currentMonthlyRentMinor,
        updatedAt: now,
      })
      .where(eq(planningProfile.householdId, ctx.householdId))
      .run()
  } else {
    ctx.db
      .insert(planningProfile)
      .values({
        householdId: ctx.householdId,
        marginalTaxRatePct,
        includeSurtax,
        capitalGainsTaxRatePct,
        gemelEffectiveTaxRatePct,
        currentMonthlyRentMinor,
        updatedAt: now,
      })
      .run()
  }

  return previous
}

function countLabelHe(count: number, singular: string, plural: string) {
  return count === 1 ? singular : `${count} ${plural}`
}

export const applyProposal = defineMutation(
  (ctx, input: ApplyProposalInput): ApplyProposalResult => {
    const { proposal, selectedKeys, threadId, messageId } = input
    if (proposal.action === 'run_data_sync') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message:
          'run_data_sync is an async client action and cannot be applied via proposals.apply',
      })
    }

    const existingExec = ctx.db
      .select()
      .from(proposalExecutions)
      .where(
        and(
          eq(proposalExecutions.householdId, ctx.householdId),
          eq(proposalExecutions.proposalId, proposal.proposalId),
        ),
      )
      .get()

    if (existingExec) {
      if (existingExec.status === 'applied') {
        const msgResolution = findExistingResolution(
          ctx,
          threadId,
          messageId,
          proposal.proposalId,
        )
        const storedSnapshot = parseUndoSnapshotJson(
          existingExec.undoSnapshotJson,
        )
        const resolution: ProposalResolution =
          msgResolution?.status === 'applied'
            ? msgResolution
            : {
                status: 'applied',
                updatedAt: existingExec.appliedAt,
                ...(storedSnapshot ? { undoSnapshot: storedSnapshot } : {}),
              }
        persistResolutionInMessage(
          ctx,
          threadId,
          messageId,
          proposal.proposalId,
          resolution,
        )
        return { alreadyApplied: true, resolution }
      }
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Proposal was already undone and cannot be re-applied',
      })
    }

    const existingResolution = findExistingResolution(
      ctx,
      threadId,
      messageId,
      proposal.proposalId,
    )
    if (existingResolution?.status === 'applied') {
      return { alreadyApplied: true, resolution: existingResolution }
    }

    const now = Date.now()
    const selectedSet = selectedKeys ? new Set(selectedKeys) : null
    let undoSnapshot: ProposalUndoSnapshot
    let resultSummary: string
    let resolvedKeys: Array<string> | undefined = selectedKeys

    switch (proposal.action) {
      case 'batch_update_transactions': {
        const items = selectedSet
          ? proposal.items.filter((i) => selectedSet.has(i.transactionId))
          : proposal.items
        if (items.length === 0) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'לא נבחרו תנועות לעדכון',
          })
        }
        const txIds = items.map((i) => i.transactionId)
        const existingRows = ctx.db
          .select()
          .from(normalizedTransactions)
          .where(
            and(
              eq(normalizedTransactions.householdId, ctx.householdId),
              inArray(normalizedTransactions.id, txIds),
            ),
          )
          .all()
        const byId = new Map(existingRows.map((r) => [r.id, r]))
        const missing = txIds.filter((id) => !byId.has(id))
        if (missing.length > 0) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: `Transactions not found: ${missing.join(', ')}`,
          })
        }

        const earmarkIds = Array.from(
          new Set(
            items
              .map((i) =>
                typeof i.patch.earmarkId === 'string'
                  ? i.patch.earmarkId.trim()
                  : '',
              )
              .filter(Boolean),
          ),
        )
        if (earmarkIds.length > 0) {
          const found = ctx.db
            .select({ id: cashflowEarmarks.id })
            .from(cashflowEarmarks)
            .where(
              and(
                eq(cashflowEarmarks.householdId, ctx.householdId),
                inArray(cashflowEarmarks.id, earmarkIds),
              ),
            )
            .all()
          const foundSet = new Set(found.map((e) => e.id))
          const missingE = earmarkIds.filter((id) => !foundSet.has(id))
          if (missingE.length > 0) {
            throw new TRPCError({
              code: 'NOT_FOUND',
              message: `Earmark not found: ${missingE.join(', ')}`,
            })
          }
        }

        const previousStates: Array<TransactionHouseholdOverlaySnapshot> = []
        for (const item of items) {
          const existing = byId.get(item.transactionId)!
          previousStates.push({
            transactionId: existing.id,
            householdCategory: existing.householdCategory,
            householdNotes: existing.householdNotes,
            householdExcluded: existing.householdExcluded,
            householdOneOff: existing.householdOneOff,
            householdEarmarkId: existing.householdEarmarkId,
          })
          const p = item.patch
          ctx.db
            .update(normalizedTransactions)
            .set({
              householdCategory:
                p.category !== undefined
                  ? p.category?.trim() || null
                  : existing.householdCategory,
              householdNotes:
                p.notes !== undefined
                  ? p.notes?.trim() || null
                  : existing.householdNotes,
              householdExcluded:
                p.excluded !== undefined ? p.excluded : existing.householdExcluded,
              householdOneOff:
                p.oneOff !== undefined
                  ? p.oneOff === true
                    ? true
                    : null
                  : existing.householdOneOff,
              householdEarmarkId:
                p.earmarkId !== undefined
                  ? p.earmarkId?.trim() || null
                  : existing.householdEarmarkId,
              updatedAt: now,
            })
            .where(eq(normalizedTransactions.id, existing.id))
            .run()
        }

        resolvedKeys = txIds
        undoSnapshot = { action: 'batch_update_transactions', previousStates }
        resultSummary = `עודכנו ${countLabelHe(items.length, 'תנועה אחת', 'תנועות')} ביומן ובתזרים`
        break
      }

      case 'upsert_category_rule': {
        const normalizedMatchKey = normalizeMerchantKey(proposal.matchKey)
        if (!normalizedMatchKey) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Invalid merchant matchKey',
          })
        }

        const existingRule = ctx.db
          .select()
          .from(categoryRules)
          .where(
            and(
              eq(categoryRules.householdId, ctx.householdId),
              eq(categoryRules.matchKey, normalizedMatchKey),
            ),
          )
          .get()

        let ruleId: string
        if (existingRule) {
          ruleId = existingRule.id
          ctx.db
            .update(categoryRules)
            .set({
              category: proposal.category,
              excluded: proposal.excluded ? true : null,
              sampleDescription: proposal.sampleDescription,
              updatedAt: now,
            })
            .where(eq(categoryRules.id, existingRule.id))
            .run()
        } else {
          ruleId = randomUUID()
          ctx.db
            .insert(categoryRules)
            .values({
              id: ruleId,
              householdId: ctx.householdId,
              matchKey: normalizedMatchKey,
              sampleDescription: proposal.sampleDescription,
              category: proposal.category,
              excluded: proposal.excluded ? true : null,
              createdAt: now,
              updatedAt: now,
            })
            .run()
        }

        const affected = reclassifyMatchingKey(
          ctx,
          normalizedMatchKey,
          { category: proposal.category, excluded: proposal.excluded ? true : null },
          now,
        )

        undoSnapshot = {
          action: 'upsert_category_rule',
          ruleId,
          matchKey: normalizedMatchKey,
          previousRule: existingRule
            ? {
                id: existingRule.id,
                matchKey: existingRule.matchKey,
                sampleDescription: existingRule.sampleDescription,
                category: existingRule.category,
                excluded: existingRule.excluded,
                createdAt: existingRule.createdAt,
                updatedAt: existingRule.updatedAt,
              }
            : null,
        }
        resultSummary = `הכלל נשמר וסיווג ${countLabelHe(affected, 'תנועה אחת', 'תנועות')}`
        break
      }

      case 'delete_category_rule': {
        const existingRule = ctx.db
          .select()
          .from(categoryRules)
          .where(
            and(
              eq(categoryRules.id, proposal.ruleId),
              eq(categoryRules.householdId, ctx.householdId),
            ),
          )
          .get()
        if (!existingRule) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Category rule not found',
          })
        }

        ctx.db
          .delete(categoryRules)
          .where(eq(categoryRules.id, existingRule.id))
          .run()

        reclassifyMatchingKey(ctx, existingRule.matchKey, null, now)

        undoSnapshot = {
          action: 'delete_category_rule',
          previousRule: {
            id: existingRule.id,
            matchKey: existingRule.matchKey,
            sampleDescription: existingRule.sampleDescription,
            category: existingRule.category,
            excluded: existingRule.excluded,
            createdAt: existingRule.createdAt,
            updatedAt: existingRule.updatedAt,
          },
        }
        resultSummary = `הכלל נמחק והתנועות סווגו מחדש`
        break
      }

      case 'set_category_targets': {
        const items = selectedSet
          ? proposal.items.filter((i) => selectedSet.has(i.category))
          : proposal.items
        if (items.length === 0) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'לא נבחרו קטגוריות לעדכון',
          })
        }

        const existing = ctx.db
          .select()
          .from(cashflowSettings)
          .where(eq(cashflowSettings.householdId, ctx.householdId))
          .get()
        const targets = parseCategoryTargetsJson(existing?.categoryTargetsJson)
        const previousTargets: Record<string, number | null> = {}

        for (const item of items) {
          const cat = item.category.trim()
          previousTargets[cat] =
            cat in targets ? fromMinorUnits(targets[cat]) : null
          if (item.proposedTarget === null || item.proposedTarget <= 0) {
            delete targets[cat]
          } else {
            targets[cat] = toMinorUnits(item.proposedTarget)
          }
        }

        const nextJson = serializeCategoryTargetsJson(targets)
        if (existing) {
          ctx.db
            .update(cashflowSettings)
            .set({ categoryTargetsJson: nextJson, updatedAt: now })
            .where(eq(cashflowSettings.householdId, ctx.householdId))
            .run()
        } else {
          ctx.db
            .insert(cashflowSettings)
            .values({
              householdId: ctx.householdId,
              emergencyFloorMinor: 0,
              expectedSalaryDay: 10,
              categoryTargetsJson: nextJson,
              updatedAt: now,
            })
            .run()
        }

        resolvedKeys = items.map((i) => i.category)
        undoSnapshot = { action: 'set_category_targets', previousTargets }
        resultSummary = `עודכנו ${countLabelHe(items.length, 'יעד קטגוריה אחד', 'יעדי קטגוריות')}`
        break
      }

      case 'upsert_earmark': {
        const { after } = proposal
        const targetAmountMinor =
          after.targetAmount != null && after.targetAmount > 0
            ? toMinorUnits(after.targetAmount)
            : null
        const monthlyContributionMinor = Math.max(
          0,
          toMinorUnits(after.monthlyContribution),
        )
        const initialBalanceMinor = Math.max(
          0,
          toMinorUnits(after.initialBalance),
        )

        if (proposal.earmarkId) {
          const existing = ctx.db
            .select()
            .from(cashflowEarmarks)
            .where(
              and(
                eq(cashflowEarmarks.id, proposal.earmarkId),
                eq(cashflowEarmarks.householdId, ctx.householdId),
              ),
            )
            .get()
          if (!existing) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Earmark not found',
          })
        }

          ctx.db
            .update(cashflowEarmarks)
            .set({
              name: after.name.trim(),
              targetAmountMinor,
              targetDate: after.targetDate?.trim() || null,
              monthlyContributionMinor,
              initialBalanceMinor,
              startMonth: after.startMonth,
              status: after.status,
              notes: after.notes?.trim() || null,
              updatedAt: now,
            })
            .where(eq(cashflowEarmarks.id, existing.id))
            .run()

          undoSnapshot = {
            action: 'upsert_earmark',
            earmarkId: existing.id,
            previousRow: {
              id: existing.id,
              name: existing.name,
              targetAmountMinor: existing.targetAmountMinor,
              targetDate: existing.targetDate,
              monthlyContributionMinor: existing.monthlyContributionMinor,
              initialBalanceMinor: existing.initialBalanceMinor,
              startMonth: existing.startMonth,
              status: existing.status as 'active' | 'paused' | 'completed',
              monthOverridesJson: existing.monthOverridesJson,
              notes: existing.notes,
              createdAt: existing.createdAt,
              updatedAt: existing.updatedAt,
            },
          }
          resultSummary = `המעטפה ״${after.name}״ עודכנה`
        } else {
          const id = randomUUID()
          ctx.db
            .insert(cashflowEarmarks)
            .values({
              id,
              householdId: ctx.householdId,
              name: after.name.trim(),
              targetAmountMinor,
              targetDate: after.targetDate?.trim() || null,
              monthlyContributionMinor,
              initialBalanceMinor,
              startMonth: after.startMonth,
              status: after.status,
              monthOverridesJson: serializeEarmarkMonthOverridesJson({}),
              notes: after.notes?.trim() || null,
              createdAt: now,
              updatedAt: now,
            })
            .run()

          undoSnapshot = {
            action: 'upsert_earmark',
            earmarkId: id,
            previousRow: null,
          }
          resultSummary = `נוצרה מעטפה חדשה ״${after.name}״`
        }
        break
      }

      case 'set_earmark_override': {
        const existing = ctx.db
          .select()
          .from(cashflowEarmarks)
          .where(
            and(
              eq(cashflowEarmarks.id, proposal.earmarkId),
              eq(cashflowEarmarks.householdId, ctx.householdId),
            ),
          )
          .get()
        if (!existing) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Earmark not found',
          })
        }

        const overrides = parseEarmarkMonthOverridesJson(
          existing.monthOverridesJson,
        )
        const previousAmount =
          proposal.monthKey in overrides
            ? fromMinorUnits(overrides[proposal.monthKey])
            : null

        if (proposal.afterAmount === null) {
          delete overrides[proposal.monthKey]
        } else {
          overrides[proposal.monthKey] = Math.max(
            0,
            toMinorUnits(proposal.afterAmount),
          )
        }

        ctx.db
          .update(cashflowEarmarks)
          .set({
            monthOverridesJson: serializeEarmarkMonthOverridesJson(overrides),
            updatedAt: now,
          })
          .where(eq(cashflowEarmarks.id, existing.id))
          .run()

        undoSnapshot = {
          action: 'set_earmark_override',
          earmarkId: existing.id,
          monthKey: proposal.monthKey,
          previousAmount,
        }
        resultSummary = `עודכנה הפקדת ״${existing.name}״ לחודש ${proposal.monthKey}`
        break
      }

      case 'delete_earmark': {
        const existing = ctx.db
          .select()
          .from(cashflowEarmarks)
          .where(
            and(
              eq(cashflowEarmarks.id, proposal.earmarkId),
              eq(cashflowEarmarks.householdId, ctx.householdId),
            ),
          )
          .get()
        if (!existing) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Earmark not found',
          })
        }

        const linkedRows = ctx.db
          .select({ id: normalizedTransactions.id })
          .from(normalizedTransactions)
          .where(
            and(
              eq(normalizedTransactions.householdId, ctx.householdId),
              eq(normalizedTransactions.householdEarmarkId, existing.id),
            ),
          )
          .all()
        const unlinkedTransactionIds = linkedRows.map((r) => r.id)

        if (unlinkedTransactionIds.length > 0) {
          ctx.db
            .update(normalizedTransactions)
            .set({ householdEarmarkId: null, updatedAt: now })
            .where(inArray(normalizedTransactions.id, unlinkedTransactionIds))
            .run()
        }

        ctx.db
          .delete(cashflowEarmarks)
          .where(eq(cashflowEarmarks.id, existing.id))
          .run()

        undoSnapshot = {
          action: 'delete_earmark',
          previousRow: {
            id: existing.id,
            name: existing.name,
            targetAmountMinor: existing.targetAmountMinor,
            targetDate: existing.targetDate,
            monthlyContributionMinor: existing.monthlyContributionMinor,
            initialBalanceMinor: existing.initialBalanceMinor,
            startMonth: existing.startMonth,
            status: existing.status as 'active' | 'paused' | 'completed',
            monthOverridesJson: existing.monthOverridesJson,
            notes: existing.notes,
            createdAt: existing.createdAt,
            updatedAt: existing.updatedAt,
          },
          unlinkedTransactionIds,
        }
        resultSummary = `המעטפה ״${existing.name}״ נמחקה`
        break
      }

      case 'update_household_settings': {
        const previousCashflow = proposal.cashflowPatch
          ? applyCashflowPatch(ctx, proposal.cashflowPatch, now)
          : undefined
        const previousPlanning = proposal.planningPatch
          ? applyPlanningPatch(ctx, proposal.planningPatch, now)
          : undefined

        undoSnapshot = {
          action: 'update_household_settings',
          ...(previousCashflow ? { previousCashflow } : {}),
          ...(previousPlanning ? { previousPlanning } : {}),
        }
        resultSummary = `עודכנו ${countLabelHe(proposal.diffs.length, 'הגדרה אחת', 'הגדרות')}`
        break
      }

      case 'update_equity_grant': {
        const existing = ctx.db
          .select()
          .from(equityGrants)
          .where(
            and(
              eq(equityGrants.id, proposal.grantRowId),
              eq(equityGrants.householdId, ctx.householdId),
            ),
          )
          .get()
        if (!existing) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Equity grant not found',
          })
        }

        const p = proposal.patch
        const nextGrantPriceMinor =
          p.grantPrice === undefined
            ? existing.grantPriceMinor
            : p.grantPrice === null
              ? null
              : toMinorUnits(p.grantPrice)
        const nextGrantPriceCurrency =
          p.grantPriceCurrency === undefined
            ? existing.grantPriceCurrency
            : p.grantPriceCurrency === null
              ? null
              : p.grantPriceCurrency.trim().toUpperCase() || null

        ctx.db
          .update(equityGrants)
          .set({
            grantPriceMinor: nextGrantPriceMinor,
            grantPriceCurrency: nextGrantPriceCurrency,
            section102LockupDate:
              p.section102LockupDate !== undefined
                ? p.section102LockupDate?.trim() || null
                : existing.section102LockupDate,
            vestedShares:
              p.vestedShares !== undefined
                ? p.vestedShares
                : existing.vestedShares,
            unvestedShares:
              p.unvestedShares !== undefined
                ? p.unvestedShares
                : existing.unvestedShares,
            soldShares:
              p.soldShares !== undefined ? p.soldShares : existing.soldShares,
            notes:
              p.notes !== undefined
                ? p.notes?.trim() || null
                : existing.notes,
            updatedAt: now,
          })
          .where(eq(equityGrants.id, existing.id))
          .run()

        undoSnapshot = {
          action: 'update_equity_grant',
          grantRowId: existing.id,
          previousGrant: {
            grantPriceMinor: existing.grantPriceMinor,
            grantPriceCurrency: existing.grantPriceCurrency,
            section102LockupDate: existing.section102LockupDate,
            vestedShares: existing.vestedShares,
            unvestedShares: existing.unvestedShares,
            soldShares: existing.soldShares,
            notes: existing.notes,
          },
        }
        resultSummary = `עודכן מענק ${proposal.employerSymbol} (${proposal.grantAlias})`
        break
      }
    }

    ctx.db
      .insert(proposalExecutions)
      .values({
        householdId: ctx.householdId,
        proposalId: proposal.proposalId,
        status: 'applied',
        appliedAt: now,
        undoneAt: null,
        undoSnapshotJson: JSON.stringify(undoSnapshot),
      })
      .run()

    const resolution: ProposalResolution = {
      status: 'applied',
      updatedAt: now,
      ...(resolvedKeys ? { selectedKeys: resolvedKeys } : {}),
      resultSummary,
      undoSnapshot,
    }

    persistResolutionInMessage(
      ctx,
      threadId,
      messageId,
      proposal.proposalId,
      resolution,
    )

    return { alreadyApplied: false, resolution }
  },
)

export const undoProposal = defineMutation(
  (ctx, input: UndoProposalInput): UndoProposalResult => {
    const { threadId, messageId, proposalId, resolution } = input

    const existingExec = ctx.db
      .select()
      .from(proposalExecutions)
      .where(
        and(
          eq(proposalExecutions.householdId, ctx.householdId),
          eq(proposalExecutions.proposalId, proposalId),
        ),
      )
      .get()

    if (existingExec) {
      if (existingExec.status !== 'applied') {
        const revertedResolution: ProposalResolution = {
          status: 'reverted',
          updatedAt: existingExec.undoneAt ?? Date.now(),
          selectedKeys:
            resolution.selectedKeys ?? resolution.appliedTransactionIds,
          resultSummary: 'השינויים בוטלו ושוחזרו למצב הקודם.',
        }
        persistResolutionInMessage(
          ctx,
          threadId,
          messageId,
          proposalId,
          revertedResolution,
        )
        return { alreadyUndone: true, resolution: revertedResolution }
      }
    } else {
      const existingMsgRes = findExistingResolution(
        ctx,
        threadId,
        messageId,
        proposalId,
      )
      if (existingMsgRes?.status === 'reverted') {
        return { alreadyUndone: true, resolution: existingMsgRes }
      }
      if (resolution.status !== 'applied') {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Proposal is not in applied state and cannot be undone',
        })
      }
    }

    const snapshot: ProposalUndoSnapshot | undefined =
      parseUndoSnapshotJson(existingExec?.undoSnapshotJson) ??
      resolution.undoSnapshot ??
      (resolution.previousStates && resolution.previousStates.length > 0
        ? {
            action: 'batch_update_transactions',
            previousStates: resolution.previousStates,
          }
        : undefined)

    if (!snapshot) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'This action cannot be undone',
      })
    }

    const now = Date.now()

    switch (snapshot.action) {
      case 'batch_update_transactions': {
        for (const prev of snapshot.previousStates) {
          ctx.db
            .update(normalizedTransactions)
            .set({
              householdCategory: prev.householdCategory,
              householdNotes: prev.householdNotes,
              householdExcluded: prev.householdExcluded,
              householdOneOff: prev.householdOneOff,
              householdEarmarkId: prev.householdEarmarkId,
              updatedAt: now,
            })
            .where(
              and(
                eq(normalizedTransactions.id, prev.transactionId),
                eq(normalizedTransactions.householdId, ctx.householdId),
              ),
            )
            .run()
        }
        break
      }

      case 'upsert_category_rule': {
        if (snapshot.previousRule) {
          ctx.db
            .update(categoryRules)
            .set({
              category: snapshot.previousRule.category,
              excluded: snapshot.previousRule.excluded,
              sampleDescription: snapshot.previousRule.sampleDescription,
              updatedAt: now,
            })
            .where(
              and(
                eq(categoryRules.id, snapshot.previousRule.id),
                eq(categoryRules.householdId, ctx.householdId),
              ),
            )
            .run()
          reclassifyMatchingKey(
            ctx,
            snapshot.matchKey,
            {
              category: snapshot.previousRule.category,
              excluded: snapshot.previousRule.excluded,
            },
            now,
          )
        } else {
          ctx.db
            .delete(categoryRules)
            .where(
              and(
                eq(categoryRules.id, snapshot.ruleId),
                eq(categoryRules.householdId, ctx.householdId),
              ),
            )
            .run()
          reclassifyMatchingKey(ctx, snapshot.matchKey, null, now)
        }
        break
      }

      case 'delete_category_rule': {
        const prev = snapshot.previousRule
        ctx.db
          .insert(categoryRules)
          .values({
            id: prev.id,
            householdId: ctx.householdId,
            matchKey: prev.matchKey,
            sampleDescription: prev.sampleDescription,
            category: prev.category,
            excluded: prev.excluded,
            createdAt: prev.createdAt,
            updatedAt: now,
          })
          .run()
        reclassifyMatchingKey(
          ctx,
          prev.matchKey,
          { category: prev.category, excluded: prev.excluded },
          now,
        )
        break
      }

      case 'set_category_targets': {
        const existing = ctx.db
          .select()
          .from(cashflowSettings)
          .where(eq(cashflowSettings.householdId, ctx.householdId))
          .get()
        const targets = parseCategoryTargetsJson(existing?.categoryTargetsJson)
        for (const [cat, prevVal] of Object.entries(snapshot.previousTargets)) {
          if (prevVal === null || prevVal <= 0) {
            delete targets[cat]
          } else {
            targets[cat] = toMinorUnits(prevVal)
          }
        }
        if (existing) {
          ctx.db
            .update(cashflowSettings)
            .set({
              categoryTargetsJson: serializeCategoryTargetsJson(targets),
              updatedAt: now,
            })
            .where(eq(cashflowSettings.householdId, ctx.householdId))
            .run()
        }
        break
      }

      case 'upsert_earmark': {
        if (snapshot.previousRow) {
          const prev = snapshot.previousRow
          ctx.db
            .update(cashflowEarmarks)
            .set({
              name: prev.name,
              targetAmountMinor: prev.targetAmountMinor,
              targetDate: prev.targetDate,
              monthlyContributionMinor: prev.monthlyContributionMinor,
              initialBalanceMinor: prev.initialBalanceMinor,
              startMonth: prev.startMonth,
              status: prev.status,
              monthOverridesJson: prev.monthOverridesJson,
              notes: prev.notes,
              updatedAt: now,
            })
            .where(
              and(
                eq(cashflowEarmarks.id, prev.id),
                eq(cashflowEarmarks.householdId, ctx.householdId),
              ),
            )
            .run()
        } else {
          ctx.db
            .update(normalizedTransactions)
            .set({ householdEarmarkId: null, updatedAt: now })
            .where(
              and(
                eq(normalizedTransactions.householdId, ctx.householdId),
                eq(normalizedTransactions.householdEarmarkId, snapshot.earmarkId),
              ),
            )
            .run()
          ctx.db
            .delete(cashflowEarmarks)
            .where(
              and(
                eq(cashflowEarmarks.id, snapshot.earmarkId),
                eq(cashflowEarmarks.householdId, ctx.householdId),
              ),
            )
            .run()
        }
        break
      }

      case 'set_earmark_override': {
        const existing = ctx.db
          .select()
          .from(cashflowEarmarks)
          .where(
            and(
              eq(cashflowEarmarks.id, snapshot.earmarkId),
              eq(cashflowEarmarks.householdId, ctx.householdId),
            ),
          )
          .get()
        if (existing) {
          const overrides = parseEarmarkMonthOverridesJson(
            existing.monthOverridesJson,
          )
          if (snapshot.previousAmount === null) {
            delete overrides[snapshot.monthKey]
          } else {
            overrides[snapshot.monthKey] = Math.max(
              0,
              toMinorUnits(snapshot.previousAmount),
            )
          }
          ctx.db
            .update(cashflowEarmarks)
            .set({
              monthOverridesJson: serializeEarmarkMonthOverridesJson(overrides),
              updatedAt: now,
            })
            .where(eq(cashflowEarmarks.id, existing.id))
            .run()
        }
        break
      }

      case 'delete_earmark': {
        const prev = snapshot.previousRow
        ctx.db
          .insert(cashflowEarmarks)
          .values({
            id: prev.id,
            householdId: ctx.householdId,
            name: prev.name,
            targetAmountMinor: prev.targetAmountMinor,
            targetDate: prev.targetDate,
            monthlyContributionMinor: prev.monthlyContributionMinor,
            initialBalanceMinor: prev.initialBalanceMinor,
            startMonth: prev.startMonth,
            status: prev.status,
            monthOverridesJson: prev.monthOverridesJson,
            notes: prev.notes,
            createdAt: prev.createdAt,
            updatedAt: now,
          })
          .run()
        if (snapshot.unlinkedTransactionIds.length > 0) {
          ctx.db
            .update(normalizedTransactions)
            .set({ householdEarmarkId: prev.id, updatedAt: now })
            .where(
              and(
                eq(normalizedTransactions.householdId, ctx.householdId),
                inArray(
                  normalizedTransactions.id,
                  snapshot.unlinkedTransactionIds,
                ),
              ),
            )
            .run()
        }
        break
      }

      case 'update_household_settings': {
        if (snapshot.previousCashflow) {
          applyCashflowPatch(ctx, snapshot.previousCashflow, now)
        }
        if (snapshot.previousPlanning) {
          applyPlanningPatch(ctx, snapshot.previousPlanning, now)
        }
        break
      }

      case 'update_equity_grant': {
        const prev = snapshot.previousGrant
        ctx.db
          .update(equityGrants)
          .set({
            grantPriceMinor: prev.grantPriceMinor,
            grantPriceCurrency: prev.grantPriceCurrency,
            section102LockupDate: prev.section102LockupDate,
            vestedShares: prev.vestedShares,
            unvestedShares: prev.unvestedShares,
            soldShares: prev.soldShares,
            notes: prev.notes,
            updatedAt: now,
          })
          .where(
            and(
              eq(equityGrants.id, snapshot.grantRowId),
              eq(equityGrants.householdId, ctx.householdId),
            ),
          )
          .run()
        break
      }
    }

    if (existingExec) {
      ctx.db
        .update(proposalExecutions)
        .set({ status: 'undone', undoneAt: now })
        .where(
          and(
            eq(proposalExecutions.householdId, ctx.householdId),
            eq(proposalExecutions.proposalId, proposalId),
          ),
        )
        .run()
    } else {
      ctx.db
        .insert(proposalExecutions)
        .values({
          householdId: ctx.householdId,
          proposalId,
          status: 'undone',
          appliedAt: resolution.updatedAt,
          undoneAt: now,
          undoSnapshotJson: JSON.stringify(snapshot),
        })
        .run()
    }

    const revertedResolution: ProposalResolution = {
      status: 'reverted',
      updatedAt: now,
      selectedKeys: resolution.selectedKeys ?? resolution.appliedTransactionIds,
      resultSummary: 'השינויים בוטלו ושוחזרו למצב הקודם.',
    }

    persistResolutionInMessage(
      ctx,
      threadId,
      messageId,
      proposalId,
      revertedResolution,
    )

    return { alreadyUndone: false, resolution: revertedResolution }
  },
)
