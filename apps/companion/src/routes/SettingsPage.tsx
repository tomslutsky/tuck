import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react'
import type { RawIngestionProvider } from '@famfin/collector'
import { ConnectFamFin } from '~/components/ConnectFamFin'
import { Alert, AlertDescription } from '~/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '~/components/ui/alert-dialog'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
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
  DialogTrigger,
} from '~/components/ui/dialog'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import { Separator } from '~/components/ui/separator'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  companionKeys,
  getBridge,
  isElectronBridgeAvailable,
  scheduleStatusQueryOptions,
} from '~/lib/collectorClient'
import {
  formatFriendlyError,
  formatTime,
  formatTimestamp,
  getHostLabel,
  getProviderDisplayName,
  getStageLabel,
} from '~/lib/format'
import { useConnection, useProviderStates } from '~/lib/hooks'
import { FEATURED_PROVIDER } from '~/lib/providers'
import { cn } from '~/lib/utils'
import type { ScheduleConfig } from '~/types/famfin.d.ts'

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, '0')}:00`,
}))

function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

export function SettingsPage() {
  const queryClient = useQueryClient()
  const { configQuery } = useConnection()
  const { states } = useProviderStates()
  const { logs, isRunning, active, triggerSync, clearLogs } = useSyncActivity()

  const [reconnectOpen, setReconnectOpen] = useState(false)
  const [devOpen, setDevOpen] = useState(false)
  const [fixtureProvider, setFixtureProvider] =
    useState<RawIngestionProvider>(FEATURED_PROVIDER)

  const scheduleQuery = useQuery(scheduleStatusQueryOptions())

  useEffect(() => {
    if (!isElectronBridgeAvailable()) return
    const unsubscribe = getBridge().onScheduleUpdated((status) => {
      queryClient.setQueryData(companionKeys.scheduleStatus(), status)
      if (!status.state.isRunning) {
        void queryClient.invalidateQueries({
          queryKey: companionKeys.syncPlan(),
        })
      }
    })
    return unsubscribe
  }, [queryClient])

  const updateScheduleMutation = useMutation({
    mutationFn: async (patch: Partial<ScheduleConfig>) => {
      return await getBridge().updateScheduleConfig(patch)
    },
    onSuccess: (status) => {
      queryClient.setQueryData(companionKeys.scheduleStatus(), status)
    },
  })

  const runScheduledNowMutation = useMutation({
    mutationFn: async () => {
      return await getBridge().runScheduledSyncNow()
    },
    onSuccess: (status) => {
      queryClient.setQueryData(companionKeys.scheduleStatus(), status)
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
    },
  })

  const disconnectMutation = useMutation({
    mutationFn: async () => {
      await getBridge().deleteIngestConfig()
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
    },
  })

  const host = getHostLabel(configQuery.data?.ingestUrl)
  const configuredCount = configQuery.data?.configuredProviders.length ?? 0
  const scheduleConfig = scheduleQuery.data?.config ?? {
    enabled: false,
    hour: 8,
    minute: 0,
    openAtLogin: false,
  }
  const scheduleState = scheduleQuery.data?.state ?? {
    lastAttemptAt: null,
    lastSuccessAt: null,
    nextScheduledAt: null,
    isRunning: false,
    lastSummary: null,
  }
  const isAnySyncRunning =
    isRunning || scheduleState.isRunning || runScheduledNowMutation.isPending

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          nativeButton={false}
          render={<Link to="/" />}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה לחשבונות
        </Button>

        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight">הגדרות</h1>
          <p className="text-sm text-muted-foreground">
            חיבור המחשב ל־FamFin, פרטיות וכלים מתקדמים.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden />
              חיבור ל־FamFin
            </CardTitle>
            <Badge variant="teal">
              <CheckCircle2 aria-hidden />
              מחובר
            </Badge>
          </div>
          <CardDescription>
            המחשב הזה מחובר עם מפתח API ייעודי השמור בצורה מאובטחת במחשב.
          </CardDescription>
        </CardHeader>

        {host && (
          <CardContent>
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
              <span className="text-muted-foreground">שרת מחובר</span>
              <bdi dir="ltr" className="font-mono text-xs text-foreground">
                {host}
              </bdi>
            </div>
          </CardContent>
        )}

        <CardFooter className="justify-between gap-2">
          <Dialog open={reconnectOpen} onOpenChange={setReconnectOpen}>
            <DialogTrigger
              render={<Button type="button" variant="outline" size="sm" />}
            >
              <RefreshCw data-icon="inline-start" />
              חיבור מחדש
            </DialogTrigger>
            <DialogContent className="sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>חיבור מחדש ל־FamFin</DialogTitle>
                <DialogDescription>
                  אשרו את החיבור בדפדפן כדי להנפיק מפתח חדש למחשב הזה.
                </DialogDescription>
              </DialogHeader>
              <ConnectFamFin
                currentUrl={configQuery.data?.ingestUrl}
                onConnected={() => setReconnectOpen(false)}
              />
            </DialogContent>
          </Dialog>

          <AlertDialog>
            <AlertDialogTrigger
              render={
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={disconnectMutation.isPending}
                />
              }
            >
              <Unplug data-icon="inline-start" />
              ניתוק החיבור
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>לנתק את המחשב מ־FamFin?</AlertDialogTitle>
                <AlertDialogDescription>
                  מפתח החיבור יוסר מהמחשב. פרטי ההתחברות של הבנקים יישארו
                  שמורים במחשב.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>ביטול</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => disconnectMutation.mutate()}
                >
                  ניתוק
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-4 text-primary" aria-hidden />
              סנכרון יומי אוטומטי
            </CardTitle>
            {scheduleState.isRunning ? (
              <Badge variant="default">
                <Spinner aria-hidden />
                מסנכרן...
              </Badge>
            ) : scheduleConfig.enabled ? (
              <Badge variant="teal">
                <CheckCircle2 aria-hidden />
                פעיל
              </Badge>
            ) : (
              <Badge variant="secondary">כבוי</Badge>
            )}
          </div>
          <CardDescription>
            אם המחשב היה כבוי או ללא חיבור, הסנכרון ירוץ אוטומטית עם החזרה
            וישלים את הימים החסרים.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="schedule-enabled">
                  הפעלת סנכרון יומי אוטומטי
                </FieldLabel>
                <FieldDescription>
                  סגירת החלון תשאיר את האפליקציה פועלת ברקע בשורת התפריטים.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="schedule-enabled"
                checked={scheduleConfig.enabled}
                disabled={
                  scheduleQuery.isLoading || updateScheduleMutation.isPending
                }
                onCheckedChange={(checked) =>
                  updateScheduleMutation.mutate({ enabled: checked })
                }
              />
            </Field>

            <Field
              orientation="horizontal"
              data-disabled={!scheduleConfig.enabled ? 'true' : undefined}
            >
              <FieldContent>
                <FieldLabel htmlFor="schedule-hour">
                  שעת סנכרון יומית
                </FieldLabel>
                <FieldDescription>
                  הסנכרון ירוץ מדי יום בשעה שתיבחר לפי שעון המחשב.
                </FieldDescription>
              </FieldContent>
              <Select
                value={String(scheduleConfig.hour)}
                disabled={
                  !scheduleConfig.enabled ||
                  scheduleQuery.isLoading ||
                  updateScheduleMutation.isPending
                }
                onValueChange={(value) => {
                  if (value !== null) {
                    updateScheduleMutation.mutate({
                      hour: Number(value),
                      minute: 0,
                    })
                  }
                }}
              >
                <SelectTrigger id="schedule-hour" className="w-28">
                  <SelectValue>
                    <bdi dir="ltr" className="font-mono">
                      {formatHourLabel(scheduleConfig.hour)}
                    </bdi>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {HOUR_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        <bdi dir="ltr" className="font-mono">
                          {option.label}
                        </bdi>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="schedule-open-at-login">
                  הפעלה אוטומטית בהדלקת המחשב
                </FieldLabel>
                <FieldDescription>
                  מפעיל את FamFin Companion אוטומטית עם הכניסה למערכת.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="schedule-open-at-login"
                checked={scheduleConfig.openAtLogin}
                disabled={
                  scheduleQuery.isLoading || updateScheduleMutation.isPending
                }
                onCheckedChange={(checked) =>
                  updateScheduleMutation.mutate({ openAtLogin: checked })
                }
              />
            </Field>
          </FieldGroup>

          <Separator />

          <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">סנכרון אוטומטי אחרון</span>
              <span className="text-foreground">
                {formatTimestamp(scheduleState.lastSuccessAt)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">סנכרון מתוזמן הבא</span>
              <span className="text-foreground">
                {scheduleConfig.enabled && scheduleState.nextScheduledAt
                  ? formatTimestamp(scheduleState.nextScheduledAt)
                  : 'לא מתוזמן'}
              </span>
            </div>

            {scheduleState.lastSummary && (
              <>
                <Separator />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">הרצה אחרונה</span>
                  <div className="flex items-center gap-2">
                    {scheduleState.lastSummary.missedCatchUp && (
                      <Badge variant="outline">השלמת פער</Badge>
                    )}
                    {scheduleState.lastSummary.failed === 0 ? (
                      <Badge variant="teal">
                        <CheckCircle2 aria-hidden />
                        הושלם ({scheduleState.lastSummary.succeeded}/
                        {scheduleState.lastSummary.totalProviders})
                      </Badge>
                    ) : (
                      <Badge variant="warning">
                        <AlertCircle aria-hidden />
                        {scheduleState.lastSummary.succeeded}/
                        {scheduleState.lastSummary.totalProviders} הושלמו ·{' '}
                        {scheduleState.lastSummary.failed} שגיאות
                      </Badge>
                    )}
                  </div>
                </div>

                {scheduleState.lastSummary.errors.length > 0 && (
                  <ul className="flex flex-col gap-1 pt-1 text-xs text-destructive">
                    {scheduleState.lastSummary.errors.map((item, idx) => (
                      <li key={`${item.provider}-${idx}`}>
                        <span className="font-medium">
                          {getProviderDisplayName(
                            item.provider as RawIngestionProvider,
                          )}
                          :{' '}
                        </span>
                        {formatFriendlyError(
                          item.message,
                          'הסנכרון לא הושלם.',
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          {runScheduledNowMutation.error && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden />
              <AlertDescription>
                {formatFriendlyError(
                  runScheduledNowMutation.error,
                  'לא ניתן להפעיל סנכרון כרגע.',
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isAnySyncRunning || configuredCount === 0}
            onClick={() => runScheduledNowMutation.mutate()}
          >
            {scheduleState.isRunning || runScheduledNowMutation.isPending ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            סנכרן את כל הספקים עכשיו
          </Button>
          {configuredCount === 0 && (
            <span className="text-xs text-muted-foreground">
              הגדירו לפחות ספק אחד כדי להריץ סנכרון.
            </span>
          )}
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            אבטחה ופרטיות
          </CardTitle>
          <CardDescription>
            כך האפליקציה שומרת על הפרטים שלכם.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2.5 text-sm text-muted-foreground">
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                פרטי ההתחברות לבנקים ומפתח ה־API נשמרים בצורה מוצפנת במחשב
                בלבד ואינם נחשפים לממשק.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                איסוף התנועות מתבצע מקומית מהמחשב שלכם; רק הנתונים הפיננסיים
                נשלחים בחיבור מוצפן אל FamFin.
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Collapsible open={devOpen} onOpenChange={setDevOpen}>
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
            />
          }
        >
          <FlaskConical data-icon="inline-start" />
          כלי פיתוח ובדיקה
          <ChevronDown
            data-icon="inline-end"
            className={cn(devOpen && 'rotate-180')}
          />
        </CollapsibleTrigger>

        <CollapsibleContent>
          <Card className="mt-3">
            <CardHeader>
              <CardTitle>בדיקת דמה מקומית</CardTitle>
              <CardDescription>
                מריצה סנכרון דמה ללא חיבור לבנק וללא שליחת נתונים לשרת.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={fixtureProvider}
                  onValueChange={(value) => {
                    if (value) setFixtureProvider(value as RawIngestionProvider)
                  }}
                >
                  <SelectTrigger className="w-52">
                    <SelectValue>
                      {getProviderDisplayName(fixtureProvider)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {states.map((item) => (
                        <SelectItem
                          key={item.provider.id}
                          value={item.provider.id}
                        >
                          {item.displayName}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isRunning}
                  onClick={() =>
                    triggerSync({
                      provider: fixtureProvider,
                      mode: 'fixture',
                      dryRun: true,
                    })
                  }
                >
                  {isRunning && active?.mode === 'fixture' ? (
                    <Spinner data-icon="inline-start" aria-hidden />
                  ) : (
                    <FlaskConical data-icon="inline-start" />
                  )}
                  הרצת בדיקת דמה
                </Button>
              </div>

              <Separator />

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">יומן פעילות טכני</span>
                  {logs.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={isRunning}
                      onClick={clearLogs}
                    >
                      <Trash2 data-icon="inline-start" />
                      ניקוי
                    </Button>
                  )}
                </div>

                {logs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    לא נרשמה פעילות בהפעלה זו.
                  </p>
                ) : (
                  <ol className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg border bg-muted/30 p-2.5 text-xs">
                    {logs.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-baseline justify-between gap-3"
                      >
                        <span className="text-foreground">
                          {getProviderDisplayName(entry.event.provider)} ·{' '}
                          {getStageLabel(entry.event.stage)}
                        </span>
                        <bdi
                          dir="ltr"
                          className="shrink-0 font-mono text-[11px] text-muted-foreground"
                        >
                          {formatTime(entry.timestamp)}
                        </bdi>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
