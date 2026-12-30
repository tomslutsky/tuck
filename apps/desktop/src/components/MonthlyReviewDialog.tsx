import { useMemo } from 'react'
import { Sparkles, Target, TrendingDown, TrendingUp } from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import { Progress } from '~/components/ui/progress'
import { openAssistantWithPrompt } from '~/lib/assistantEvents'
import { formatWholeCurrency } from '~/lib/format'
import { cn } from '~/lib/utils'
import type { MonthlyCashFlowDto } from '@famfin/backend'

function buildMonthlyReviewPrompt(cf: MonthlyCashFlowDto) {
  const income = cf.isPastMonth ? cf.income.actual : cf.income.expected
  const operating = cf.spending.operating
  const avg3m = cf.spending.avg3m
  const deltaVsAvg = avg3m > 0 ? Math.round(operating - avg3m) : 0
  const savingsRate =
    income > 0 ? Math.round(((income - operating) / income) * 100) : null

  const spikes = cf.categories
    .filter((c) => c.avg3m > 0 && c.amount - c.avg3m >= 150)
    .sort((a, b) => b.amount - b.avg3m - (a.amount - a.avg3m))
    .slice(0, 3)
    .map(
      (c) =>
        `${c.category}: ${formatWholeCurrency(c.amount)} (ממוצע ${formatWholeCurrency(c.avg3m)})`,
    )

  const lines = [
    `נתח עבורי את סיכום חודש ${cf.monthLabel} (${cf.monthKey}):`,
    `- הכנסות${cf.isPastMonth ? ' בפועל' : ' צפויות'}: ${formatWholeCurrency(income)}`,
    `- הוצאות שוטפות: ${formatWholeCurrency(operating)}${avg3m > 0 ? ` (ממוצע 3 חודשים: ${formatWholeCurrency(avg3m)}, הפרש: ${deltaVsAvg >= 0 ? '+' : ''}${formatWholeCurrency(deltaVsAvg)})` : ''}`,
    savingsRate !== null ? `- שיעור חיסכון שוטף: ${savingsRate}%` : null,
    cf.spending.oneOff > 0
      ? `- הוצאות חד־פעמיות: ${formatWholeCurrency(cf.spending.oneOff)}`
      : null,
    spikes.length > 0 ? `- חריגות בולטות מהממוצע: ${spikes.join(' | ')}` : null,
    '',
    'בבקשה תן לי 3 תובנות תכל׳ס על החודש הזה, מה כדאי לשים לב אליו בחודש הבא, והמלצה אחת מעשית.',
  ].filter(Boolean)

  return lines.join('\n')
}

