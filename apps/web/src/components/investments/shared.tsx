import { useState } from 'react'
import { useAction } from 'convex/react'
import { cn } from 'cn'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import { formatRelativeTime } from '~/lib/format'
import { api } from '../../../../../convex/_generated/api'
import type { FunctionReturnType } from 'convex/server'
import type { ReactNode } from 'react'

export type PortfolioOverview = FunctionReturnType<
  typeof api.investments.getPortfolioOverview
>
export type IbkrConnection = NonNullable<
  FunctionReturnType<typeof api.investments.getIbkrConnection>
>
export type OverviewGrant = PortfolioOverview['equityGrants'][number]
export type OverviewTranche = OverviewGrant['tranches'][number]

export const GRANT_TYPE_LABELS: Record<'rsu' | 'espp' | 'option', string> = {
  rsu: 'RSU',
  espp: 'ESPP',
  option: 'אופציות',
}

export const EQUITY_PROVIDER_LABELS: Record<'schwab' | 'trustee', string> = {
  schwab: 'Schwab',
  trustee: 'נאמן 102',
}

export const TRANCHE_STATUS_META: Record<
  'unvested' | 'vested' | 'sellable' | 'sold' | 'forfeited',
  { label: string; variant: 'secondary' | 'outline' | 'destructive' }
> = {
  unvested: { label: 'עתידית', variant: 'outline' },
  vested: { label: 'הבשילה', variant: 'secondary' },
  sellable: { label: 'זמינה למכירה', variant: 'secondary' },
  sold: { label: 'נמכרה', variant: 'outline' },
  forfeited: { label: 'בוטלה', variant: 'destructive' },
}

export const RESTRICTION_LABELS: Record<
  'sellable' | 'restricted' | 'locked_102',
  string
> = {
  sellable: 'זמין למכירה',
  restricted: 'מוגבל',
  locked_102: 'חסום · 102',
}

/** LTR, tabular number span for amounts, dates and share counts inside RTL text. */
export function Num({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span dir="ltr" className={cn('inline-block tabular-nums', className)}>
      {children}
    </span>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  )
}

/** One figure inside a calm summary strip. */
export function Stat({
  label,
  value,
  hint,
  size = 'default',
  tone = 'default',
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  size?: 'default' | 'lg'
  tone?: 'default' | 'muted' | 'positive' | 'negative'
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        dir="ltr"
        className={cn(
          'self-start font-semibold tracking-tight tabular-nums',
          size === 'lg' ? 'text-2xl' : 'text-lg',
          tone === 'default' && 'text-foreground',
          tone === 'muted' && 'text-muted-foreground',
          tone === 'positive' && 'text-chart-4',
          tone === 'negative' && 'text-destructive',
        )}
      >
        {value}
      </span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

type SyncFeedback = { kind: 'success' | 'error'; message: string }

export function useIbkrSync() {
  const trigger = useAction(api.ibkrFlex.triggerMyIbkrSync)
  const [isSyncing, setIsSyncing] = useState(false)
  const [feedback, setFeedback] = useState<SyncFeedback | null>(null)

  async function sync() {
    setIsSyncing(true)
    setFeedback(null)
    try {
      const result = await trigger({})
      if (result.skipped) {
        setFeedback({
          kind: 'error',
          message:
            'הסנכרון האוטומטי מושהה. הפעילו אותו בהגדרות החיבור ונסו שוב.',
        })
      } else if (result.status === 'duplicate') {
        setFeedback({
          kind: 'success',
          message: 'הנתונים כבר מעודכנים — אין שינויים מאז הדוח הקודם.',
        })
      } else {
        setFeedback({ kind: 'success', message: 'הנתונים מ־IBKR עודכנו.' })
      }
    } catch {
      setFeedback({
        kind: 'error',
        message:
          'לא הצלחנו למשוך דוח מ־IBKR. בדקו את הטוקן ואת מזהה השאילתה בהגדרות החיבור.',
      })
    } finally {
      setIsSyncing(false)
    }
  }

  return { sync, isSyncing, feedback, dismiss: () => setFeedback(null) }
}

export function SyncFeedbackAlert({
  feedback,
  onDismiss,
}: {
  feedback: SyncFeedback | null
  onDismiss: () => void
}) {
  if (!feedback) return null
  return (
    <Alert variant={feedback.kind === 'error' ? 'destructive' : 'default'}>
      {feedback.kind === 'error' ? <AlertCircle /> : <CheckCircle2 />}
      <AlertTitle>
        {feedback.kind === 'error' ? 'הסנכרון לא הושלם' : 'סנכרון הושלם'}
      </AlertTitle>
      <AlertDescription>{feedback.message}</AlertDescription>
      <AlertAction>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="סגירת הודעה"
          onClick={onDismiss}
        >
          <X />
        </Button>
      </AlertAction>
    </Alert>
  )
}

/** Short Hebrew status line for an IBKR Flex connection. */
export function describeIbkrStatus(
  connection: IbkrConnection | null | undefined,
  isSyncing: boolean,
): { label: string; tone: 'ok' | 'warn' | 'error' | 'idle' } {
  if (!connection || !connection.hasToken) {
    return { label: 'לא מחובר', tone: 'idle' }
  }
  if (isSyncing || connection.lastSyncStatus === 'running') {
    return { label: 'מסנכרן…', tone: 'ok' }
  }
  if (connection.lastSyncStatus === 'error') {
    return { label: 'הסנכרון האחרון נכשל', tone: 'error' }
  }
  if (!connection.enabled) {
    return { label: 'סנכרון אוטומטי מושהה', tone: 'warn' }
  }
  if (connection.lastSyncAt) {
    return {
      label: `סונכרן ${formatRelativeTime(connection.lastSyncAt)}`,
      tone: 'ok',
    }
  }
  return { label: 'מחובר · ממתין לסנכרון ראשון', tone: 'warn' }
}

export function pnlTone(value: number | undefined) {
  if (value === undefined || value === 0) return 'muted' as const
  return value > 0 ? ('positive' as const) : ('negative' as const)
}

export function StatusDot({
  tone,
}: {
  tone: 'ok' | 'warn' | 'error' | 'idle'
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-1.5 shrink-0 rounded-full',
        tone === 'ok' && 'bg-chart-3',
        tone === 'warn' && 'bg-muted-foreground',
        tone === 'error' && 'bg-destructive',
        tone === 'idle' && 'bg-border',
      )}
    />
  )
}
