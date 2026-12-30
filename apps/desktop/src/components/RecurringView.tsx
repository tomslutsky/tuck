import { useMemo, useState } from 'react'
import {
  Check,
  Copy,
  ExternalLink,
  Repeat,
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
import type { RecurringCadence, RecurringChargeDto } from '@famfin/backend'

type RecurringFilter = 'active' | 'increased' | 'all'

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
  const [filter, setFilter] = useState<RecurringFilter>('active')
  const [cancelTarget, setCancelTarget] = useState<RecurringChargeDto | null>(
    null,
  )

  const filteredItems = useMemo(() => {
    const items = data?.items ?? []
    switch (filter) {
      case 'active':
        return items.filter((item) => item.status === 'active')
      case 'increased':
        return items.filter((item) => item.priceIncreased)
      case 'all':
        return items
    }
  }, [data?.items, filter])

  const summary = data?.summary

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
              סה״כ חודשי קבוע
            </span>
            <span
              dir="ltr"
              className="self-start text-2xl font-semibold tracking-tight tabular-nums"
            >
              {formatWholeCurrency(summary.monthlyTotalIls)}
            </span>
            <span className="text-xs text-muted-foreground">
              ממוצע חודשי למנויים פעילים
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
            <span className="text-xs text-muted-foreground">סה״כ שנתי</span>
            <span
              dir="ltr"
              className="self-start text-2xl font-semibold tracking-tight tabular-nums"
            >
              {formatWholeCurrency(summary.annualTotalIls)}
            </span>
            <span className="text-xs text-muted-foreground">
              עלות שנתית משוקללת
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                מנויים פעילים
              </span>
              {summary.priceIncreaseCount > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                >
                  <TrendingUp className="size-3" />
                  <span>
                    {summary.priceIncreaseCount === 1
                      ? 'עליית מחיר אחת'
                      : `${summary.priceIncreaseCount} עליות מחיר`}
                  </span>
                </Badge>
              )}
            </div>
            <span className="text-2xl font-semibold tracking-tight tabular-nums">
              {summary.activeCount.toLocaleString('he-IL')}
            </span>
            <span className="text-xs text-muted-foreground">
              מבוסס על 14 החודשים האחרונים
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
            if (next === 'active' || next === 'increased' || next === 'all') {
              setFilter(next)
            }
          }}
        >
          <ToggleGroupItem value="active">פעילים</ToggleGroupItem>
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

        {data && (
          <span className="text-xs text-muted-foreground tabular-nums">
            מציג {filteredItems.length.toLocaleString('he-IL')} מתוך{' '}
            {data.items.length.toLocaleString('he-IL')} חיובים קבועים
          </span>
        )}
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
            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-col gap-3 p-4 transition-colors hover:bg-muted/30 @2xl/page:flex-row @2xl/page:items-center @2xl/page:justify-between',
                  isCancelled && 'opacity-70',
                )}
              >
                {/* Left (Start in RTL): Merchant, category, cadence, dates */}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {item.displayName}
                    </span>
                    <Badge variant="secondary" className="text-[11px]">
                      {CADENCE_LABELS[item.cadence]}
                    </Badge>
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
                          עלה ב־{formatWholeCurrency(item.priceChangeIls)} (+
                          {Math.round(item.priceChangePct)}%)
                        </span>
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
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
                  </div>
                </div>

                {/* Right (End in RTL): Cost + Cancel action */}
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

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCancelTarget(item)}
                  >
                    <XCircle data-icon="inline-start" />
                    ביטול מנוי
                  </Button>
                </div>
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
