import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Info,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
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

const DISMISSED_CHECKS_KEY = 'tuck.health.dismissed.v1'
const DISMISSED_EVENT = 'tuck:health-dismissed-changed'
const SNOOZE_DURATION_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

type DismissedMap = Record<string, { dismissedAt: number }>

function readDismissedMap(): DismissedMap {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(DISMISSED_CHECKS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, { dismissedAt?: unknown }>
    const now = Date.now()
    const valid: DismissedMap = {}
    for (const [id, entry] of Object.entries(parsed)) {
      if (
        typeof entry.dismissedAt === 'number' &&
        now - entry.dismissedAt < SNOOZE_DURATION_MS
      ) {
        valid[id] = { dismissedAt: entry.dismissedAt }
      }
    }
    return valid
  } catch {
    return {}
  }
}

function writeDismissedMap(map: DismissedMap) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DISMISSED_CHECKS_KEY, JSON.stringify(map))
    window.dispatchEvent(new Event(DISMISSED_EVENT))
  } catch {
    // Ignore storage quota/access errors
  }
}

function useDismissedHealthChecks() {
  const [dismissed, setDismissed] = useState<DismissedMap>(() =>
    readDismissedMap(),
  )

  useEffect(() => {
    const sync = () => setDismissed(readDismissedMap())
    window.addEventListener(DISMISSED_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(DISMISSED_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const dismissCheck = useCallback((id: string) => {
    const next = { ...readDismissedMap(), [id]: { dismissedAt: Date.now() } }
    writeDismissedMap(next)
    setDismissed(next)
  }, [])

  const restoreCheck = useCallback((id: string) => {
    const next = { ...readDismissedMap() }
    delete next[id]
    writeDismissedMap(next)
    setDismissed(next)
  }, [])

  const restoreAllChecks = useCallback(() => {
    writeDismissedMap({})
    setDismissed({})
  }, [])

  return { dismissed, dismissCheck, restoreCheck, restoreAllChecks }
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
  const { dismissed, dismissCheck, restoreCheck, restoreAllChecks } =
    useDismissedHealthChecks()
  const [backupExported, setBackupExported] = useState(() =>
    hasRecordedBackupExport(),
  )

  useEffect(() => {
    const syncBackup = () => setBackupExported(hasRecordedBackupExport())
    window.addEventListener('tuck:backup-exported', syncBackup)
    window.addEventListener('storage', syncBackup)
    return () => {
      window.removeEventListener('tuck:backup-exported', syncBackup)
      window.removeEventListener('storage', syncBackup)
    }
  }, [])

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

  const data = useMemo(() => {
    const backend = backendQuery.data
    if (!backend) return undefined

    const clientChecks: Array<HealthCheckItemDto> = []
    const hasData = backend.checks.length > 0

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

    if (hasData && bridgeAvailable && !backupExported) {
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
    const activeWarnings = checks.filter(
      (c) => c.severity === 'warning' && !dismissed[c.id],
    )
    const activeInfos = checks.filter(
      (c) => c.severity === 'info' && !dismissed[c.id],
    )
    const dismissedChecks = checks.filter(
      (c) => c.severity !== 'ok' && Boolean(dismissed[c.id]),
    )
    const activeChecks = checks.filter(
      (c) => c.severity === 'ok' || !dismissed[c.id],
    )

    return {
      status: (activeWarnings.length > 0 ? 'attention' : 'healthy') as
        | 'healthy'
        | 'attention',
      warningCount: activeWarnings.length,
      infoCount: activeInfos.length,
      activeWarnings,
      activeChecks,
      dismissedChecks,
      checks,
    }
  }, [
    backendQuery.data,
    backupExported,
    bridgeAvailable,
    dismissed,
    relayHealthQuery.data,
    relayStatusQuery.data,
    scheduleQuery.data,
  ])

  return {
    isLoading: backendQuery.isLoading,
    data,
    dismissCheck,
    restoreCheck,
    restoreAllChecks,
  }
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
 * Compact top-navbar health indicator button that opens a dedicated Health Check Dialog.
 * Shows an amber warning count when active warnings exist, or a subtle muted shield when all clear.
 */
export function NavbarHealthIndicator() {
  const { data, dismissCheck, restoreCheck, restoreAllChecks } =
    useUnifiedHealthCheck()
  const [open, setOpen] = useState(false)
  const [showDismissed, setShowDismissed] = useState(false)

  if (!data || data.checks.length === 0) return null

  const hasWarnings = data.warningCount > 0

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="בדיקת תקינות נתונים"
              className={cn(
                'gap-1.5',
                hasWarnings
                  ? 'text-amber-700 hover:bg-amber-500/12 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => setOpen(true)}
            />
          }
        >
          {hasWarnings ? (
            <>
              <AlertTriangle data-icon="inline-start" aria-hidden />
              <span className="tabular-nums text-[0.8rem] leading-none font-semibold">
                {data.warningCount}
              </span>
            </>
          ) : (
            <ShieldCheck aria-hidden />
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs">
          {hasWarnings ? (
            <div className="flex flex-col gap-1">
              <span className="font-medium">
                {data.warningCount === 1
                  ? 'נקודה אחת לבדיקה בנתונים'
                  : `${data.warningCount} נקודות לבדיקה בנתונים`}
              </span>
              {data.activeWarnings.slice(0, 3).map((w) => (
                <span key={w.id} className="text-xs opacity-90">
                  • {w.title}
                </span>
              ))}
            </div>
          ) : (
            <span>בדיקת תקינות נתונים · הכל תקין</span>
          )}
        </TooltipContent>
      </Tooltip>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <DialogTitle>בדיקת תקינות נתונים</DialogTitle>
              {hasWarnings ? (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                >
                  {data.warningCount === 1
                    ? 'נקודה אחת לבדיקה'
                    : `${data.warningCount} נקודות לבדיקה`}
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  הכל תקין ✓
                </Badge>
              )}
            </div>
            <DialogDescription>
              מעקב אוטומטי אחר פערים בין הבנק לכרטיסים, מקורות לא עדכניים
              והמלצות תחזוקה.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col divide-y rounded-lg border">
            {data.activeChecks.map((check) => (
              <div
                key={check.id}
                className="flex items-start justify-between gap-2 px-3.5 py-3 text-sm transition-colors hover:bg-muted/40"
              >
                <Link
                  to={check.actionPath}
                  onClick={() => setOpen(false)}
                  className="group flex min-w-0 flex-1 items-start justify-between gap-3 focus-visible:outline-ring"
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

                {check.severity !== 'ok' && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`השתק התראה: ${check.title}`}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => dismissCheck(check.id)}
                        />
                      }
                    >
                      <BellOff className="size-3.5" aria-hidden />
                    </TooltipTrigger>
                    <TooltipContent side="top">השתק ל־30 יום</TooltipContent>
                  </Tooltip>
                )}
              </div>
            ))}

            {data.dismissedChecks.length > 0 && (
              <div className="flex flex-col gap-2 bg-muted/20 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <button
                    type="button"
                    className="font-medium hover:text-foreground hover:underline"
                    onClick={() => setShowDismissed((prev) => !prev)}
                  >
                    {showDismissed
                      ? 'הסתר התראות מושתקות'
                      : `הצג ${data.dismissedChecks.length} התראות מושתקות`}
                  </button>
                  <button
                    type="button"
                    className="flex items-center gap-1 font-medium hover:text-foreground hover:underline"
                    onClick={restoreAllChecks}
                  >
                    <RotateCcw className="size-3" aria-hidden />
                    <span>שחזר הכל</span>
                  </button>
                </div>

                {showDismissed && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    {data.dismissedChecks.map((check) => (
                      <div
                        key={check.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2 text-xs text-muted-foreground"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-foreground/80">
                            {check.title}
                          </div>
                          <div className="truncate">{check.detail}</div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => restoreCheck(check.id)}
                        >
                          שחזור
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Collapsible health check card for `/sources`.
 * Collapsed by default when all active warnings are clear; supports per-check snooze/restore.
 */
export function SetupHealthCheckCard() {
  const { data, dismissCheck, restoreCheck, restoreAllChecks } =
    useUnifiedHealthCheck()
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null)
  const [showDismissed, setShowDismissed] = useState(false)

  const warningCount = data?.warningCount ?? 0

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
            {data.dismissedChecks.length > 0 && (
              <span className="text-xs text-muted-foreground">
                · {data.dismissedChecks.length} מושתקות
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
            {data.activeChecks.map((check) => (
              <div
                key={check.id}
                className="flex items-start justify-between gap-2 px-4 py-3 text-sm transition-colors hover:bg-muted/40"
              >
                <Link
                  to={check.actionPath}
                  className="group flex min-w-0 flex-1 items-start justify-between gap-3 focus-visible:outline-ring"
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

                {check.severity !== 'ok' && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`השתק התראה: ${check.title}`}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => dismissCheck(check.id)}
                        />
                      }
                    >
                      <BellOff className="size-3.5" aria-hidden />
                    </TooltipTrigger>
                    <TooltipContent side="top">השתק ל־30 יום</TooltipContent>
                  </Tooltip>
                )}
              </div>
            ))}

            {data.dismissedChecks.length > 0 && (
              <div className="flex flex-col gap-2 bg-muted/20 px-4 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <button
                    type="button"
                    className="font-medium hover:text-foreground hover:underline"
                    onClick={() => setShowDismissed((prev) => !prev)}
                  >
                    {showDismissed
                      ? 'הסתר התראות מושתקות'
                      : `הצג ${data.dismissedChecks.length} התראות מושתקות`}
                  </button>
                  <button
                    type="button"
                    className="flex items-center gap-1 font-medium hover:text-foreground hover:underline"
                    onClick={restoreAllChecks}
                  >
                    <RotateCcw className="size-3" aria-hidden />
                    <span>שחזר הכל</span>
                  </button>
                </div>

                {showDismissed && (
                  <div className="flex flex-col gap-1.5 pt-1">
                    {data.dismissedChecks.map((check) => (
                      <div
                        key={check.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2 text-xs text-muted-foreground"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-foreground/80">
                            {check.title}
                          </div>
                          <div className="truncate">{check.detail}</div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => restoreCheck(check.id)}
                        >
                          שחזור
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/**
 * Calm, dismissible heads-up strip for Overview (`/`).
 * Only shows non-dismissed warnings; each row can be snoozed for 30 days in 1 click.
 */
export function OverviewHealthStrip() {
  const { data, dismissCheck } = useUnifiedHealthCheck()

  if (!data || data.warningCount === 0) return null

  const warnings = data.activeWarnings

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
          <div
            key={check.id}
            className="flex items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-background/60"
          >
            <Link
              to={check.actionPath}
              className="group flex min-w-0 flex-1 items-start justify-between gap-3 focus-visible:outline-ring"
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

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`הסתר התראה: ${check.title}`}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => dismissCheck(check.id)}
                  />
                }
              >
                <X className="size-3.5" aria-hidden />
              </TooltipTrigger>
              <TooltipContent side="top">השתק ל־30 יום</TooltipContent>
            </Tooltip>
          </div>
        ))}
      </div>
    </section>
  )
}
