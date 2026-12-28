import { useTheme } from '~/lib/theme'
import { Disclosure } from '~/components/Disclosure'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CalendarClock,
  ChevronDown,
  FlaskConical,
  RotateCcw,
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
import { useProviderStates } from '~/lib/hooks'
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
  const { theme, setTheme } = useTheme()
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
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">מראה</h2>
        <ToggleGroup
          aria-label="מראה"
          variant="outline"
          size="sm"
          value={[theme]}
          onValueChange={([value]) => {
            if (value === 'light' || value === 'dark' || value === 'system')
              setTheme(value)
          }}
        >
          <ToggleGroupItem value="system">לפי המערכת</ToggleGroupItem>
          <ToggleGroupItem value="light">בהיר</ToggleGroupItem>
          <ToggleGroupItem value="dark">כהה</ToggleGroupItem>
        </ToggleGroup>
      </section>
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
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="schedule-enabled">סנכרון ברקע</FieldLabel>
                <FieldDescription>
                  FamFin תמשיך לפעול אחרי סגירת החלון.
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
                <FieldLabel htmlFor="schedule-hour">שעת הסנכרון</FieldLabel>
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
                  הפעלת FamFin בכניסה למחשב
                </FieldLabel>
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

          <div className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">הסנכרון הבא</span>
              <span className="text-foreground">
                {scheduleConfig.enabled && scheduleState.nextScheduledAt
                  ? formatTimestamp(scheduleState.nextScheduledAt)
                  : 'לא מתוזמן'}
              </span>
            </div>

            <Disclosure compact title="הסנכרון האחרון">
              <div>
                סנכרון מוצלח אחרון ·{' '}
                {formatTimestamp(scheduleState.lastSuccessAt)}
              </div>
              {scheduleState.lastSummary && (
                <p>
                  {scheduleState.lastSummary.missedCatchUp && 'השלמת פער · '}
                  {scheduleState.lastSummary.succeeded} מתוך{' '}
                  {scheduleState.lastSummary.totalProviders} מקורות עודכנו
                </p>
              )}
            </Disclosure>
            {scheduleState.lastSummary && (
              <>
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
                        {formatFriendlyError(item.message, 'הסנכרון לא הושלם.')}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          {updateScheduleMutation.error && (
            <Alert variant="destructive">
              <AlertDescription>
                שמירת הגדרות הסנכרון נכשלה. נסו שוב.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
      <section className="flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">אחסון ופרטיות</h2>
        <p>
          הנתונים והשיחות נשמרים במחשב. פרטי ההתחברות השמורים מוגנים בצרור
          המפתחות של macOS.
        </p>
        <p>בשימוש בעוזר, השאלה ונתונים רלוונטיים נשלחים לעיבוד ב־Codex.</p>
      </section>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>עוזר Codex</span>
            </CardTitle>
            <CardDescription>ברירות מחדל לשיחות חדשות</CardDescription>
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
              <FieldLabel htmlFor="assistant-model">מודל</FieldLabel>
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
                <SelectTrigger id="assistant-model" className="w-full max-w-sm">
                  <SelectValue>
                    {assistantPrefs.defaultModel
                      ? (assistantStatus?.models.find(
                          (m) => m.id === assistantPrefs.defaultModel,
                        )?.displayName ?? assistantPrefs.defaultModel)
                      : suggestedModel
                        ? `המלצת המערכת (${suggestedModel.displayName})`
                        : 'בחירה אוטומטית'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__system__">
                      {suggestedModel
                        ? `המלצת המערכת (${suggestedModel.displayName})`
                        : 'בחירה אוטומטית'}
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
              {assistantStatus?.accountSummary && (
                <FieldDescription>
                  {assistantStatus.accountSummary}
                </FieldDescription>
              )}
            </Field>

            <Field>
              <FieldLabel id="effort-label">רמת ניתוח</FieldLabel>
              <ToggleGroup
                aria-labelledby="effort-label"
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
                <ToggleGroupItem value="low">נמוכה</ToggleGroupItem>
                <ToggleGroupItem value="medium">בינונית</ToggleGroupItem>
                <ToggleGroupItem value="high">גבוהה</ToggleGroupItem>
              </ToggleGroup>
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
