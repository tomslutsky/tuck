import { randomUUID } from 'node:crypto'
import {
  computeSyncPlan,
  getIbkrConnection,
  getMonthlyCashFlow,
  getPlanningProfile,
  getPortfolioOverview,
  getTransactionsByIds,
  listCashflowEarmarks,
  listCategoryRules,
  listIbkrConnections,
  listTransactions,
} from '@famfin/backend'
import {
  FAMFIN_PROPOSAL_KIND,
  RAW_INGESTION_PROVIDERS,
  normalizeMerchantKey,
} from '@famfin/shared'
import type { RunQueryFn } from '@famfin/backend'
import type {
  CashflowSettingsPatch,
  DataSyncTargetItem,
  DeleteCategoryRuleProposal,
  DeleteEarmarkProposal,
  EarmarkProposalFields,
  EquityGrantDiffRow,
  EquityGrantPatch,
  PlanningProfilePatch,
  RawIngestionProvider,
  RuleImpactSampleTransaction,
  RunDataSyncProposal,
  SetCategoryTargetsProposal,
  SetEarmarkOverrideProposal,
  SettingDiffRow,
  UpdateEquityGrantProposal,
  UpdateHouseholdSettingsProposal,
  UpsertCategoryRuleProposal,
  UpsertEarmarkProposal,
} from '@famfin/shared'

import type {
  DataSyncTargetToken,
  ProposeCashflowTargetsInput,
  ProposeCategoryRuleInput,
  ProposeDataSyncInput,
  ProposeEarmarkChangeInput,
  ProposeEquityGrantUpdateInput,
  ProposeSettingsUpdateInput,
} from './server.ts'

export type {
  DataSyncTargetToken,
  ProposeCashflowTargetsInput,
  ProposeCategoryRuleInput,
  ProposeDataSyncInput,
  ProposeEarmarkChangeInput,
  ProposeEquityGrantUpdateInput,
  ProposeSettingsUpdateInput,
}

const PROVIDER_LABELS_HE: Record<RawIngestionProvider, string> = {
  hapoalim: 'בנק הפועלים',
  leumi: 'בנק לאומי',
  discount: 'בנק דיסקונט',
  mizrahi: 'מזרחי טפחות',
  otsarHahayal: 'אוצר החייל',
  mercantile: 'מרכנתיל',
  beinleumi: 'הבינלאומי',
  massad: 'מסד',
  yahav: 'בנק יהב',
  oneZero: 'וואן זירו',
  pagi: 'פאג״י',
  visaCal: 'כאל (Visa Cal)',
  max: 'מקס (Max)',
  isracard: 'ישראכרט',
  amex: 'אמריקן אקספרס',
  beyahadBishvilha: 'ביחד בשבילך',
  behatsdaa: 'בהצדעה',
}

