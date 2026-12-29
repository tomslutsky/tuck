import { Check, X } from 'lucide-react'
import {
  CheckableProposalList,
  FieldDiffList,
  ImpactPreviewStrip,
} from '~/components/proposals/ProposalPrimitives'
import { Badge } from '~/components/ui/badge'
import { Spinner } from '~/components/ui/spinner'
import type { ReactNode } from 'react'
import type {
  AssistantProposal,
  BatchUpdateTransactionsProposal,
  DeleteCategoryRuleProposal,
  DeleteEarmarkProposal,
  EarmarkProposalFields,
  RunDataSyncProposal,
  SetCategoryTargetsProposal,
  SetEarmarkOverrideProposal,
  SettingDiffRow,
  TransactionUpdateProposalItem,
  UpdateEquityGrantProposal,
  UpdateHouseholdSettingsProposal,
  UpsertCategoryRuleProposal,
  UpsertEarmarkProposal,
} from '@famfin/shared'
import type { SyncItemRunState } from '~/lib/proposalExecutor'

export function formatAmount(amount: number, currency = 'ILS') {
  const code = currency.toUpperCase()
  const abs = Math.abs(amount)
  const formatted = new Intl.NumberFormat('he-IL', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs)
  const sign = amount < 0 ? '-' : amount > 0 ? '+' : ''
  const symbol =
    code === 'ILS' || code === '₪'
      ? '₪'
      : code === 'USD'
        ? '$'
        : code === 'EUR'
          ? '€'
          : `${code} `
  return `${sign}${symbol}${formatted}`
}

function formatUnsignedIls(amount: number) {
  const formatted = new Intl.NumberFormat('he-IL', {
    maximumFractionDigits: 0,
  }).format(Math.abs(amount))
  return `₪${formatted}`
}

function formatShortDate(isoDate: string) {
  const dayPart = isoDate.slice(0, 10)
  const [y, m, d] = dayPart.split('-')
  if (!y || !m || !d) return dayPart
  return `${d}/${m}/${y.slice(-2)}`
}

function countLabel(count: number, singular: string, plural: string) {
  return count === 1 ? singular : `${count} ${plural}`
}

function describeTransactionChanges(item: TransactionUpdateProposalItem) {
  const labels: Array<string> = []
  const { patch, before, after } = item

  if (patch.oneOff !== undefined) {
    labels.push(patch.oneOff ? 'חד-פעמי (מחוץ לתזרים)' : 'הסרת חד-פעמי')
  }
  if (patch.category !== undefined) {
    labels.push(
      after.category !== before.category && before.category !== 'לא מסווג'
        ? `${before.category} ← ${after.category}`
        : `קטגוריה: ${after.category}`,
    )
  }
  if (patch.excluded !== undefined) {
    labels.push(patch.excluded ? 'מוחרג מתזרים' : 'כלול בתזרים')
  }
  if (patch.earmarkId !== undefined) {
    labels.push(
      after.earmarkName ? `מעטפה: ${after.earmarkName}` : 'הסרת מעטפה',
    )
  }
  if (patch.notes !== undefined) {
    labels.push(after.notes ? `הערה: ${after.notes}` : 'הסרת הערה')
  }

  return labels
}

function formatSettingValue(
  value: number | boolean | null,
  unit: SettingDiffRow['unit'],
) {
  if (value === null) return 'ללא'
  if (unit === 'boolean') return value ? 'כן' : 'לא'
  if (unit === 'pct') return <bdi dir="ltr">{`${value}%`}</bdi>
  if (unit === 'day') return `יום ${value} בחודש`
  return <bdi dir="ltr">{formatUnsignedIls(Number(value))}</bdi>
}

function formatEarmarkStatus(status: EarmarkProposalFields['status']) {
  switch (status) {
    case 'active':
      return 'פעילה'
    case 'paused':
      return 'מושהית'
    case 'completed':
      return 'הושלמה'
  }
}

