import { useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  EyeOff,
  Repeat,
  RotateCcw,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import { Skeleton } from '~/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { openAssistantWithPrompt } from '~/lib/assistantEvents'
import {
  buildCancelAssistantPrompt,
  buildStandardCancelTemplate,
  findCancelGuide,
} from '~/lib/cancelDirectory'
import {
  formatCurrency,
  formatProvider,
  formatShortDate,
  formatWholeCurrency,
} from '~/lib/format'
import { useRecurringCharges } from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type {
  RecurringCadence,
  RecurringChargeDto,
  RecurringChargeKind,
} from '@famfin/backend'

type RecurringFilter = 'subscriptions' | 'fixed_bills' | 'increased' | 'all'

const KIND_OVERRIDES_KEY = 'tuck.recurring.kindOverrides.v1'
const DISMISSED_MERCHANTS_KEY = 'tuck.recurring.dismissed.v1'

function loadDismissedMerchants(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(DISMISSED_MERCHANTS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === 'string'))
  } catch {
    return new Set()
  }
}

function saveDismissedMerchants(set: Set<string>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      DISMISSED_MERCHANTS_KEY,
      JSON.stringify(Array.from(set)),
    )
  } catch {
    // Ignore storage errors
  }
}

function loadKindOverrides(): Record<string, RecurringChargeKind> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(KIND_OVERRIDES_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, RecurringChargeKind> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'subscription' || v === 'fixed_bill') {
        out[k] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

function saveKindOverrides(map: Record<string, RecurringChargeKind>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(KIND_OVERRIDES_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

const KIND_LABELS: Record<RecurringChargeKind, string> = {
  subscription: 'מנוי',
  fixed_bill: 'קבוע',
}

const CADENCE_LABELS: Record<RecurringCadence, string> = {
  monthly: 'חודשי',
  bimonthly: 'דו־חודשי',
  annual: 'שנתי',
}

function CancelHelperDialog({
  item,
  onClose,
}: {
  item: RecurringChargeDto | null
  onClose: () => void
}) {
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [copiedTemplate, setCopiedTemplate] = useState(false)

  const guide = useMemo(
    () => (item ? findCancelGuide(item.displayName) : null),
    [item],
  )
  const template = useMemo(
    () => (item ? buildStandardCancelTemplate(item) : ''),
    [item],
  )

  function handleCopyUrl(url: string) {
    void navigator.clipboard.writeText(url).then(() => {
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 1800)
    })
  }

  function handleCopyTemplate() {
    if (!template) return
    void navigator.clipboard.writeText(template).then(() => {
      setCopiedTemplate(true)
      window.setTimeout(() => setCopiedTemplate(false), 1800)
    })
  }

  function handleDraftWithAssistant() {
    if (!item) return
    const prompt = buildCancelAssistantPrompt(item)
    onClose()
    openAssistantWithPrompt(prompt)
  }

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {item && (
          <>
            <DialogHeader>
              <DialogTitle>ביטול מנוי — {item.displayName}</DialogTitle>
              <DialogDescription>
                חיוב אחרון:{' '}
                <bdi dir="ltr" className="font-medium text-foreground tabular-nums">
                  {formatCurrency(item.latestAmountIls)}
                </bdi>{' '}
                ({CADENCE_LABELS[item.cadence]} · כ־
                <bdi dir="ltr" className="tabular-nums">
                  {formatWholeCurrency(item.annualEquivalentIls)}
                </bdi>{' '}
                בשנה)
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4">
              {guide ? (
                <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      מדריך ביטול — {guide.serviceName}
                    </span>
                    <Badge variant="secondary" className="text-[11px]">
                      קישור רשמי
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {guide.stepsHe}
                  </p>
                  {guide.cancelUrl && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button
                        size="sm"
                        render={
                          <a
                            href={guide.cancelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        }
                      >
                        <ExternalLink data-icon="inline-start" />
                        פתיחת עמוד הביטול
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopyUrl(guide.cancelUrl!)}
                      >
                        {copiedUrl ? (
                          <Check data-icon="inline-start" />
                        ) : (
                          <Copy data-icon="inline-start" />
                        )}
                        {copiedUrl ? 'הקישור הועתק' : 'העתק קישור'}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                  לא נמצא קישור ביטול ישיר עבור ספק זה. ניתן לשלוח בקשת ביטול
                  רשמית לפי סעיף 13ד לחוק הגנת הצרכן (הפסקת חיוב תוך 3 ימי עסקים)
                  באמצעות הנוסח המוכן או העוזר.
                </div>
              )}

              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleDraftWithAssistant}
                  >
                    <Sparkles data-icon="inline-start" />
                    נסח בקשת ביטול עם העוזר
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyTemplate}
                  >
                    {copiedTemplate ? (
                      <Check data-icon="inline-start" />
                    ) : (
                      <Copy data-icon="inline-start" />
                    )}
                    {copiedTemplate
                      ? 'הנוסח הועתק ללוח'
                      : 'העתק נוסח ביטול סטנדרטי'}
                  </Button>
                </div>

                <details className="rounded-lg border bg-card/60 text-xs">
                  <summary className="cursor-pointer select-none px-3 py-2 text-muted-foreground hover:text-foreground">
                    צפייה בנוסח ביטול סטנדרטי (חוק הגנת הצרכן §13ד)
                  </summary>
                  <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap border-t px-3 py-2.5 font-sans text-xs leading-relaxed text-foreground/90">
                    {template}
                  </pre>
                </details>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function RecurringView() {
  const { data, isLoading } = useRecurringCharges()
  const [filter, setFilter] = useState<RecurringFilter>('subscriptions')
  const [kindOverrides, setKindOverrides] = useState<
    Record<string, RecurringChargeKind>
  >(() => loadKindOverrides())
  const [dismissedMerchants, setDismissedMerchants] = useState<Set<string>>(() =>
    loadDismissedMerchants(),
  )
  const [cancelTarget, setCancelTarget] = useState<RecurringChargeDto | null>(
    null,
  )
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  function toggleItemKind(item: RecurringChargeDto) {
    const currentKind = kindOverrides[item.merchantKey] ?? item.kind
    const nextKind: RecurringChargeKind =
      currentKind === 'subscription' ? 'fixed_bill' : 'subscription'
    const next = { ...kindOverrides, [item.merchantKey]: nextKind }
    setKindOverrides(next)
    saveKindOverrides(next)
  }

  function dismissItem(merchantKey: string) {
    const next = new Set(dismissedMerchants)
    next.add(merchantKey)
    setDismissedMerchants(next)
    saveDismissedMerchants(next)
  }

  function restoreDismissed() {
    const next = new Set<string>()
    setDismissedMerchants(next)
    saveDismissedMerchants(next)
  }

  const resolvedItems = useMemo(
    () =>
      (data?.items ?? [])
        .filter((item) => !dismissedMerchants.has(item.merchantKey))
        .map((item) => ({
          ...item,
          kind: kindOverrides[item.merchantKey] ?? item.kind,
        })),
    [data?.items, kindOverrides, dismissedMerchants],
  )

  const dismissedCount = useMemo(
    () =>
      (data?.items ?? []).filter((item) =>
        dismissedMerchants.has(item.merchantKey),
      ).length,
    [data?.items, dismissedMerchants],
  )

  const summary = useMemo(() => {
    if (!data) return undefined
    const active = resolvedItems.filter((item) => item.status === 'active')
    const subs = active.filter((item) => item.kind === 'subscription')
    const fixed = active.filter((item) => item.kind === 'fixed_bill')
    const subscriptionsMonthlyIls = subs.reduce(
      (sum, item) => sum + item.monthlyEquivalentIls,
      0,
    )
    const fixedBillsMonthlyIls = fixed.reduce(
      (sum, item) => sum + item.monthlyEquivalentIls,
      0,
    )
    const annualTotalIls = active.reduce(
      (sum, item) => sum + item.annualEquivalentIls,
      0,
    )
    const priceIncreaseCount = active.filter(
      (item) => item.priceIncreased,
    ).length

    return {
      activeCount: active.length,
      subscriptionCount: subs.length,
      fixedBillCount: fixed.length,
      subscriptionsMonthlyIls,
      fixedBillsMonthlyIls,
      monthlyTotalIls: subscriptionsMonthlyIls + fixedBillsMonthlyIls,
      annualTotalIls,
      priceIncreaseCount,
    }
  }, [data, resolvedItems])

  const filteredItems = useMemo(() => {
    switch (filter) {
      case 'subscriptions':
        return resolvedItems.filter(
          (item) => item.status === 'active' && item.kind === 'subscription',
        )
      case 'fixed_bills':
        return resolvedItems.filter(
          (item) => item.status === 'active' && item.kind === 'fixed_bill',
        )
      case 'increased':
        return resolvedItems.filter(
          (item) => item.status === 'active' && item.priceIncreased,
        )
      case 'all':
        return resolvedItems
    }
  }, [resolvedItems, filter])

  return (
    <div className="flex flex-col gap-6">
      {/* Top 3 Summary Metrics */}
      {isLoading || !summary ? (
        <div className="grid grid-cols-1 gap-4 @md/page:grid-cols-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 @md/page:grid-cols-3">
          <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
            <span className="text-xs text-muted-foreground">
              מנויים לחודש ({summary.subscriptionCount})
            </span>
            <span
              dir="ltr"
              className="self-start text-2xl font-semibold tracking-tight tabular-nums"
            >
              {formatWholeCurrency(summary.subscriptionsMonthlyIls)}
            </span>
            <span className="text-xs text-muted-foreground">
              כ־
              <bdi dir="ltr" className="tabular-nums">
                {formatWholeCurrency(summary.subscriptionsMonthlyIls * 12)}
              </bdi>{' '}
              בשנה · שירותים שניתן לבטל
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
            <span className="text-xs text-muted-foreground">
              הוצאות קבועות לחודש ({summary.fixedBillCount})
            </span>
            <span
              dir="ltr"
              className="self-start text-2xl font-semibold tracking-tight tabular-nums"
            >
              {formatWholeCurrency(summary.fixedBillsMonthlyIls)}
            </span>
            <span className="text-xs text-muted-foreground">
              דיור, חשבונות, ביטוח וחינוך
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                סה״כ קבוע לחודש
              </span>
              {summary.priceIncreaseCount > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                >
                  <TrendingUp className="size-3" />
                  <span>
                    {summary.priceIncreaseCount === 1
                      ? 'עליית מחיר אחרונה'
                      : `${summary.priceIncreaseCount} עליות מחיר`}
                  </span>
                </Badge>
              )}
            </div>
            <span
              dir="ltr"
              className="self-start text-2xl font-semibold tracking-tight tabular-nums"
            >
              {formatWholeCurrency(summary.monthlyTotalIls)}
            </span>
            <span className="text-xs text-muted-foreground">
              כ־
              <bdi dir="ltr" className="tabular-nums">
                {formatWholeCurrency(summary.annualTotalIls)}
              </bdi>{' '}
              בשנה · {summary.activeCount} פעילים
            </span>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[filter]}
          onValueChange={(vals) => {
            const next = vals[0]
            if (
              next === 'subscriptions' ||
              next === 'fixed_bills' ||
              next === 'increased' ||
              next === 'all'
            ) {
              setFilter(next)
            }
          }}
        >
          <ToggleGroupItem value="subscriptions">
            מנויים
            {summary && (
              <span className="ms-1 text-xs text-muted-foreground tabular-nums">
                ({summary.subscriptionCount})
              </span>
            )}
          </ToggleGroupItem>
          <ToggleGroupItem value="fixed_bills">
            קבועים
            {summary && (
              <span className="ms-1 text-xs text-muted-foreground tabular-nums">
                ({summary.fixedBillCount})
              </span>
            )}
          </ToggleGroupItem>
          <ToggleGroupItem value="increased">
            עליות מחיר
            {summary && summary.priceIncreaseCount > 0 && (
              <span className="ms-1 text-xs text-amber-600 tabular-nums dark:text-amber-400">
                ({summary.priceIncreaseCount})
              </span>
            )}
          </ToggleGroupItem>
          <ToggleGroupItem value="all">הכול</ToggleGroupItem>
        </ToggleGroup>

        <div className="flex items-center gap-3">
          {dismissedCount > 0 && (
            <button
              type="button"
              onClick={restoreDismissed}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <RotateCcw className="size-3" />
              <span>שחזר מוסתרים ({dismissedCount})</span>
            </button>
          )}
          {data && (
            <span className="text-xs text-muted-foreground tabular-nums">
              מציג {filteredItems.length.toLocaleString('he-IL')} מתוך{' '}
              {resolvedItems.length.toLocaleString('he-IL')} חיובים קבועים
            </span>
          )}
        </div>
      </div>

      {/* Recurring items list */}
      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-18 w-full rounded-xl" />
          <Skeleton className="h-18 w-full rounded-xl" />
          <Skeleton className="h-18 w-full rounded-xl" />
          <Skeleton className="h-18 w-full rounded-xl" />
        </div>
      ) : filteredItems.length === 0 ? (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Repeat />
            </EmptyMedia>
            <EmptyTitle>
              {filter === 'increased'
                ? 'לא זוהו עליות מחיר'
                : 'לא נמצאו מנויים או חיובים קבועים'}
            </EmptyTitle>
            <EmptyDescription>
              {filter === 'increased'
                ? 'כל החיובים הקבועים שזוהו נשארו בטווח המחיר הקודם.'
                : 'לאחר ייבוא תנועות של חודשיים לפחות, חיובים חודשיים, דו־חודשיים ושנתיים יופיעו כאן אוטומטית.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {filteredItems.map((item) => {
            const isCancelled = item.status === 'possibly_cancelled'
            const isExpanded = expandedIds.has(item.id)
            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-col transition-colors hover:bg-muted/30',
                  isCancelled && 'opacity-70',
                )}
              >
                <div className="flex flex-col gap-3 p-4 @2xl/page:flex-row @2xl/page:items-center @2xl/page:justify-between">
                  {/* Left (Start in RTL): Merchant, category, cadence, dates */}
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        className="inline-flex min-w-0 items-center gap-1.5 text-start text-sm font-medium text-foreground hover:underline"
                        title="לחצו להצגת היסטוריית החיובים"
                      >
                        <ChevronDown
                          className={cn(
                            'size-3.5 shrink-0 text-muted-foreground transition-transform',
                            isExpanded ? 'rotate-0' : 'rotate-90',
                          )}
                        />
                        <span className="truncate">{item.displayName}</span>
                      </button>
                      <Badge variant="secondary" className="text-[11px]">
                        {CADENCE_LABELS[item.cadence]}
                      </Badge>
                      <button
                        type="button"
                        title={
                          item.kind === 'subscription'
                            ? 'לחצו להעברה להוצאות קבועות'
                            : 'לחצו להעברה למנויים'
                        }
                        onClick={() => toggleItemKind(item)}
                        className="rounded-md border px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {KIND_LABELS[item.kind]}
                      </button>
                      {isCancelled && (
                        <Badge
                          variant="outline"
                          className="text-[11px] text-muted-foreground"
                        >
                          ייתכן שבוטל
                        </Badge>
                      )}
                      {item.priceIncreased && (
                        <Badge
                          variant="outline"
                          className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 tabular-nums dark:text-amber-300"
                        >
                          <TrendingUp className="size-3" />
                          <span>
                            <bdi dir="ltr">
                              {formatWholeCurrency(item.previousAmountIls)}
                            </bdi>{' '}
                            ←{' '}
                            <bdi dir="ltr">
                              {formatWholeCurrency(item.latestAmountIls)}
                            </bdi>{' '}
                            (+{Math.round(item.priceChangePct)}%)
                          </span>
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ps-5 text-xs text-muted-foreground">
                      <span>{item.category}</span>
                      <span>·</span>
                      <span>{formatProvider(item.provider)}</span>
                      <span>·</span>
                      <span>
                        חיוב אחרון:{' '}
                        <bdi dir="ltr" className="tabular-nums">
                          {formatShortDate(item.lastChargedDate)}
                        </bdi>
                      </span>
                      {!isCancelled && (
                        <>
                          <span>·</span>
                          <span>
                            צפוי הבא:{' '}
                            <bdi dir="ltr" className="tabular-nums">
                              {formatShortDate(item.nextExpectedDate)}
                            </bdi>
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        {item.chargeCount} חיובים
                      </button>
                    </div>
                  </div>

                  {/* Right (End in RTL): Cost + Actions */}
                  <div className="flex items-center justify-between gap-4 @2xl/page:justify-end">
                    <div className="flex flex-col items-start @2xl/page:items-end">
                      <div className="flex items-baseline gap-1">
                        <span
                          dir="ltr"
                          className="text-base font-semibold tabular-nums"
                        >
                          {formatCurrency(item.monthlyEquivalentIls)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          / חודש
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        <bdi dir="ltr">
                          {formatWholeCurrency(item.annualEquivalentIls)}
                        </bdi>{' '}
                        לשנה
                        {item.cadence !== 'monthly' && (
                          <>
                            {' '}
                            · חיוב{' '}
                            <bdi dir="ltr">
                              {formatWholeCurrency(item.latestAmountIls)}
                            </bdi>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.kind === 'subscription' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setCancelTarget(item)}
                        >
                          <XCircle data-icon="inline-start" />
                          ביטול מנוי
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title="הסתר — לא חיוב קבוע"
                        aria-label="הסתר — לא חיוב קבוע"
                        className="text-muted-foreground hover:text-foreground"
                        onClick={() => dismissItem(item.merchantKey)}
                      >
                        <EyeOff className="size-4" />
                      </Button>
                    </div>
                  </div>
                </div>

                {isExpanded && item.recentCharges.length > 0 && (
                  <div className="border-t bg-muted/20 px-4 py-2.5 ps-9">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        חיובים אחרונים:
                      </span>
                      {item.recentCharges.map((charge) => (
                        <span
                          key={`${item.id}-${charge.date}`}
                          className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-0.5 text-xs tabular-nums"
                        >
                          <bdi dir="ltr" className="text-muted-foreground">
                            {formatShortDate(charge.date)}
                          </bdi>
                          <bdi dir="ltr" className="font-medium text-foreground">
                            {formatCurrency(charge.amountIls)}
                          </bdi>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <CancelHelperDialog
        key={cancelTarget?.id ?? 'closed'}
        item={cancelTarget}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  )
}