function normalizeCurrencyCode(currency: string | undefined) {
  const trimmed = (currency ?? 'ILS').trim()
  if (!trimmed || trimmed === '₪' || trimmed.toUpperCase() === 'NIS') {
    return 'ILS'
  }
  return trimmed.toUpperCase()
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

export function buildCategoryRuleProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeCategoryRuleInput,
): UpsertCategoryRuleProposal | DeleteCategoryRuleProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')

  const rules = runQuery(listCategoryRules)
  const allTxns = runQuery(listTransactions, { limit: 500 })

  const sampleForKey = (
    matchKey: string,
  ): {
    affectedCount: number
    sampleTransactions: Array<RuleImpactSampleTransaction>
  } => {
    const matched = allTxns.filter(
      (tx) => normalizeMerchantKey(tx.description, tx.memo) === matchKey,
    )
    return {
      affectedCount: matched.length,
      sampleTransactions: matched.slice(0, 5).map((tx) => ({
        date: tx.date,
        description: redact(tx.description),
        chargedAmount: tx.chargedAmount,
        chargedCurrency: normalizeCurrencyCode(
          tx.chargedCurrency ?? tx.originalCurrency,
        ),
        currentCategory:
          tx.household?.category ??
          tx.autoCategory ??
          tx.providerCategory ??
          'לא מסווג',
      })),
    }
  }

  if (input.mode === 'delete') {
    const normalizedInputKey = input.matchKey
      ? normalizeMerchantKey(input.matchKey)
      : undefined
    const targetRule = input.ruleId
      ? rules.find((r) => r.id === input.ruleId)
      : normalizedInputKey
        ? rules.find(
            (r) =>
              r.matchKey === normalizedInputKey ||
              r.matchKey === input.matchKey?.trim().toLowerCase(),
          )
        : undefined
    if (!targetRule) {
      throw new Error('Category rule not found')
    }
    const { affectedCount, sampleTransactions } = sampleForKey(
      targetRule.matchKey,
    )
    return {
      kind: FAMFIN_PROPOSAL_KIND,
      action: 'delete_category_rule',
      proposalId: randomUUID(),
      reason,
      summary: `מחיקת כלל סיווג עבור ${redact(targetRule.sampleDescription)}`,
      ruleId: targetRule.id,
      matchKey: targetRule.matchKey,
      sampleDescription: redact(targetRule.sampleDescription),
      category: targetRule.category,
      excluded: Boolean(targetRule.excluded),
      affectedCount,
      sampleTransactions,
    }
  }

  const category = input.category?.trim()
  if (!category) {
    throw new Error('Category is required when upserting a category rule')
  }

  let matchKey = input.matchKey ? normalizeMerchantKey(input.matchKey) : ''
  let sampleDescription = ''

  if (input.transactionId) {
    const [tx] = runQuery(getTransactionsByIds, {
      transactionIds: [input.transactionId.trim()],
    })
    if (!tx) {
      throw new Error(`Transaction not found: ${input.transactionId}`)
    }
    matchKey = normalizeMerchantKey(tx.description, tx.memo)
    if (!matchKey) {
      throw new Error('Could not derive a merchant key from this transaction')
    }
    sampleDescription =
      tx.memo && matchKey.includes(' | ')
        ? `${redact(tx.description)} (${redact(matchKey.split(' | ')[1])})`
        : redact(tx.description)
  } else if (matchKey) {
    sampleDescription = redact(input.matchKey ?? matchKey)
  } else {
    throw new Error(
      'Provide either transactionId or matchKey when upserting a category rule',
    )
  }

  const existing = rules.find((r) => r.matchKey === matchKey)
  const { affectedCount, sampleTransactions } = sampleForKey(matchKey)
  const excluded = Boolean(input.excluded)

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'upsert_category_rule',
    proposalId: randomUUID(),
    reason,
    summary: `${existing ? 'עדכון' : 'יצירת'} כלל סיווג: ${sampleDescription} → ${category}`,
    mode: existing ? 'update' : 'create',
    matchKey,
    sampleDescription,
    category,
    excluded,
    previousCategory: existing?.category ?? null,
    previousExcluded: existing ? Boolean(existing.excluded) : null,
    affectedCount,
    sampleTransactions,
  }
}

export function buildCashflowTargetsProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeCashflowTargetsInput,
): SetCategoryTargetsProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')
  if (input.updates.length === 0) {
    throw new Error('At least one category target update is required')
  }
  if (input.updates.length > 50) {
    throw new Error('Cannot propose more than 50 category targets at once')
  }

  const cf = runQuery(getMonthlyCashFlow, {})
  const categoryStats = new Map(
    cf.categories.map((c) => [
      c.category,
      { avg3m: c.avg3m, actual: c.amount },
    ]),
  )

  const seen = new Set<string>()
  const items = input.updates.map((upd) => {
    const cat = upd.category.trim()
    if (!cat) throw new Error('Category name cannot be empty')
    if (seen.has(cat)) throw new Error(`Duplicate category target: ${cat}`)
    seen.add(cat)
    const stats = categoryStats.get(cat)
    const currentTarget =
      cat in cf.settings.categoryTargets
        ? cf.settings.categoryTargets[cat]
        : null
    const proposedTarget =
      upd.targetAmount === null || upd.targetAmount <= 0
        ? null
        : round2(upd.targetAmount)
    return {
      category: cat,
      currentTarget,
      proposedTarget,
      avg3m: round2(stats?.avg3m ?? 0),
      currentMonthSpend: round2(stats?.actual ?? 0),
    }
  })

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'set_category_targets',
    proposalId: randomUUID(),
    reason,
    summary: `${reason} (${items.length} קטגוריות)`,
    items,
  }
}