export interface ProposalBodyContext<T extends AssistantProposal> {
  proposal: T
  selectedKeys: ReadonlySet<string>
  isResolved: boolean
  isBusy: boolean
  onToggleKey: (key: string, checked: boolean) => void
  onToggleAll: () => void
  syncStates?: Record<string, { state: SyncItemRunState; detail?: string }>
}

export interface ProposalCardRenderer<T extends AssistantProposal> {
  approveLabel: (proposal: T, selectedKeys: ReadonlySet<string>) => string
  approveVariant?: 'default' | 'destructive'
  getSelectableKeys?: (proposal: T) => Array<string>
  renderSubtitle?: (
    proposal: T,
    selectedKeys: ReadonlySet<string>,
  ) => ReactNode
  renderBody: (ctx: ProposalBodyContext<T>) => ReactNode
}

type RendererMap = {
  [K in AssistantProposal['action']]: ProposalCardRenderer<
    Extract<AssistantProposal, { action: K }>
  >
}

const PROPOSAL_RENDERERS: RendererMap = {
  batch_update_transactions: {
    getSelectableKeys: (p: BatchUpdateTransactionsProposal) =>
      p.items.map((i) => i.transactionId),
    approveLabel: (_p, selected) =>
      `אישור ועדכון (${countLabel(selected.size, 'תנועה אחת', 'תנועות')})`,
    renderSubtitle: (p, selected) => {
      const activeItems = p.items.filter((i) => selected.has(i.transactionId))
      const totalIls =
        Math.round(activeItems.reduce((acc, i) => acc + i.amountIls, 0) * 100) /
        100
      return (
        <span className="tabular-nums">
          {countLabel(activeItems.length, 'תנועה אחת', 'תנועות')} בסך{' '}
          <bdi dir="ltr">{formatAmount(totalIls, 'ILS')}</bdi>
        </span>
      )
    },
    renderBody: ({
      proposal,
      selectedKeys,
      isResolved,
      isBusy,
      onToggleKey,
      onToggleAll,
    }) => (
      <CheckableProposalList
        proposalId={proposal.proposalId}
        selectedKeys={selectedKeys}
        disabled={isResolved || isBusy}
        onToggleKey={onToggleKey}
        onToggleAll={onToggleAll}
        items={proposal.items.map((item) => ({
          key: item.transactionId,
          title: item.description,
          trailing: (
            <span className="text-xs font-medium tabular-nums text-foreground">
              <bdi dir="ltr">
                {formatAmount(item.chargedAmount, item.chargedCurrency)}
              </bdi>
            </span>
          ),
          meta: (
            <>
              <span className="tabular-nums">{formatShortDate(item.date)}</span>
              {describeTransactionChanges(item).map((label) => (
                <Badge
                  key={label}
                  variant="secondary"
                  className="h-4 px-1.5 text-[10px] font-normal"
                >
                  {label}
                </Badge>
              ))}
            </>
          ),
        }))}
      />
    ),
  },

  upsert_category_rule: {
    approveLabel: (p: UpsertCategoryRuleProposal) =>
      p.mode === 'create' ? 'שמירת כלל סיווג' : 'עדכון כלל סיווג',
    renderSubtitle: (p) =>
      p.mode === 'create' ? 'כלל סיווג אוטומטי חדש' : 'עדכון כלל סיווג קיים',
    renderBody: ({ proposal }) => (
      <div className="flex flex-col gap-2">
        <FieldDiffList
          items={[
            {
              key: 'category',
              label: `בית עסק: ${proposal.sampleDescription}`,
              before: proposal.previousCategory ?? 'סיווג אוטומטי',
              after: proposal.excluded
                ? `${proposal.category} (מוחרג)`
                : proposal.category,
            },
          ]}
        />
        <ImpactPreviewStrip
          headline="החלה אוטומטית על תנועות עתידיות וקיימות"
          badgeText={`ישפיע על ${countLabel(proposal.affectedCount, 'תנועה אחת', 'תנועות')}`}
          samples={proposal.sampleTransactions.map((s, idx) => ({
            key: `${s.date}-${idx}`,
            title: s.description,
            subtitle: `${formatShortDate(s.date)} (${s.currentCategory})`,
            amount: formatAmount(s.chargedAmount, s.chargedCurrency),
          }))}
        />
      </div>
    ),
  },

  delete_category_rule: {
    approveLabel: () => 'מחיקת כלל',
    approveVariant: 'destructive',
    renderSubtitle: (p: DeleteCategoryRuleProposal) =>
      `הסרת כלל הסיווג עבור ${p.sampleDescription}`,
    renderBody: ({ proposal }) => (
      <ImpactPreviewStrip
        headline={`הכלל ״${proposal.sampleDescription} ← ${proposal.category}״ יימחק והתנועות יחזרו לסיווג אוטומטי`}
        badgeText={`${countLabel(proposal.affectedCount, 'תנועה מושפעת', 'תנועות מושפעות')}`}
        badgeVariant="destructive"
        samples={proposal.sampleTransactions.map((s, idx) => ({
          key: `${s.date}-${idx}`,
          title: s.description,
          subtitle: formatShortDate(s.date),
          amount: formatAmount(s.chargedAmount, s.chargedCurrency),
        }))}
      />
    ),
  },

  set_category_targets: {
    getSelectableKeys: (p: SetCategoryTargetsProposal) =>
      p.items.map((i) => i.category),
    approveLabel: (_p, selected) =>
      `עדכון ${countLabel(selected.size, 'יעד אחד', 'יעדים')}`,
    renderSubtitle: (p, selected) => {
      const active = p.items.filter((i) => selected.has(i.category))
      const totalTarget = active.reduce(
        (acc, i) => acc + (i.proposedTarget ?? 0),
        0,
      )
      return (
        <span className="tabular-nums">
          {countLabel(active.length, 'קטגוריה אחת', 'קטגוריות')} · סה״כ יעד{' '}
          <bdi dir="ltr">{formatUnsignedIls(totalTarget)}</bdi>
        </span>
      )
    },
    renderBody: ({
      proposal,
      selectedKeys,
      isResolved,
      isBusy,
      onToggleKey,
      onToggleAll,
    }) => (
      <CheckableProposalList
        proposalId={proposal.proposalId}
        selectedKeys={selectedKeys}
        disabled={isResolved || isBusy}
        onToggleKey={onToggleKey}
        onToggleAll={onToggleAll}
        items={proposal.items.map((item) => ({
          key: item.category,
          title: item.category,
          trailing: (
            <div className="flex items-center gap-1.5 text-xs font-medium tabular-nums">
              <span className="text-muted-foreground">
                {item.currentTarget !== null ? (
                  <bdi dir="ltr">{formatUnsignedIls(item.currentTarget)}</bdi>
                ) : (
                  'ללא יעד'
                )}
              </span>
              <span aria-hidden className="text-muted-foreground/70">
                ←
              </span>
              <span className="text-foreground">
                {item.proposedTarget !== null ? (
                  <bdi dir="ltr">{formatUnsignedIls(item.proposedTarget)}</bdi>
                ) : (
                  'ללא יעד'
                )}
              </span>
            </div>
          ),
          meta: (
            <span className="tabular-nums">
              ממוצע 3 חודשים:{' '}
              <bdi dir="ltr">{formatUnsignedIls(item.avg3m)}</bdi> · החודש:{' '}
              <bdi dir="ltr">{formatUnsignedIls(item.currentMonthSpend)}</bdi>
            </span>
          ),
        }))}
      />
    ),
  },

  upsert_earmark: {
    approveLabel: (p: UpsertEarmarkProposal) =>
      p.mode === 'create' ? 'יצירת מעטפה' : 'עדכון מעטפה',
    renderSubtitle: (p) =>
      p.mode === 'create'
        ? `מעטפה חדשה בעו״ש: ${p.after.name}`
        : `עדכון מעטפה בעו״ש: ${p.after.name}`,
    renderBody: ({ proposal }) => {
      const { before, after } = proposal
      const rows = [
        {
          key: 'monthlyContribution',
          label: 'הפקדה חודשית',
          before: before ? (
            <bdi dir="ltr">{formatUnsignedIls(before.monthlyContribution)}</bdi>
          ) : (
            'חדש'
          ),
          after: (
            <bdi dir="ltr">{formatUnsignedIls(after.monthlyContribution)}</bdi>
          ),
        },
        ...(after.targetAmount !== null || before?.targetAmount !== null
          ? [
              {
                key: 'targetAmount',
                label: 'סכום יעד',
                before:
                  before?.targetAmount != null ? (
                    <bdi dir="ltr">{formatUnsignedIls(before.targetAmount)}</bdi>
                  ) : (
                    'ללא'
                  ),
                after:
                  after.targetAmount != null ? (
                    <bdi dir="ltr">{formatUnsignedIls(after.targetAmount)}</bdi>
                  ) : (
                    'ללא'
                  ),
              },
            ]
          : []),
        {
          key: 'startMonth',
          label: 'חודש התחלה',
          before: before?.startMonth ?? 'חדש',
          after: after.startMonth,
        },
        ...(before && before.status !== after.status
          ? [
              {
                key: 'status',
                label: 'סטטוס',
                before: formatEarmarkStatus(before.status),
                after: formatEarmarkStatus(after.status),
              },
            ]
          : []),
      ]
      return <FieldDiffList items={rows} />
    },
  },

  set_earmark_override: {
    approveLabel: () => 'עדכון הפקדה לחודש',
    renderSubtitle: (p: SetEarmarkOverrideProposal) =>
      `מעטפת ${p.earmarkName} · חודש ${p.monthKey}`,
    renderBody: ({ proposal }) => (
      <FieldDiffList
        items={[
          {
            key: 'override',
            label: `הפקדה בחודש ${proposal.monthKey}`,
            before:
              proposal.beforeAmount !== null ? (
                <bdi dir="ltr">{formatUnsignedIls(proposal.beforeAmount)}</bdi>
              ) : (
                <span>
                  קבוע (
                  <bdi dir="ltr">
                    {formatUnsignedIls(proposal.regularMonthlyContribution)}
                  </bdi>
                  )
                </span>
              ),
            after:
              proposal.afterAmount !== null ? (
                <bdi dir="ltr">{formatUnsignedIls(proposal.afterAmount)}</bdi>
              ) : (
                <span>
                  חזרה לקבוע (
                  <bdi dir="ltr">
                    {formatUnsignedIls(proposal.regularMonthlyContribution)}
                  </bdi>
                  )
                </span>
              ),
          },
        ]}
      />
    ),
  },

  delete_earmark: {
    approveLabel: () => 'מחיקת מעטפה',
    approveVariant: 'destructive',
    renderSubtitle: (p: DeleteEarmarkProposal) =>
      `מעטפת ${p.earmarkName} · יתרה צבורה ${formatUnsignedIls(p.accruedBalance)}`,
    renderBody: ({ proposal }) => (
      <ImpactPreviewStrip
        headline={`המעטפה ״${proposal.earmarkName}״ (הפקדה חודשית ${formatUnsignedIls(proposal.monthlyContribution)}) תימחק`}
        badgeText={
          proposal.linkedTransactionCount > 0
            ? `ינתק ${countLabel(proposal.linkedTransactionCount, 'תנועה משויכת', 'תנועות משויכות')}`
            : 'ללא תנועות משויכות'
        }
        badgeVariant={
          proposal.linkedTransactionCount > 0 ? 'warning' : 'secondary'
        }
      />
    ),
  },

  update_household_settings: {
    approveLabel: (p: UpdateHouseholdSettingsProposal) =>
      `עדכון ${countLabel(p.diffs.length, 'הגדרה אחת', 'הגדרות')}`,
    renderSubtitle: (p) =>
      `עדכון הנחות ${p.cashflowPatch && p.planningPatch ? 'תזרים ותכנון' : p.planningPatch ? 'תכנון ומס' : 'תזרים חודשי'}`,
    renderBody: ({ proposal }) => (
      <FieldDiffList
        items={proposal.diffs.map((d) => ({
          key: d.key,
          label: d.label,
          before: formatSettingValue(d.before, d.unit),
          after: formatSettingValue(d.after, d.unit),
        }))}
      />
    ),
  },

  run_data_sync: {
    getSelectableKeys: (p: RunDataSyncProposal) =>
      p.items.map((i) => i.targetId),
    approveLabel: (_p, selected) =>
      `רענון נתונים (${countLabel(selected.size, 'מקור אחד', 'מקורות')})`,
    renderSubtitle: (p, selected) =>
      `רענון חי עבור ${countLabel(selected.size, 'מקור אחד', 'מקורות')} מתוך ${p.items.length}`,
    renderBody: ({
      proposal,
      selectedKeys,
      isResolved,
      isBusy,
      onToggleKey,
      onToggleAll,
      syncStates,
    }) => (
      <CheckableProposalList
        proposalId={proposal.proposalId}
        selectedKeys={selectedKeys}
        disabled={isResolved || isBusy}
        onToggleKey={onToggleKey}
        onToggleAll={onToggleAll}
        items={proposal.items.map((item) => {
          const runState = syncStates?.[item.targetId]
          return {
            key: item.targetId,
            title: item.label,
            trailing:
              runState?.state === 'running' ? (
                <Badge variant="outline">
                  <Spinner data-icon="inline-start" aria-hidden />
                  מרענן
                </Badge>
              ) : runState?.state === 'done' ? (
                <Badge variant="teal">
                  <Check data-icon="inline-start" />
                  {runState.detail ?? 'עודכן'}
                </Badge>
              ) : runState?.state === 'error' ? (
                <Badge variant="destructive">
                  <X data-icon="inline-start" />
                  שגיאה
                </Badge>
              ) : null,
            meta: (
              <span>
                {runState?.state === 'error' && runState.detail
                  ? runState.detail
                  : (item.detail ?? 'מוכן לרענון')}
              </span>
            ),
          }
        })}
      />
    ),
  },

  update_equity_grant: {
    approveLabel: () => 'עדכון מענק מניות',
    renderSubtitle: (p: UpdateEquityGrantProposal) =>
      `${p.employerSymbol} · ${p.grantAlias} (${p.grantType.toUpperCase()})`,
    renderBody: ({ proposal }) => (
      <FieldDiffList
        items={proposal.diffs.map((d) => {
          const formatVal = (val: string | number | null) => {
            if (val === null) return 'ללא'
            if (d.unit === 'currency' && typeof val === 'number') {
              return (
                <bdi dir="ltr">
                  {formatAmount(val, d.currency ?? 'USD').replace(/^\+/, '')}
                </bdi>
              )
            }
            if (d.unit === 'shares' && typeof val === 'number') {
              return <bdi dir="ltr">{val.toLocaleString('he-IL')}</bdi>
            }
            if (d.unit === 'date' && typeof val === 'string') {
              return <bdi dir="ltr">{val}</bdi>
            }
            return String(val)
          }
          return {
            key: d.key,
            label: d.label,
            before: formatVal(d.before),
            after: formatVal(d.after),
          }
        })}
      />
    ),
  },
}

export function getProposalRenderer<T extends AssistantProposal>(
  proposal: T,
): ProposalCardRenderer<T> {
  return PROPOSAL_RENDERERS[proposal.action] as unknown as ProposalCardRenderer<T>
}