export function MonthlyReviewDialog({
  open,
  onOpenChange,
  cf,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  cf: MonthlyCashFlowDto
}) {
  const income = cf.isPastMonth ? cf.income.actual : cf.income.expected
  const operating = cf.spending.operating
  const avg3m = cf.spending.avg3m
  const deltaVsAvg = avg3m > 0 ? operating - avg3m : null
  const deltaPct =
    avg3m > 0 ? Math.round(((operating - avg3m) / avg3m) * 100) : null
  const netSurplus = income - operating
  const savingsRate =
    income > 0 ? Math.round(((income - operating) / income) * 100) : null

  const topSpikes = useMemo(
    () =>
      cf.categories
        .filter((c) => c.avg3m > 0 && c.amount - c.avg3m >= 100)
        .map((c) => ({
          category: c.category,
          amount: c.amount,
          avg3m: c.avg3m,
          delta: c.amount - c.avg3m,
          pct: Math.round(((c.amount - c.avg3m) / c.avg3m) * 100),
        }))
        .sort((a, b) => b.delta - a.delta)
        .slice(0, 3),
    [cf.categories],
  )

  const oneOffCategories = useMemo(
    () =>
      cf.categories
        .filter((c) => c.oneOffAmount > 0)
        .sort((a, b) => b.oneOffAmount - a.oneOffAmount)
        .slice(0, 4),
    [cf.categories],
  )

  const budgetedCategories = useMemo(
    () =>
      cf.categories
        .filter((c) => c.target !== null && c.target > 0)
        .map((c) => ({
          category: c.category,
          amount: c.amount,
          target: c.target!,
          pct: Math.round((c.amount / c.target!) * 100),
        }))
        .sort((a, b) => b.pct - a.pct),
    [cf.categories],
  )

  function handleAnalyzeWithAssistant() {
    const prompt = buildMonthlyReviewPrompt(cf)
    onOpenChange(false)
    openAssistantWithPrompt(prompt)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>סיכום חודש — {cf.monthLabel}</DialogTitle>
          <DialogDescription>
            {cf.isCurrentMonth
              ? `תמונת מצב עדכנית ליום ${cf.dayOfMonth} בחודש (${cf.monthProgressPct}% מהחודש).`
              : 'סיכום הכנסות, חריגות מול ממוצע 3 חודשים, חד־פעמיות ועמידה בתקציב.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 py-1">
          {/* Top 3 KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-3">
              <span className="text-xs text-muted-foreground">
                {cf.isPastMonth ? 'הכנסות בפועל' : 'הכנסות צפויות'}
              </span>
              <bdi
                dir="ltr"
                className="self-start text-lg font-semibold tabular-nums"
              >
                {formatWholeCurrency(income)}
              </bdi>
            </div>

            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-3">
              <span className="text-xs text-muted-foreground">
                הוצאות שוטפות
              </span>
              <bdi
                dir="ltr"
                className="self-start text-lg font-semibold tabular-nums"
              >
                {formatWholeCurrency(operating)}
              </bdi>
              {deltaVsAvg !== null && deltaPct !== null && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 text-[11px] tabular-nums',
                    deltaVsAvg > 0
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400',
                  )}
                >
                  {deltaVsAvg > 0 ? (
                    <TrendingUp className="size-3" />
                  ) : (
                    <TrendingDown className="size-3" />
                  )}
                  <span>
                    {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} מהממוצע
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1 rounded-lg border bg-muted/25 p-3">
              <span className="text-xs text-muted-foreground">
                שיעור חיסכון שוטף
              </span>
              <span
                className={cn(
                  'text-lg font-semibold tabular-nums',
                  savingsRate !== null &&
                    savingsRate < 0 &&
                    'text-destructive',
                )}
              >
                {savingsRate !== null ? `${savingsRate}%` : '—'}
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                עודף{' '}
                <bdi dir="ltr">{formatWholeCurrency(netSurplus)}</bdi>
              </span>
            </div>
          </div>

          {/* Top category spikes vs 3-month average */}
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">
              חריגות בולטות מול ממוצע 3 חודשים
            </h3>
            {topSpikes.length === 0 ? (
              <p className="rounded-lg border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                לא נרשמו חריגות משמעותיות בקטגוריות ההוצאה השוטפת בחודש זה.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {topSpikes.map((spike) => (
                  <div
                    key={spike.category}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">
                        {spike.category}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        ממוצע{' '}
                        <bdi dir="ltr">{formatWholeCurrency(spike.avg3m)}</bdi>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <bdi dir="ltr" className="font-medium tabular-nums">
                        {formatWholeCurrency(spike.amount)}
                      </bdi>
                      <Badge
                        variant="outline"
                        className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 tabular-nums dark:text-amber-300"
                      >
                        +<bdi dir="ltr">{formatWholeCurrency(spike.delta)}</bdi>{' '}
                        (+{spike.pct}%)
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Budget adherence */}
          {budgetedCategories.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <Target className="size-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold">עמידה בתקציבים</h3>
              </div>
              <div className="flex flex-col gap-2.5 rounded-lg border p-3">
                {budgetedCategories.map((b) => {
                  const over = b.amount > b.target
                  return (
                    <div key={b.category} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium">{b.category}</span>
                        <span
                          className={cn(
                            'tabular-nums',
                            over
                              ? 'font-medium text-destructive'
                              : 'text-muted-foreground',
                          )}
                        >
                          <bdi dir="ltr">{formatWholeCurrency(b.amount)}</bdi>{' '}
                          /{' '}
                          <bdi dir="ltr">{formatWholeCurrency(b.target)}</bdi> (
                          {b.pct}%)
                        </span>
                      </div>
                      <Progress
                        value={Math.min(100, b.pct)}
                        className={cn(
                          'h-1.5',
                          over &&
                            '[&_[data-slot=progress-indicator]]:bg-destructive',
                        )}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* One-off highlights */}
          {cf.spending.oneOff > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">הוצאות חד־פעמיות</h3>
                <bdi dir="ltr" className="text-sm font-medium tabular-nums">
                  {formatWholeCurrency(cf.spending.oneOff)}
                </bdi>
              </div>
              <div className="flex flex-wrap gap-2">
                {oneOffCategories.map((c) => (
                  <Badge
                    key={c.category}
                    variant="secondary"
                    className="gap-1.5 px-2.5 py-1 text-xs font-normal tabular-nums"
                  >
                    <span>{c.category}</span>
                    <bdi dir="ltr" className="font-medium">
                      {formatWholeCurrency(c.oneOffAmount)}
                    </bdi>
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            onClick={handleAnalyzeWithAssistant}
          >
            <Sparkles data-icon="inline-start" />
            נתח את החודש עם העוזר
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            סגירה
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