export function buildEarmarkChangeProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeEarmarkChangeInput,
):
  | UpsertEarmarkProposal
  | SetEarmarkOverrideProposal
  | DeleteEarmarkProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')

  const cf = runQuery(getMonthlyCashFlow, {})
  const earmarks = runQuery(listCashflowEarmarks)

  if (input.operation === 'delete') {
    if (!input.earmarkId) {
      throw new Error('earmarkId is required to delete an earmark')
    }
    const existing = earmarks.find((e) => e.id === input.earmarkId)
    if (!existing) throw new Error(`Earmark not found: ${input.earmarkId}`)

    const cfItem = cf.earmarks.items.find((i) => i.id === existing.id)
    const allTxns = runQuery(listTransactions, { limit: 500 })
    const linkedTransactionCount = allTxns.filter(
      (t) => t.household?.earmarkId === existing.id,
    ).length

    return {
      kind: FAMFIN_PROPOSAL_KIND,
      action: 'delete_earmark',
      proposalId: randomUUID(),
      reason,
      summary: `מחיקת מעטפה ״${redact(existing.name)}״`,
      earmarkId: existing.id,
      earmarkName: redact(existing.name),
      monthlyContribution: existing.monthlyContribution,
      accruedBalance: cfItem?.accruedBalance ?? existing.initialBalance,
      linkedTransactionCount,
    }
  }

  if (input.operation === 'override_month') {
    if (!input.earmarkId || !input.monthKey) {
      throw new Error(
        'earmarkId and monthKey (YYYY-MM) are required for override_month',
      )
    }
    const existing = earmarks.find((e) => e.id === input.earmarkId)
    if (!existing) throw new Error(`Earmark not found: ${input.earmarkId}`)

    const beforeAmount =
      input.monthKey in existing.monthOverrides
        ? existing.monthOverrides[input.monthKey]
        : null
    const afterAmount =
      input.overrideAmount === undefined || input.overrideAmount === null
        ? null
        : Math.max(0, round2(input.overrideAmount))

    return {
      kind: FAMFIN_PROPOSAL_KIND,
      action: 'set_earmark_override',
      proposalId: randomUUID(),
      reason,
      summary: `שינוי הפקדת ״${redact(existing.name)}״ לחודש ${input.monthKey}`,
      earmarkId: existing.id,
      earmarkName: redact(existing.name),
      monthKey: input.monthKey,
      regularMonthlyContribution: existing.monthlyContribution,
      beforeAmount,
      afterAmount,
    }
  }

  // operation === 'upsert'
  const existing = input.earmarkId
    ? earmarks.find((e) => e.id === input.earmarkId)
    : undefined
  if (input.earmarkId && !existing) {
    throw new Error(`Earmark not found: ${input.earmarkId}`)
  }

  const before: EarmarkProposalFields | null = existing
    ? {
        name: redact(existing.name),
        monthlyContribution: existing.monthlyContribution,
        targetAmount: existing.targetAmount ?? null,
        targetDate: existing.targetDate ?? null,
        initialBalance: existing.initialBalance,
        startMonth: existing.startMonth,
        status: existing.status,
        notes: existing.notes ? redact(existing.notes) : null,
      }
    : null

  const name = redact((input.name ?? existing?.name ?? '').trim())
  if (!name) throw new Error('Earmark name is required')
  const monthlyContribution =
    input.monthlyContribution !== undefined
      ? Math.max(0, round2(input.monthlyContribution))
      : existing?.monthlyContribution
  if (monthlyContribution === undefined) {
    throw new Error('monthlyContribution is required when creating an earmark')
  }

  const after: EarmarkProposalFields = {
    name,
    monthlyContribution,
    targetAmount:
      input.targetAmount !== undefined
        ? input.targetAmount === null || input.targetAmount <= 0
          ? null
          : round2(input.targetAmount)
        : (existing?.targetAmount ?? null),
    targetDate:
      input.targetDate !== undefined
        ? input.targetDate?.trim() || null
        : (existing?.targetDate ?? null),
    initialBalance:
      input.initialBalance !== undefined
        ? Math.max(0, round2(input.initialBalance))
        : (existing?.initialBalance ?? 0),
    startMonth: input.startMonth ?? existing?.startMonth ?? cf.monthKey,
    status: input.status ?? existing?.status ?? 'active',
    notes:
      input.notes !== undefined
        ? input.notes
          ? redact(input.notes) || null
          : null
        : existing?.notes
          ? redact(existing.notes)
          : null,
  }

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'upsert_earmark',
    proposalId: randomUUID(),
    reason,
    summary: existing
      ? `עדכון מעטפה ״${after.name}״`
      : `יצירת מעטפה חדשה ״${after.name}״`,
    mode: existing ? 'update' : 'create',
    ...(existing ? { earmarkId: existing.id } : {}),
    before,
    after,
  }
}

