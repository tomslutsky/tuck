import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Info,
  ShieldCheck,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import {
  LAST_BACKUP_EXPORT_KEY,
  isElectronBridgeAvailable,
  relayHealthQueryOptions,
  relayStatusQueryOptions,
  scheduleStatusQueryOptions,
} from '~/lib/collectorClient'
import { useSetupHealthCheck } from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { HealthCheckItemDto, HealthCheckSeverity } from '@famfin/backend'

const SEVERITY_ORDER: Record<HealthCheckSeverity, number> = {
  warning: 0,
  info: 1,
  ok: 2,
}

function hasRecordedBackupExport() {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.localStorage.getItem(LAST_BACKUP_EXPORT_KEY))
  } catch {
    return false
  }
}

export function useUnifiedHealthCheck() {
  const backendQuery = useSetupHealthCheck()
  const bridgeAvailable = isElectronBridgeAvailable()

  const scheduleQuery = useQuery({
    ...scheduleStatusQueryOptions(),
    enabled: bridgeAvailable,
  })
  const relayStatusQuery = useQuery({
    ...relayStatusQueryOptions(),
    enabled: bridgeAvailable,
  })
  const relayHealthQuery = useQuery(
    relayHealthQueryOptions(
      bridgeAvailable && Boolean(relayStatusQuery.data?.configured),
    ),
  )

  return useMemo(() => {
    const backend = backendQuery.data
    if (!backend) {
      return {
        isLoading: backendQuery.isLoading,
        data: undefined,
      }
    }

    const clientChecks: Array<HealthCheckItemDto> = []
    const hasData = backend.checks.length > 0

    // 1. Daily background schedule disabled (soft info tip, only when user has data)
    if (hasData && scheduleQuery.data && !scheduleQuery.data.config.enabled) {
      clientChecks.push({
        id: 'schedule_disabled',
        severity: 'info',
        title: 'סנכרון יומי אוטומטי כבוי',
        detail:
          'הפעלת תזמון יומי שומרת על נתוני הבנקים, ההשקעות ושערי המט״ח עדכניים ברקע.',
        actionPath: '/settings',
        actionLabel: 'להגדרות תזמון',
      })
    }

    // 2. Configured Cloudflare mobile Relay unreachable (soft info tip)
    if (relayStatusQuery.data?.configured) {
      const relayUnreachable =
        (relayHealthQuery.data && !relayHealthQuery.data.ok) ||
        Boolean(relayStatusQuery.data.lastError)
      if (relayUnreachable) {
        clientChecks.push({
          id: 'relay_unreachable',
          severity: 'info',
          title: 'שרת ה־Relay לנייד אינו זמין',
          detail:
            relayHealthQuery.data?.error ??
            relayStatusQuery.data.lastError ??
            'לא הצלחנו ליצור קשר עם שרת ה־Relay המוגדר.',
          actionPath: '/settings',
          actionLabel: 'לבדיקת חיבור',
        })
      }
    }

    // 3. No local backup exported yet (soft info tip, only when user has data)
    if (hasData && bridgeAvailable && !hasRecordedBackupExport()) {
      clientChecks.push({
        id: 'no_backup_exported',
        severity: 'info',
        title: 'עדיין לא יוצא גיבוי מקומי',
        detail:
          'כל הנתונים שמורים על המחשב בלבד. מומלץ לשמור עותק גיבוי מעת לעת.',
        actionPath: '/settings',
        actionLabel: 'לייצוא גיבוי',
      })
    }

    const checks = [...backend.checks, ...clientChecks].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
    )
    const warningCount = checks.filter((c) => c.severity === 'warning').length
    const infoCount = checks.filter((c) => c.severity === 'info').length

    return {
      isLoading: false,
      data: {
        status: (warningCount > 0 ? 'attention' : 'healthy') as
          | 'healthy'
          | 'attention',
        warningCount,
        infoCount,
        checks,
      },
    }
  }, [
    backendQuery.data,
    backendQuery.isLoading,
    bridgeAvailable,
    relayHealthQuery.data,
    relayStatusQuery.data,
    scheduleQuery.data,
  ])
}

function CheckSeverityIcon({ severity }: { severity: HealthCheckSeverity }) {
  if (severity === 'warning') {
    return (
      <AlertTriangle
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
      />
    )
  }
  if (severity === 'info') {
    return (
      <Info
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
    )
  }
  return (
    <CheckCircle2
      aria-hidden
      className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
    />
  )
}

