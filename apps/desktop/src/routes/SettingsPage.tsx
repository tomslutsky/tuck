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
  HardDrive,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Alert, AlertDescription } from '~/components/ui/alert'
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
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import {
  SYSTEM_SUGGESTED_EFFORT,
  getSystemSuggestedModel,
  loadAssistantPreferences,
  saveAssistantPreferences,
} from '~/lib/assistantPrefs'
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
  getProviderDisplayName,
  getStageLabel,
} from '~/lib/format'
import { useConnection, useProviderStates } from '~/lib/hooks'
import { FEATURED_PROVIDER } from '~/lib/providers'
import { cn } from '~/lib/utils'
import type { RawIngestionProvider } from '@famfin/collector'
import type { AssistantEffort, AssistantStatus } from '../../electron/ipc.ts'
import type { ScheduleConfig } from '~/types/famfin.d.ts'

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, '0')}:00`,
}))

function formatHourLabel(hour: number) {
  return `${String(hour).padStart(2, '0')}:00`
}

export function SettingsPage() {
  const queryClient = useQueryClient()
  const { configQuery } = useConnection()
  const { states } = useProviderStates()
  const { logs, isRunning, active, triggerSync, clearLogs } = useSyncActivity()

  const [devOpen, setDevOpen] = useState(false)
  const [fixtureProvider, setFixtureProvider] =
    useState<RawIngestionProvider>(FEATURED_PROVIDER)
  const [assistantStatus, setAssistantStatus] =
    useState<AssistantStatus | null>(null)
  const [assistantPrefs, setAssistantPrefs] = useState(() =>
    loadAssistantPreferences(),
  )

  useEffect(() => {
    const bridge = window.famfin
    if (!bridge) return
    let active = true
    void bridge.assistantGetStatus().then((res) => {
      if (active) setAssistantStatus(res)
    })
    return () => {
      active = false
    }
  }, [])

  function updateAssistantPrefs(patch: {
    defaultModel?: string
    defaultEffort?: AssistantEffort
  }) {
    const next = { ...assistantPrefs, ...patch }
    setAssistantPrefs(next)
    saveAssistantPreferences(next)
  }

  function resetAssistantPrefs() {
    const next = {}
    setAssistantPrefs(next)
    saveAssistantPreferences(next)
  }

  const suggestedModel = getSystemSuggestedModel(assistantStatus?.models ?? [])
  const hasCustomAssistantPrefs = Boolean(
    assistantPrefs.defaultModel || assistantPrefs.defaultEffort,
  )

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
          render={<Link to="/sources" />}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה למקורות וסנכרון
        </Button>

        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight">הגדרות ותזמון</h1>
          <p className="text-sm text-muted-foreground">
            אחסון מקומי, תזמון סנכרון יומי, פרטיות וכלים מתקדמים.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="size-4 text-primary" aria-hidden />
              אחסון מקומי ופרטיות
            </CardTitle>
            <Badge variant="teal">
              <CheckCircle2 aria-hidden />
              מקומי בלבד
            </Badge>
          </div>
          <CardDescription>
            כל הנתונים הפיננסיים נשמרים בקובץ SQLite מקומי במחשב זה, ופרטי
            ההתחברות לבנקים ו־IBKR נשמרים ב־macOS Keychain.
          </CardDescription>
        </CardHeader>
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
                  מפעיל את FamFin אוטומטית עם הכניסה למערכת.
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
                פרטי ההתחברות לבנקים, כרטיסי האשראי ו־IBKR נשמרים בצורה מוצפנת
                ב־macOS Keychain בלבד ואינם נחשפים לממשק.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                איסוף התנועות והנתונים הפיננסיים מתבצע ונשמר מקומית בקובץ
                SQLite במחשב זה בלבד, ללא שרת חיצוני.
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>עוזר AI (Codex)</span>
              {assistantStatus?.available && (
                <Badge variant="secondary">מחובר</Badge>
              )}
            </CardTitle>
            <CardDescription>
              ברירות מחדל למודל ולרמת הניתוח בשיחות חדשות. ניתן לשנות גם
              בכל שיחה בנפרד.
            </CardDescription>
          </div>
          {hasCustomAssistantPrefs && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAssistantPrefs}
            >
              <RotateCcw data-icon="inline-start" />
              המלצת המערכת
            </Button>
          )}
        </CardHeader>

        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>מודל ברירת מחדל</FieldLabel>
              <Select
                value={assistantPrefs.defaultModel ?? '__system__'}
                onValueChange={(val) => {
                  if (!val) return
                  updateAssistantPrefs({
                    defaultModel: val === '__system__' ? undefined : val,
                  })
                }}
                disabled={!assistantStatus?.available}
              >
                <SelectTrigger className="w-full max-w-sm">
                  <SelectValue>
                    {assistantPrefs.defaultModel
                      ? (assistantStatus?.models.find(
                          (m) => m.id === assistantPrefs.defaultModel,
                        )?.displayName ?? assistantPrefs.defaultModel)
                      : suggestedModel
                        ? `המלצת המערכת (${suggestedModel.displayName})`
                        : 'המלצת המערכת (ברירת מחדל של Codex)'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__system__">
                      {suggestedModel
                        ? `המלצת המערכת (${suggestedModel.displayName})`
                        : 'המלצת המערכת (ברירת מחדל של Codex)'}
                    </SelectItem>
                    {(assistantStatus?.models ?? []).map((m) => (
                      <SelectItem key={m.id} value={m.id} dir="ltr">
                        {m.displayName}
                        {m.isDefault ? ' (מומלץ)' : ''}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>
                {assistantStatus?.accountSummary
                  ? `מחובר דרך ${assistantStatus.accountSummary}. `
                  : ''}
                המלצת המערכת בוחרת אוטומטית את המודל המומלץ העדכני של Codex.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel>רמת ניתוח (Effort) ברירת מחדל</FieldLabel>
              <ToggleGroup
                value={[
                  assistantPrefs.defaultEffort ?? SYSTEM_SUGGESTED_EFFORT,
                ]}
                onValueChange={(values) => {
                  const next = values[0] as AssistantEffort | undefined
                  if (!next) return
                  updateAssistantPrefs({
                    defaultEffort:
                      next === SYSTEM_SUGGESTED_EFFORT ? undefined : next,
                  })
                }}
                variant="outline"
                size="sm"
              >
                <ToggleGroupItem value="low">נמוך (מומלץ)</ToggleGroupItem>
                <ToggleGroupItem value="medium">בינוני</ToggleGroupItem>
                <ToggleGroupItem value="high">גבוה</ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                <strong>נמוך (מומלץ)</strong> — מהיר ומדויק לשאלות תזרים
                והוצאות שוטפות. <strong>בינוני / גבוה</strong> — לחישובים
                והשוואות מעמיקות יותר (זמן תגובה ארוך יותר).
              </FieldDescription>
            </Field>
          </FieldGroup>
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
                מריצה סנכרון דמה מקומי ללא חיבור לבנק וללא שמירה במסד הנתונים.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={fixtureProvider}
                  onValueChange={(value) => {
                    if (value) setFixtureProvider(value)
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