export function buildSettingsUpdateProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeSettingsUpdateInput,
): UpdateHouseholdSettingsProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')

  const cf = runQuery(getMonthlyCashFlow, {})
  const profile = runQuery(getPlanningProfile)

  const cashflowPatch: CashflowSettingsPatch = {}
  const planningPatch: PlanningProfilePatch = {}
  const diffs: Array<SettingDiffRow> = []

  if (input.emergencyFloor !== undefined) {
    cashflowPatch.emergencyFloor = Math.max(0, round2(input.emergencyFloor))
    diffs.push({
      key: 'emergencyFloor',
      label: 'רצפת מזומן לחירום',
      section: 'cashflow',
      before: cf.settings.emergencyFloor,
      after: cashflowPatch.emergencyFloor,
      unit: 'ils',
    })
  }
  if (input.expectedSalaryDay !== undefined) {
    cashflowPatch.expectedSalaryDay = Math.max(
      1,
      Math.min(31, Math.round(input.expectedSalaryDay)),
    )
    diffs.push({
      key: 'expectedSalaryDay',
      label: 'יום משכורת צפוי',
      section: 'cashflow',
      before: cf.settings.expectedSalaryDay,
      after: cashflowPatch.expectedSalaryDay,
      unit: 'day',
    })
  }
  if (input.expectedMonthlyIncome !== undefined) {
    cashflowPatch.expectedMonthlyIncome =
      input.expectedMonthlyIncome === null
        ? null
        : Math.max(0, round2(input.expectedMonthlyIncome))
    diffs.push({
      key: 'expectedMonthlyIncome',
      label: 'הכנסה חודשית צפויה',
      section: 'cashflow',
      before: cf.settings.expectedMonthlyIncome,
      after: cashflowPatch.expectedMonthlyIncome,
      unit: 'ils',
    })
  }
  if (input.variableBudget !== undefined) {
    cashflowPatch.variableBudget =
      input.variableBudget === null
        ? null
        : Math.max(0, round2(input.variableBudget))
    diffs.push({
      key: 'variableBudget',
      label: 'תקציב הוצאות משתנות',
      section: 'cashflow',
      before: cf.settings.variableBudget,
      after: cashflowPatch.variableBudget,
      unit: 'ils',
    })
  }
  if (input.plannedSavings !== undefined) {
    cashflowPatch.plannedSavings =
      input.plannedSavings === null
        ? null
        : Math.max(0, round2(input.plannedSavings))
    diffs.push({
      key: 'plannedSavings',
      label: 'חיסכון חודשי מתוכנן',
      section: 'cashflow',
      before: cf.settings.plannedSavings,
      after: cashflowPatch.plannedSavings,
      unit: 'ils',
    })
  }

  if (input.currentMonthlyRent !== undefined) {
    planningPatch.currentMonthlyRent =
      input.currentMonthlyRent === null
        ? null
        : Math.max(0, round2(input.currentMonthlyRent))
    diffs.push({
      key: 'currentMonthlyRent',
      label: 'שכר דירה חודשי נוכחי',
      section: 'planning',
      before: profile.currentMonthlyRent ?? null,
      after: planningPatch.currentMonthlyRent,
      unit: 'ils',
    })
  }
  if (input.marginalTaxRatePct !== undefined) {
    planningPatch.marginalTaxRatePct = round2(input.marginalTaxRatePct)
    diffs.push({
      key: 'marginalTaxRatePct',
      label: 'מס שולי',
      section: 'planning',
      before: profile.marginalTaxRatePct,
      after: planningPatch.marginalTaxRatePct,
      unit: 'pct',
    })
  }
  if (input.includeSurtax !== undefined) {
    planningPatch.includeSurtax = input.includeSurtax
    diffs.push({
      key: 'includeSurtax',
      label: 'כלול מס יסף (3%)',
      section: 'planning',
      before: profile.includeSurtax,
      after: planningPatch.includeSurtax,
      unit: 'boolean',
    })
  }
  if (input.capitalGainsTaxRatePct !== undefined) {
    planningPatch.capitalGainsTaxRatePct = round2(input.capitalGainsTaxRatePct)
    diffs.push({
      key: 'capitalGainsTaxRatePct',
      label: 'מס רווחי הון',
      section: 'planning',
      before: profile.capitalGainsTaxRatePct,
      after: planningPatch.capitalGainsTaxRatePct,
      unit: 'pct',
    })
  }
  if (input.gemelEffectiveTaxRatePct !== undefined) {
    planningPatch.gemelEffectiveTaxRatePct = round2(
      input.gemelEffectiveTaxRatePct,
    )
    diffs.push({
      key: 'gemelEffectiveTaxRatePct',
      label: 'מס אפקטיבי גמל להשקעה',
      section: 'planning',
      before: profile.gemelEffectiveTaxRatePct,
      after: planningPatch.gemelEffectiveTaxRatePct,
      unit: 'pct',
    })
  }

  if (diffs.length === 0) {
    throw new Error('At least one setting field must be provided')
  }

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'update_household_settings',
    proposalId: randomUUID(),
    reason,
    summary: `${reason} (${diffs.length} הגדרות)`,
    diffs,
    ...(Object.keys(cashflowPatch).length > 0 ? { cashflowPatch } : {}),
    ...(Object.keys(planningPatch).length > 0 ? { planningPatch } : {}),
  }
}