/**
 * Collapsible health check card for `/sources`.
 * Collapsed by default when all green ("הכל תקין ✓"); expanded when warnings exist.
 */
export function SetupHealthCheckCard() {
  const { data } = useUnifiedHealthCheck()
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null)

  const warningCount = data?.warningCount ?? 0

  // Auto-expand if a warning newly appears and user hasn't manually toggled
  useEffect(() => {
    if (warningCount > 0 && userExpanded === null) {
      setUserExpanded(true)
    }
  }, [warningCount, userExpanded])

  if (!data || data.checks.length === 0) return null

  const isOpen = userExpanded ?? warningCount > 0
  const hasWarnings = warningCount > 0

  return (
    <section
      aria-label="בדיקת תקינות נתונים"
      className={cn(
        'rounded-xl border bg-card',
        hasWarnings && 'border-amber-500/40 bg-amber-500/5 dark:bg-amber-500/8',
      )}
    >
      <Collapsible open={isOpen} onOpenChange={setUserExpanded}>
        <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-start transition-colors hover:bg-muted/40 focus-visible:outline-ring">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {hasWarnings ? (
              <AlertTriangle
                aria-hidden
                className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
              />
            ) : (
              <ShieldCheck
                aria-hidden
                className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              />
            )}
            <span className="text-sm font-semibold">בדיקת תקינות נתונים</span>
            {hasWarnings ? (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              >
                {warningCount === 1
                  ? 'נקודה אחת לבדיקה'
                  : `${warningCount} נקודות לבדיקה`}
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              >
                הכל תקין ✓
              </Badge>
            )}
            {data.infoCount > 0 && (
              <span className="text-xs text-muted-foreground">
                {data.infoCount === 1
                  ? 'המלצה אחת'
                  : `${data.infoCount} המלצות`}
              </span>
            )}
          </div>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180"
          />
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="divide-y border-t">
            {data.checks.map((check) => (
              <Link
                key={check.id}
                to={check.actionPath}
                className="group flex items-start justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-ring"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <CheckSeverityIcon severity={check.severity} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={cn(
                        'font-medium group-hover:underline',
                        check.severity === 'ok' && 'text-muted-foreground',
                      )}
                    >
                      {check.title}
                    </span>
                    <span className="text-xs/relaxed text-muted-foreground">
                      {check.detail}
                    </span>
                  </div>
                </div>
                <span className="flex shrink-0 items-center gap-1 pt-0.5 text-xs font-medium text-muted-foreground group-hover:text-foreground">
                  <span>{check.actionLabel}</span>
                  <ChevronLeft aria-hidden className="size-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/**
 * Calm heads-up strip for Overview (`/`).
 * Completely quiet (renders nothing) when `warningCount === 0`.
 * Surfaces warnings (missing spouse card, stale sources, missing prices/FX,
 * uncategorized backlog) with direct links to each fix.
 */
export function OverviewHealthStrip() {
  const { data } = useUnifiedHealthCheck()

  if (!data || data.warningCount === 0) return null

  const warnings = data.checks.filter((check) => check.severity === 'warning')

  return (
    <section
      aria-label="בדיקת תקינות נתונים"
      className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/8 px-4 py-3 @lg/page:px-5 dark:bg-amber-500/10"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
          <span>
            {warnings.length === 1
              ? 'נקודה אחת לבדיקה בנתונים'
              : `${warnings.length} נקודות לבדיקה בנתונים`}
          </span>
        </div>
        <Link
          to="/sources"
          className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
        >
          <span>לכל הבדיקות</span>
          <ChevronLeft aria-hidden className="size-3.5" />
        </Link>
      </div>
      <div className="flex flex-col gap-1">
        {warnings.map((check) => (
          <Link
            key={check.id}
            to={check.actionPath}
            className="group flex items-start justify-between gap-3 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-background/60 focus-visible:outline-ring"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium group-hover:underline">
                {check.title}
              </span>
              <span className="text-xs/relaxed text-muted-foreground">
                {check.detail}
              </span>
            </div>
            <span className="flex shrink-0 items-center gap-1 pt-0.5 text-xs font-medium text-muted-foreground group-hover:text-foreground">
              <span>{check.actionLabel}</span>
              <ChevronLeft aria-hidden className="size-3.5" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}
