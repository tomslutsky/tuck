import { Fragment, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronLeft,
  CircleAlert,
  RotateCcw,
  X,
} from 'lucide-react'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './ui/collapsible'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet'
import {
  useDismissInsight,
  useInsights,
  useRestoreAllInsights,
  useRestoreInsight,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { InsightDomain, InsightDto } from '@tuck/backend'

const MAX_OVERVIEW_INSIGHTS = 3

const DOMAIN_LABELS: Record<InsightDomain, string> = {
  cashflow: 'תזרים',
  pension: 'פנסיה וגמל',
  equity: 'מניות עובדים',
  wealth: 'הון ומיסוי',
}

/**
 * Isolates currency amounts, signed deltas, percentages, and dates in `<bdi dir="ltr">`
 * so BiDi rendering stays clean inside RTL Hebrew sentences.
 */
const BIDI_TOKEN_RE =
  /([+−±~]?₪[\d,.]+(?:\.[\d]+)?|[+−±~]?\d[\d,.]*%|\d{2}\.\d{2}\.\d{4})/g

function BidiText({ text }: { text: string }) {
  const parts = text.split(BIDI_TOKEN_RE)
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <bdi key={idx} dir="ltr" className="tabular-nums">
            {part}
          </bdi>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  )
}

function SeverityMarker({ severity }: { severity: InsightDto['severity'] }) {
  if (severity === 'warning') {
    return (
      <CircleAlert
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-destructive"
      />
    )
  }
  if (severity === 'attention') {
    return (
      <span
        aria-hidden
        className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-500"
      />
    )
  }
  return (
    <span
      aria-hidden
      className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/60"
    />
  )
}

function InsightRow({
  insight,
  onDismiss,
  onRestore,
  isMutating,
  onNavigate,
}: {
  insight: InsightDto
  onDismiss?: (insight: InsightDto) => void
  onRestore?: (insight: InsightDto) => void
  isMutating: boolean
  onNavigate?: () => void
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 py-3 first:pt-1 last:pb-1',
        insight.dismissed && 'opacity-75',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <SeverityMarker severity={insight.severity} />
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium leading-snug text-foreground">
                <BidiText text={insight.headlineHe} />
              </p>
              <Badge
                variant="outline"
                className="h-4.5 px-1.5 text-[10px] font-normal text-muted-foreground"
              >
                {DOMAIN_LABELS[insight.domain]}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              <BidiText text={insight.summaryHe} />
            </p>
          </div>
        </div>
        {!insight.dismissed && onDismiss ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="הבנתי, הסתר תובנה זו"
            title="הבנתי"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            disabled={isMutating}
            onClick={() => onDismiss(insight)}
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        ) : insight.dismissed && onRestore ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            disabled={isMutating}
            onClick={() => onRestore(insight)}
          >
            <RotateCcw className="size-3" aria-hidden />
            שחזור
          </Button>
        ) : null}
      </div>

      <Collapsible>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 ps-4.5">
          <CollapsibleTrigger className="group inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-ring">
            <span>איך חושב?</span>
            <ChevronDown
              aria-hidden
              className="size-3 transition-transform group-aria-expanded:rotate-180"
            />
          </CollapsibleTrigger>
          <Link
            to={insight.linkTo}
            onClick={onNavigate}
            className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-ring"
          >
            <span>{insight.linkLabelHe}</span>
            <ChevronLeft aria-hidden className="size-3.5" />
          </Link>
        </div>
        <CollapsibleContent>
          <div className="mt-2 ms-4.5 flex flex-col gap-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <p className="leading-relaxed text-foreground/85">
              <BidiText text={insight.calculationHe} />
            </p>
            {insight.assumptionsHe.length > 0 && (
              <ul className="list-disc space-y-0.5 ps-4">
                {insight.assumptionsHe.map((assumption, index) => (
                  <li key={index} className="leading-relaxed">
                    <BidiText text={assumption} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

export function InsightsSection() {
  const { data } = useInsights()
  const { mutate: dismiss, isPending: isDismissing } = useDismissInsight()
  const { mutate: restore, isPending: isRestoring } = useRestoreInsight()
  const { mutate: restoreAll, isPending: isRestoringAll } =
    useRestoreAllInsights()
  const [drawerOpen, setDrawerOpen] = useState(false)

  if (!data || data.totalCount === 0) return null

  const isMutating = isDismissing || isRestoring || isRestoringAll
  const visibleActive = data.active.slice(0, MAX_OVERVIEW_INSIGHTS)
  const hiddenActiveCount = Math.max(
    0,
    data.active.length - visibleActive.length,
  )
  const showAllTrigger =
    hiddenActiveCount > 0 || data.dismissed.length > 0 || data.active.length > 0

  function handleDismiss(insight: InsightDto) {
    dismiss({
      insightKey: insight.key,
      fingerprint: insight.fingerprint,
    })
  }

  function handleRestore(insight: InsightDto) {
    restore({ insightKey: insight.key })
  }

  return (
    <>
      {visibleActive.length > 0 ? (
        <section
          aria-label="תובנות אוטומטיות"
          className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 @lg/page:px-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h2 className="text-sm font-semibold">תובנות</h2>
              <span className="text-[11px] text-muted-foreground">
                חישוב מהנתונים שלכם · אינו ייעוץ פיננסי
              </span>
            </div>
            {showAllTrigger && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setDrawerOpen(true)}
              >
                <span>
                  {hiddenActiveCount > 0
                    ? `עוד ${hiddenActiveCount} תובנות`
                    : data.dismissed.length > 0
                      ? `לכל התובנות (${data.totalCount})`
                      : `לכל התובנות`}
                </span>
                <ChevronLeft className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>

          <div className="divide-y divide-border/60">
            {visibleActive.map((insight) => (
              <InsightRow
                key={insight.key}
                insight={insight}
                onDismiss={handleDismiss}
                isMutating={isMutating}
              />
            ))}
          </div>
        </section>
      ) : (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setDrawerOpen(true)}
          >
            תובנות מוסתרות ({data.dismissed.length})
          </Button>
        </div>
      )}

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="left"
          className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>כל התובנות</SheetTitle>
            <SheetDescription>{data.disclaimerHe}</SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            {data.active.length > 0 && (
              <div className="flex flex-col gap-1">
                <h3 className="text-xs font-medium text-muted-foreground">
                  פעילות ({data.active.length})
                </h3>
                <div className="divide-y divide-border/60">
                  {data.active.map((insight) => (
                    <InsightRow
                      key={insight.key}
                      insight={insight}
                      onDismiss={handleDismiss}
                      isMutating={isMutating}
                      onNavigate={() => setDrawerOpen(false)}
                    />
                  ))}
                </div>
              </div>
            )}

            {data.dismissed.length > 0 && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    סומנו ״הבנתי״ ({data.dismissed.length})
                  </h3>
                  {data.dismissed.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                      disabled={isMutating}
                      onClick={() => restoreAll()}
                    >
                      שחזור הכל
                    </Button>
                  )}
                </div>
                <div className="divide-y divide-border/60">
                  {data.dismissed.map((insight) => (
                    <InsightRow
                      key={insight.key}
                      insight={insight}
                      onRestore={handleRestore}
                      isMutating={isMutating}
                      onNavigate={() => setDrawerOpen(false)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