export function buildDataSyncProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeDataSyncInput,
): RunDataSyncProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')
  if (input.targets.length === 0) {
    throw new Error('At least one sync target is required')
  }

  const syncPlan = runQuery(computeSyncPlan, {})
  const portfolio = runQuery(getPortfolioOverview)
  const ibkrConnections = runQuery(listIbkrConnections).filter((c) => c.enabled)
  const ibkrFallback = runQuery(getIbkrConnection)
  const enabledBankConnections = (syncPlan.connections ?? []).filter(
    (c) => c.enabled,
  )

  const planByProvider = new Map(
    syncPlan.providers.map((p) => [p.provider, p]),
  )
  const bankConnsByProvider = new Map<
    string,
    Array<(typeof enabledBankConnections)[number]>
  >()
  for (const conn of enabledBankConnections) {
    const list = bankConnsByProvider.get(conn.provider) ?? []
    list.push(conn)
    bankConnsByProvider.set(conn.provider, list)
  }

  const formatBankConnLabel = (
    provider: string,
    label: string,
    index: number,
    totalForProvider: number,
  ) => {
    const base = PROVIDER_LABELS_HE[provider] ?? provider
    const trimmed = redact(label.trim())
    if (totalForProvider > 1) {
      return trimmed ? `${base} · ${trimmed}` : `${base} #${index + 1}`
    }
    return trimmed ? `${base} · ${trimmed}` : base
  }

  const providerSet = new Set<string>(RAW_INGESTION_PROVIDERS)

  const items: Array<DataSyncTargetItem> = []
  const seen = new Set<string>()
  const addItem = (item: DataSyncTargetItem) => {
    if (seen.has(item.targetId)) return
    seen.add(item.targetId)
    items.push(item)
  }

  const latestBoiDate = portfolio.fxRates[0]?.reportDate
  const latestQuoteDate = portfolio.symbolPrices[0]?.reportDate

  for (const token of input.targets) {
    if (token === 'boi_fx') {
      addItem({
        targetId: 'boi_fx',
        kind: 'boi_fx',
        label: 'שערי מט״ח (בנק ישראל)',
        lastSyncAt: latestBoiDate,
        detail: latestBoiDate ? `עדכון אחרון: ${latestBoiDate}` : 'טרם סונכרן',
      })
    } else if (token === 'yahoo_prices') {
      addItem({
        targetId: 'yahoo_prices',
        kind: 'yahoo_prices',
        label: 'מחירי ניירות ערך (Yahoo Finance)',
        lastSyncAt: latestQuoteDate,
        detail: latestQuoteDate
          ? `עדכון אחרון: ${latestQuoteDate}`
          : 'טרם סונכרן',
      })
    } else if (token === 'ibkr') {
      if (ibkrConnections.length > 0) {
        ibkrConnections.forEach((conn, idx) => {
          const base = 'Interactive Brokers (Flex)'
          const redactedLabel = redact(conn.label.trim())
          const label =
            ibkrConnections.length > 1
              ? redactedLabel
                ? `${base} · ${redactedLabel}`
                : `${base} #${idx + 1}`
              : base
          addItem({
            targetId:
              ibkrConnections.length > 1 ? `ibkr:${conn.id}` : 'ibkr',
            kind: 'ibkr',
            connectionId: conn.id,
            label,
            lastSyncAt: conn.lastSyncAt
              ? new Date(conn.lastSyncAt).toISOString()
              : undefined,
            detail: conn.lastSyncAt
              ? `סנכרון אחרון: ${new Date(conn.lastSyncAt).toISOString().slice(0, 10)}`
              : 'מחובר — טרם סונכרן',
          })
        })
      } else {
        addItem({
          targetId: 'ibkr',
          kind: 'ibkr',
          label: 'Interactive Brokers (Flex)',
          lastSyncAt: ibkrFallback?.lastSyncAt
            ? new Date(ibkrFallback.lastSyncAt).toISOString()
            : undefined,
          detail: ibkrFallback
            ? ibkrFallback.lastSyncAt
              ? `סנכרון אחרון: ${new Date(ibkrFallback.lastSyncAt).toISOString().slice(0, 10)}`
              : 'מחובר — טרם סונכרן'
            : 'לא מוגדר חיבור IBKR',
        })
      }
    } else if (token === 'all_banks') {
      if (enabledBankConnections.length > 0) {
        for (const [provider, conns] of bankConnsByProvider) {
          conns.forEach((conn, idx) => {
            addItem({
              targetId: `bank:${provider}:${conn.connectionId}`,
              kind: 'bank',
              provider: conn.provider,
              connectionId: conn.connectionId,
              label: formatBankConnLabel(
                provider,
                conn.label,
                idx,
                conns.length,
              ),
              lastSyncAt: conn.lastSuccessfulSyncAt
                ? new Date(conn.lastSuccessfulSyncAt).toISOString()
                : undefined,
              detail: conn.latestCoveredDate
                ? `כיסוי עד ${conn.latestCoveredDate}`
                : 'טרם סונכרן',
            })
          })
        }
      } else {
        for (const p of syncPlan.providers) {
          if (!p.lastSuccessfulSyncAt && !p.latestCoveredDate) continue
          addItem({
            targetId: `bank:${p.provider}`,
            kind: 'bank',
            provider: p.provider,
            label: PROVIDER_LABELS_HE[p.provider] ?? p.provider,
            lastSyncAt: p.lastSuccessfulSyncAt
              ? new Date(p.lastSuccessfulSyncAt).toISOString()
              : undefined,
            detail: p.latestCoveredDate
              ? `כיסוי עד ${p.latestCoveredDate}`
              : 'טרם סונכרן',
          })
        }
      }
    } else if (providerSet.has(token)) {
      const provider = token as RawIngestionProvider
      const conns = bankConnsByProvider.get(provider) ?? []
      if (conns.length > 0) {
        conns.forEach((conn, idx) => {
          addItem({
            targetId:
              conns.length > 1
                ? `bank:${provider}:${conn.connectionId}`
                : `bank:${provider}`,
            kind: 'bank',
            provider,
            connectionId: conn.connectionId,
            label: formatBankConnLabel(
              provider,
              conn.label,
              idx,
              conns.length,
            ),
            lastSyncAt: conn.lastSuccessfulSyncAt
              ? new Date(conn.lastSuccessfulSyncAt).toISOString()
              : undefined,
            detail: conn.latestCoveredDate
              ? `כיסוי עד ${conn.latestCoveredDate}`
              : 'טרם סונכרן',
          })
        })
      } else {
        const p = planByProvider.get(provider)
        addItem({
          targetId: `bank:${provider}`,
          kind: 'bank',
          provider,
          label: PROVIDER_LABELS_HE[provider] ?? provider,
          lastSyncAt: p?.lastSuccessfulSyncAt
            ? new Date(p.lastSuccessfulSyncAt).toISOString()
            : undefined,
          detail: p?.latestCoveredDate
            ? `כיסוי עד ${p.latestCoveredDate}`
            : 'טרם סונכרן',
        })
      }
    } else {
      throw new Error(`Unsupported sync target: ${String(token)}`)
    }
  }

  if (items.length === 0) {
    throw new Error('No connected sync targets matched the request')
  }

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'run_data_sync',
    proposalId: randomUUID(),
    reason,
    summary: `${reason} (${items.length} מקורות)`,
    items,
  }
}

