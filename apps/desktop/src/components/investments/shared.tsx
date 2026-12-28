import { PageToolbar } from '~/components/PageToolbar'
import { useEffect, useState } from 'react'
import { cn } from 'cn'
import { AlertCircle, CheckCircle2, FileUp, X } from 'lucide-react'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import { formatRelativeTime } from '~/lib/format'
import { useTriggerIbkrSync } from '~/lib/trpc'
import type { PortfolioOverviewData } from '~/lib/trpc'
import type { IbkrConnectionDto } from '@famfin/backend'
import type { ReactNode } from 'react'

export type PortfolioOverview = PortfolioOverviewData
export type IbkrConnection = IbkrConnectionDto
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

export function InvestmentToolbar({
  context,
  children,
  importLabel,
  onImport,
}: {
  context?: ReactNode
  children?: ReactNode
  importLabel: string
  onImport: () => void
}) {
  return (
    <PageToolbar context={context}>
      {children}
      <Button size="sm" onClick={onImport}>
        <FileUp data-icon="inline-start" />
        {importLabel}
      </Button>
    </PageToolbar>
  )
}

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
      <span className="text-sm text-muted-foreground">{label}</span>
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
  const trigger = useTriggerIbkrSync()
  const [isSyncing, setIsSyncing] = useState(false)
  const [feedback, setFeedback] = useState<SyncFeedback | null>(null)

  useEffect(() => {
    if (feedback?.kind !== 'success') return
    const timeout = window.setTimeout(() => setFeedback(null), 4000)
    return () => window.clearTimeout(timeout)
  }, [feedback])

  async function sync() {
    setIsSyncing(true)
    setFeedback(null)
    try {
      const result = await trigger.mutateAsync()
      if (result.skipped) {
        setFeedback({
          kind: 'error',
          message:
            'הסנכרון האוטומטי מושהה. הפעילו אותו בהגדרות החיבור ונסו שוב.',
        })
      } else if (result.status === 'duplicate') {
        setFeedback({
          kind: 'success',
          message: 'הנתונים כבר מעודכנים.',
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
) {
  if (!connection || !connection.hasToken) {
    return { label: 'לא מחובר', tone: 'idle' as const }
  }
  if (isSyncing || connection.lastSyncStatus === 'running') {
    return { label: 'מסנכרן…', tone: 'ok' as const }
  }
  if (connection.lastSyncStatus === 'error') {
    return { label: 'הסנכרון האחרון נכשל', tone: 'error' as const }
  }
  if (!connection.enabled) {
    return { label: 'סנכרון אוטומטי מושהה', tone: 'warn' as const }
  }
  if (connection.lastSyncAt) {
    return {
      label: `סונכרן ${formatRelativeTime(connection.lastSyncAt)}`,
      tone: 'ok' as const,
    }
  }
  return { label: 'מחובר · ממתין לסנכרון ראשון', tone: 'warn' as const }
}

export function pnlTone(value: number | undefined) {
  if (value === undefined || value === 0) return 'muted' as const
  return value > 0 ? ('positive' as const) : ('negative' as const)
}