export function buildEquityGrantUpdateProposal(
  runQuery: RunQueryFn,
  redact: (text: string) => string,
  input: ProposeEquityGrantUpdateInput,
): UpdateEquityGrantProposal {
  const reason = redact(input.reason)
  if (!reason) throw new Error('Proposal reason is required')

  const portfolio = runQuery(getPortfolioOverview)
  const grant = portfolio.equityGrants.find(
    (g) => g.id === input.grantRowId.trim(),
  )
  if (!grant) {
    throw new Error(`Equity grant not found: ${input.grantRowId}`)
  }
  const sortedGrantIds = Array.from(
    new Set(portfolio.equityGrants.map((g) => g.grantId.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b))
  const grantIndex = sortedGrantIds.indexOf(grant.grantId.trim())
  const grantAlias = `grant #${grantIndex + 1}`

  const patch: EquityGrantPatch = {}
  const diffs: Array<EquityGrantDiffRow> = []
  const effectiveCurrency = (
    input.grantPriceCurrency ??
    grant.grantPriceCurrency ??
    'USD'
  ).toUpperCase()

  if (input.grantPrice !== undefined) {
    patch.grantPrice =
      input.grantPrice === null ? null : Math.max(0, round2(input.grantPrice))
    diffs.push({
      key: 'grantPrice',
      label: 'מחיר הענקה (Section 102)',
      before: grant.grantPrice ?? null,
      after: patch.grantPrice,
      unit: 'currency',
      currency: effectiveCurrency,
    })
  }
  if (input.grantPriceCurrency !== undefined) {
    patch.grantPriceCurrency =
      input.grantPriceCurrency === null
        ? null
        : input.grantPriceCurrency.trim().toUpperCase() || null
    diffs.push({
      key: 'grantPriceCurrency',
      label: 'מטבע מחיר הענקה',
      before: grant.grantPriceCurrency ?? null,
      after: patch.grantPriceCurrency,
      unit: 'text',
    })
  }
  if (input.section102LockupDate !== undefined) {
    patch.section102LockupDate =
      input.section102LockupDate === null
        ? null
        : input.section102LockupDate.trim() || null
    diffs.push({
      key: 'section102LockupDate',
      label: 'תאריך שחרור 102',
      before: grant.section102LockupDate ?? null,
      after: patch.section102LockupDate,
      unit: 'date',
    })
  }
  if (input.vestedShares !== undefined) {
    patch.vestedShares = Math.max(0, input.vestedShares)
    diffs.push({
      key: 'vestedShares',
      label: 'מניות שהבשילו',
      before: grant.vestedShares,
      after: patch.vestedShares,
      unit: 'shares',
    })
  }
  if (input.unvestedShares !== undefined) {
    patch.unvestedShares = Math.max(0, input.unvestedShares)
    diffs.push({
      key: 'unvestedShares',
      label: 'מניות שטרם הבשילו',
      before: grant.unvestedShares,
      after: patch.unvestedShares,
      unit: 'shares',
    })
  }
  if (input.soldShares !== undefined) {
    patch.soldShares = Math.max(0, input.soldShares)
    diffs.push({
      key: 'soldShares',
      label: 'מניות שנמכרו',
      before: grant.soldShares,
      after: patch.soldShares,
      unit: 'shares',
    })
  }
  if (input.notes !== undefined) {
    patch.notes = input.notes === null ? null : redact(input.notes) || null
    diffs.push({
      key: 'notes',
      label: 'הערות',
      before: grant.notes ? redact(grant.notes) : null,
      after: patch.notes,
      unit: 'text',
    })
  }

  if (diffs.length === 0) {
    throw new Error('At least one equity grant field must be provided')
  }

  return {
    kind: FAMFIN_PROPOSAL_KIND,
    action: 'update_equity_grant',
    proposalId: randomUUID(),
    reason,
    summary: `עדכון מענק ${grant.employerSymbol} (${grantAlias})`,
    grantRowId: grant.id,
    grantAlias,
    employerSymbol: grant.employerSymbol,
    grantType: grant.grantType,
    diffs,
    patch,
  }
}
