import { MobileSyncCard } from '~/components/MobileSyncCard'
import { useTheme } from '~/lib/theme'
import { Disclosure } from '~/components/Disclosure'
import { TaxProfileCard } from '~/components/TaxProfileCard'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  FlaskConical,
  FolderOpen,
  Globe,
  HardDriveUpload,
  LogIn,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Unplug,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog'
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
import { Input } from '~/components/ui/input'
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
  getActiveProviderModels,
  getProviderLabel,
  getSystemSuggestedModel,
  loadAssistantPreferences,
  resolveActiveProvider,
  saveAssistantPreferences,
} from '~/lib/assistantPrefs'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  LAST_BACKUP_EXPORT_KEY,
  appUpdateQueryOptions,
  companionKeys,
  getBridge,
  isElectronBridgeAvailable,
  scheduleStatusQueryOptions,
} from '~/lib/collectorClient'
import {
  formatFriendlyError,
  formatProvider,
  formatTime,
  formatTimestamp,
  getProviderDisplayName,
  getStageLabel,
} from '~/lib/format'
import { useProviderStates } from '~/lib/hooks'
import { FEATURED_PROVIDER } from '~/lib/providers'
import { cn } from '~/lib/utils'
import type { RawIngestionProvider } from '@tuck/collector'
import type {
  AgentProvider,
  AgentProviderPreference,
  AgentProviderStatus,
  AppUpdateProgress,
  AssistantEffort,
  AssistantStatus,
  BackupInfo,
  BrowserStatus,
  RelayDeployStep,
  RelayHealthResult,
  RelayStatus,
} from '../../electron/ipc.ts'
import type { ScheduleConfig } from '~/types/tuck.d.ts'

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, '0')}:00`,
}))

function formatHourLabel(hour: number) {
  return `${String(hour).padStart(2, '0')}:00`
}

function formatByteSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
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
  const [isRecheckingAssistant, setIsRecheckingAssistant] = useState(false)
  const [busyAgentProvider, setBusyAgentProvider] =
    useState<AgentProvider | null>(null)
  const awaitingTerminalRef = useRef(false)
  const [browserStatus, setBrowserStatus] = useState<BrowserStatus | null>(null)
  const [relayStatus, setRelayStatus] = useState<RelayStatus | null>(null)
  const [relayHealth, setRelayHealth] = useState<RelayHealthResult | null>(null)
  const [isCheckingRelayHealth, setIsCheckingRelayHealth] = useState(false)
  const [relayUrlInput, setRelayUrlInput] = useState('')
  const [relayTokenInput, setRelayTokenInput] = useState('')
  const [relayAutoPublish, setRelayAutoPublish] = useState(false)
  const [relayPassphraseInput, setRelayPassphraseInput] = useState('')
  const [relayManualOpen, setRelayManualOpen] = useState(false)
  const [isSavingRelay, setIsSavingRelay] = useState(false)
  const [isPublishingRelay, setIsPublishingRelay] = useState(false)
  const [isClearingRelay, setIsClearingRelay] = useState(false)
  const [isDeployingRelay, setIsDeployingRelay] = useState(false)
  const [relayDeployStep, setRelayDeployStep] =
    useState<RelayDeployStep | null>(null)
  const [deployedPassphrase, setDeployedPassphrase] = useState<string | null>(
    null,
  )
  const [copiedRelayField, setCopiedRelayField] = useState<
    'mcpUrl' | 'passphrase' | 'xattr' | null
  >(null)
  const [relayActionError, setRelayActionError] = useState<string | null>(null)
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null)
  const [isExportingBackup, setIsExportingBackup] = useState(false)
  const [isRestoringBackup, setIsRestoringBackup] = useState(false)
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false)
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: 'success' | 'error'
    message: string
  } | null>(null)
  const [assistantPrefs, setAssistantPrefs] = useState(() =>
    loadAssistantPreferences(),
  )

  useEffect(() => {
    const bridge = window.tuck
    if (!bridge) return
    let active = true
    void bridge.assistantGetStatus().then((res) => {
      if (active) setAssistantStatus(res)
    })
    void bridge.getBrowserStatus().then((res) => {
      if (active) setBrowserStatus(res)
    })
    void bridge.backupGetInfo().then((res) => {
      if (active) setBackupInfo(res)
    })
    void bridge.relayGetStatus().then((res) => {
      if (!active) return
      setRelayStatus(res)
      setRelayUrlInput(res.relayUrl ?? '')
      setRelayAutoPublish(res.autoPublish)
      if (res.configured) {
        setIsCheckingRelayHealth(true)
        void bridge
          .relayCheckHealth()
          .then((health) => {
            if (active) setRelayHealth(health)
          })
          .finally(() => {
            if (active) setIsCheckingRelayHealth(false)
          })
      }
    })
    const unsubscribeDeploy = bridge.onRelayDeployProgress((step) => {
      if (active) setRelayDeployStep(step)
    })
    return () => {
      active = false
      unsubscribeDeploy()
    }
  }, [])

  useEffect(() => {
    function handleWindowFocus() {
      if (!awaitingTerminalRef.current) return
      awaitingTerminalRef.current = false
      const bridge = window.tuck
      if (!bridge) return
      setIsRecheckingAssistant(true)
      void bridge
        .assistantGetStatus({ forceRefresh: true })
        .then((next) => {
          setAssistantStatus(next)
        })
        .finally(() => {
          setIsRecheckingAssistant(false)
        })
    }
    window.addEventListener('focus', handleWindowFocus)
    return () => {
      window.removeEventListener('focus', handleWindowFocus)
    }
  }, [])

  async function recheckAssistantStatus() {
    const bridge = window.tuck
    if (!bridge || isRecheckingAssistant) return
    setIsRecheckingAssistant(true)
    try {
      const [nextAssistant, nextBrowser] = await Promise.all([
        bridge.assistantGetStatus({ forceRefresh: true }),
        bridge.getBrowserStatus(),
      ])
      setAssistantStatus(nextAssistant)
      setBrowserStatus(nextBrowser)
    } finally {
      setIsRecheckingAssistant(false)
    }
  }

  async function handlePickAgentBinary(provider: AgentProvider) {
    const bridge = window.tuck
    if (!bridge) return
    setBusyAgentProvider(provider)
    try {
      const next = await bridge.assistantPickBinary(provider)
      setAssistantStatus(next)
    } finally {
      setBusyAgentProvider(null)
    }
  }

  async function handleResetAgentBinary(provider: AgentProvider) {
    const bridge = window.tuck
    if (!bridge) return
    setBusyAgentProvider(provider)
    try {
      const next = await bridge.assistantResetBinary(provider)
      setAssistantStatus(next)
    } finally {
      setBusyAgentProvider(null)
    }
  }

  async function handleRunAgentLogin(provider: AgentProvider) {
    const bridge = window.tuck
    if (!bridge) return
    setBusyAgentProvider(provider)
    awaitingTerminalRef.current = true
    try {
      const next = await bridge.assistantRunLogin(provider)
      setAssistantStatus(next)
    } finally {
      setBusyAgentProvider(null)
    }
  }

  async function handleOpenAgentInstallTerminal(provider: AgentProvider) {
    const bridge = window.tuck
    if (!bridge) return
    setBusyAgentProvider(provider)
    awaitingTerminalRef.current = true
    try {
      await bridge.assistantOpenInstallTerminal(provider)
    } finally {
      setBusyAgentProvider(null)
    }
  }

  async function checkRelayHealth() {
    const bridge = window.tuck
    if (!bridge || isCheckingRelayHealth) return
    setIsCheckingRelayHealth(true)
    try {
      const health = await bridge.relayCheckHealth()
      setRelayHealth(health)
    } finally {
      setIsCheckingRelayHealth(false)
    }
  }

  async function copyRelayValue(
    field: 'mcpUrl' | 'passphrase' | 'xattr',
    value: string,
  ) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedRelayField(field)
      window.setTimeout(() => {
        setCopiedRelayField((cur) => (cur === field ? null : cur))
      }, 2000)
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleDeployRelayCloudflare(redeploy = false) {
    const bridge = window.tuck
    if (!bridge || isDeployingRelay) return
    setIsDeployingRelay(true)
    setRelayActionError(null)
    setRelayDeployStep({
      step: 'auth',
      message: 'מתחיל הקמה ב־Cloudflare Workers...',
    })
    try {
      const result = await bridge.relayDeployCloudflare({
        passphrase: redeploy ? undefined : relayPassphraseInput.trim() || undefined,
        redeploy,
      })
      setRelayStatus(result.status)
      setRelayHealth(result.health)
      setRelayUrlInput(result.status.relayUrl ?? '')
      setRelayTokenInput('')
      setRelayAutoPublish(result.status.autoPublish)
      setRelayPassphraseInput('')
      if (result.passphrase) {
        setDeployedPassphrase(result.passphrase)
      }
      setRelayManualOpen(false)
    } catch (error) {
      setRelayActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'הקמת שרת ה־Relay ב־Cloudflare נכשלה.',
        ),
      )
    } finally {
      setIsDeployingRelay(false)
      setRelayDeployStep(null)
    }
  }

  async function handleToggleRelayAutoPublish(checked: boolean) {
    const bridge = window.tuck
    setRelayAutoPublish(checked)
    if (!bridge || !relayStatus?.relayUrl) return
    setIsSavingRelay(true)
    setRelayActionError(null)
    try {
      const next = await bridge.relaySaveConfig({
        relayUrl: relayStatus.relayUrl,
        autoPublish: checked,
      })
      setRelayStatus(next)
      setRelayAutoPublish(next.autoPublish)
    } catch (error) {
      setRelayAutoPublish(!checked)
      setRelayActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'עדכון הפרסום האוטומטי נכשל.',
        ),
      )
    } finally {
      setIsSavingRelay(false)
    }
  }

  async function handleSaveRelayConfig(event: React.FormEvent) {
    event.preventDefault()
    const bridge = window.tuck
    if (!bridge || isSavingRelay) return
    setIsSavingRelay(true)
    setRelayActionError(null)
    try {
      const next = await bridge.relaySaveConfig({
        relayUrl: relayUrlInput,
        publishToken: relayTokenInput.trim() || undefined,
        autoPublish: relayAutoPublish,
      })
      setRelayStatus(next)
      setRelayUrlInput(next.relayUrl ?? '')
      setRelayTokenInput('')
      setRelayAutoPublish(next.autoPublish)
      setRelayManualOpen(false)
      if (next.configured) {
        void checkRelayHealth()
      }
    } catch (error) {
      setRelayActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'שמירת הגדרות ה־Relay נכשלה.',
        ),
      )
    } finally {
      setIsSavingRelay(false)
    }
  }

  async function handlePublishRelayNow() {
    const bridge = window.tuck
    if (!bridge || isPublishingRelay) return
    setIsPublishingRelay(true)
    setRelayActionError(null)
    try {
      const next = await bridge.relayPublishNow()
      setRelayStatus(next)
      if (!next.lastError) {
        const health = await bridge.relayCheckHealth()
        setRelayHealth(health)
      }
    } catch (error) {
      setRelayActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'פרסום תמונת המצב נכשל.',
        ),
      )
    } finally {
      setIsPublishingRelay(false)
    }
  }

  async function handleExportBackup() {
    const bridge = window.tuck
    if (!bridge || isExportingBackup) return
    setIsExportingBackup(true)
    setBackupFeedback(null)
    try {
      const res = await bridge.backupExport()
      if (!res.cancelled && res.path) {
        try {
          window.localStorage.setItem(LAST_BACKUP_EXPORT_KEY, String(Date.now()))
          window.dispatchEvent(new Event('tuck:backup-exported'))
        } catch {
          // ignore storage errors
        }
        const fileName = res.path.split(/[\\/]/).pop() ?? res.path
        setBackupFeedback({
          tone: 'success',
          message: `הגיבוי נשמר בהצלחה (${fileName}${res.sizeBytes ? ` · ${formatByteSize(res.sizeBytes)}` : ''}).`,
        })
        const nextInfo = await bridge.backupGetInfo()
        setBackupInfo(nextInfo)
      }
    } catch (error) {
      setBackupFeedback({
        tone: 'error',
        message: formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'שמירת הגיבוי נכשלה.',
        ),
      })
    } finally {
      setIsExportingBackup(false)
    }
  }

  async function handleRestoreBackup() {
    const bridge = window.tuck
    if (!bridge || isRestoringBackup) return
    setRestoreConfirmOpen(false)
    setIsRestoringBackup(true)
    setBackupFeedback(null)
    try {
      const res = await bridge.backupRestore()
      if (!res.cancelled) {
        const parts: Array<string> = []
        if (res.summary) {
          if (res.summary.accounts > 0) {
            parts.push(
              `${res.summary.accounts.toLocaleString('he-IL')} חשבונות`,
            )
          }
          if (res.summary.transactions > 0) {
            parts.push(
              `${res.summary.transactions.toLocaleString('he-IL')} תנועות`,
            )
          }
          if (res.summary.brokerageAccounts > 0) {
            parts.push(
              `${res.summary.brokerageAccounts.toLocaleString('he-IL')} חשבונות השקעה`,
            )
          }
          if (res.summary.pensionAccounts > 0) {
            parts.push(
              `${res.summary.pensionAccounts.toLocaleString('he-IL')} מוצרי פנסיה`,
            )
          }
        }
        const summaryText = parts.length > 0 ? ` (${parts.join(' · ')})` : ''
        setBackupFeedback({
          tone: 'success',
          message: `הגיבוי שוחזר בהצלחה${summaryText}. נשמר גיבוי בטיחות אוטומטי של הנתונים הקודמים.`,
        })
        await queryClient.invalidateQueries()
        const nextInfo = await bridge.backupGetInfo()
        setBackupInfo(nextInfo)
      }
    } catch (error) {
      setBackupFeedback({
        tone: 'error',
        message: formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'שחזור הגיבוי נכשל.',
        ),
      })
    } finally {
      setIsRestoringBackup(false)
    }
  }

  async function handleClearRelayConfig() {
    const bridge = window.tuck
    if (!bridge || isClearingRelay) return
    setIsClearingRelay(true)
    setRelayActionError(null)
    try {
      const next = await bridge.relayClearConfig()
      setRelayStatus(next)
      setRelayHealth(null)
      setDeployedPassphrase(null)
      setRelayUrlInput('')
      setRelayTokenInput('')
      setRelayAutoPublish(false)
    } catch (error) {
      setRelayActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'ניתוק ה־Relay נכשל.',
        ),
      )
    } finally {
      setIsClearingRelay(false)
    }
  }

  function updateAssistantPrefs(patch: {
    preferredProvider?: AgentProviderPreference
    defaultModel?: string
    defaultEffort?: AssistantEffort
  }) {
    const next = { ...assistantPrefs, ...patch }
    if (patch.preferredProvider !== undefined && assistantStatus) {
      const nextModels = getActiveProviderModels(assistantStatus, next)
      if (
        next.defaultModel &&
        !nextModels.some((m) => m.id === next.defaultModel)
      ) {
        next.defaultModel = undefined
      }
    }
    setAssistantPrefs(next)
    saveAssistantPreferences(next)
  }

  function resetAssistantPrefs() {
    const next = {}
    setAssistantPrefs(next)
    saveAssistantPreferences(next)
  }

  const activeProvider = resolveActiveProvider(assistantStatus, assistantPrefs)
  const activeModels = getActiveProviderModels(assistantStatus, assistantPrefs)
  const suggestedModel = getSystemSuggestedModel(activeModels)
  const hasCustomAssistantPrefs = Boolean(
    (assistantPrefs.preferredProvider &&
      assistantPrefs.preferredProvider !== 'auto') ||
      assistantPrefs.defaultModel ||
      assistantPrefs.defaultEffort,
  )

  const scheduleQuery = useQuery(scheduleStatusQueryOptions())
  const updateQuery = useQuery({
    ...appUpdateQueryOptions(),
    enabled: isElectronBridgeAvailable(),
  })
  const [updateOpenError, setUpdateOpenError] = useState<string | null>(null)
  const [updateProgress, setUpdateProgress] =
    useState<AppUpdateProgress | null>(null)
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false)

  useEffect(() => {
    const bridge = window.tuck
    if (!bridge) return
    return bridge.onAppUpdateProgress((next) => {
      setUpdateProgress(next)
      if (next.stage === 'error') {
        setIsInstallingUpdate(false)
      }
    })
  }, [])

  const isOtaInstalling =
    isInstallingUpdate ||
    (updateProgress !== null && updateProgress.stage !== 'error')

  async function handleInstallUpdate() {
    const bridge = window.tuck
    if (!bridge || isOtaInstalling) return
    setUpdateOpenError(null)
    setIsInstallingUpdate(true)
    setUpdateProgress({
      stage: 'downloading',
      percent: 0,
      message: 'מוריד עדכון...',
    })
    try {
      await bridge.appInstallUpdate()
    } catch (error) {
      setIsInstallingUpdate(false)
      setUpdateOpenError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'התקנת העדכון נכשלה.',
        ),
      )
    }
  }

  async function handleOpenUpdateUrl(url: string) {
    const bridge = window.tuck
    if (!bridge) return
    setUpdateOpenError(null)
    try {
      await bridge.appOpenUpdateUrl(url)
    } catch (error) {
      setUpdateOpenError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'פתיחת קישור ההורדה נכשלה.',
        ),
      )
    }
  }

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
      {/* Section 1: כללי ופרופיל */}
      <section
        className="flex flex-col gap-4"
        aria-labelledby="settings-general-heading"
      >
        <h2
          id="settings-general-heading"
          className="text-sm font-semibold text-muted-foreground"
        >
          כללי ופרופיל
        </h2>

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">ערכת נושא</span>
              <span className="text-xs text-muted-foreground">
                מראה בהיר, כהה או לפי הגדרות המערכת.
              </span>
            </div>
            <ToggleGroup
              aria-label="ערכת נושא"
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
          </CardContent>
        </Card>

        <TaxProfileCard />
      </section>

      <Separator />

      {/* Section 2: סנכרון ונתונים */}
      <section
        className="flex flex-col gap-4"
        aria-labelledby="settings-sync-heading"
      >
        <h2
          id="settings-sync-heading"
          className="text-sm font-semibold text-muted-foreground"
        >
          סנכרון ונתונים
        </h2>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-4 text-primary" aria-hidden />
                סנכרון מתוזמן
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
                    Tuck תמשיך לפעול אחרי סגירת החלון.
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
                    הפעלת Tuck בכניסה למחשב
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
                            {formatProvider(item.provider)}
                            {item.label ? ` (${item.label})` : ''}:{' '}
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

            {updateScheduleMutation.error && (
              <Alert variant="destructive">
                <AlertDescription>
                  שמירת הגדרות הסנכרון נכשלה. נסו שוב.
                </AlertDescription>
              </Alert>
            )}

            <Separator />

            <div className="flex flex-col gap-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Globe className="size-3.5" aria-hidden />
                  דפדפן לסנכרון בנקים
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {browserStatus === null ? (
                    <span className="text-xs text-muted-foreground">בודק…</span>
                  ) : browserStatus.found ? (
                    <Badge variant="secondary" className="gap-1.5 font-normal">
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        <bdi dir="ltr">{browserStatus.name ?? 'Chromium'}</bdi> ·{' '}
                        {browserStatus.isCustom
                          ? 'נבחר ידנית'
                          : 'זוהה אוטומטית'}
                      </span>
                    </Badge>
                  ) : (
                    <Badge
                      variant="destructive"
                      className="gap-1.5 font-normal"
                    >
                      <AlertTriangle className="size-3.5" />
                      <span>לא נמצא דפדפן</span>
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      void window.tuck?.pickBrowserExecutable().then((next) => {
                        setBrowserStatus(next)
                      })
                    }}
                  >
                    שינוי דפדפן
                  </Button>
                  {browserStatus?.isCustom && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        void window.tuck
                          ?.resetBrowserExecutable()
                          .then((next) => {
                            setBrowserStatus(next)
                          })
                      }}
                    >
                      זיהוי אוטומטי
                    </Button>
                  )}
                </div>
              </div>
              {browserStatus && !browserStatus.found && (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>נדרש דפדפן לסנכרון בנקים</AlertTitle>
                  <AlertDescription>
                    לא זוהה דפדפן מבוסס Chromium במחשב. התקינו את Google Chrome,
                    Brave או Microsoft Edge כדי להפעיל סנכרון בנקים מקומי.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <DatabaseBackup className="size-4 text-primary" aria-hidden />
                גיבוי ושחזור
              </CardTitle>
              {backupInfo && backupInfo.dbSizeBytes > 0 ? (
                <Badge
                  variant="secondary"
                  className="font-normal tabular-nums"
                >
                  <bdi dir="ltr">{formatByteSize(backupInfo.dbSizeBytes)}</bdi>
                </Badge>
              ) : null}
            </div>
            <CardDescription>
              שמירת עותק מלא של מסד הנתונים המקומי או שחזור מגיבוי קודם.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExportingBackup || isRestoringBackup}
                onClick={() => void handleExportBackup()}
              >
                {isExportingBackup ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                שמירת גיבוי מקומי
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isExportingBackup || isRestoringBackup}
                onClick={() => setRestoreConfirmOpen(true)}
              >
                {isRestoringBackup ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <HardDriveUpload data-icon="inline-start" />
                )}
                שחזור מגיבוי
              </Button>
            </div>

            {backupFeedback && (
              <Alert
                variant={
                  backupFeedback.tone === 'error' ? 'destructive' : 'default'
                }
              >
                {backupFeedback.tone === 'error' ? (
                  <AlertTriangle className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                )}
                <AlertDescription>{backupFeedback.message}</AlertDescription>
              </Alert>
            )}

            {backupInfo && backupInfo.autoBackups.length > 0 && (
              <Disclosure
                compact
                title={`גיבויי בטיחות אוטומטיים (${backupInfo.autoBackups.length})`}
              >
                <ul className="flex flex-col gap-1.5 text-xs">
                  {backupInfo.autoBackups.map((item) => (
                    <li
                      key={item.path}
                      className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className="text-[11px] font-normal"
                        >
                          {item.kind === 'pre-restore'
                            ? 'לפני שחזור'
                            : 'לפני עדכון'}
                        </Badge>
                        <span className="text-foreground">
                          {formatTimestamp(item.modifiedAt)}
                        </span>
                      </div>
                      <bdi
                        dir="ltr"
                        className="font-mono text-[11px] text-muted-foreground tabular-nums"
                      >
                        {formatByteSize(item.sizeBytes)}
                      </bdi>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Download className="size-4 text-primary" aria-hidden />
                עדכוני גרסה
              </CardTitle>
              <div className="flex items-center gap-2">
                {updateQuery.data?.currentVersion && (
                  <Badge variant="outline">
                    <bdi dir="ltr" className="font-mono">
                      v{updateQuery.data.currentVersion}
                    </bdi>
                  </Badge>
                )}
                {updateQuery.isFetching ? (
                  <Badge variant="secondary">
                    <Spinner aria-hidden />
                    בודק...
                  </Badge>
                ) : updateQuery.data?.updateAvailable &&
                  updateQuery.data.latestVersion ? (
                  <Badge variant="default">
                    גרסה חדשה זמינה:{' '}
                    <bdi dir="ltr" className="font-mono">
                      v{updateQuery.data.latestVersion}
                    </bdi>
                  </Badge>
                ) : updateQuery.data && !updateQuery.data.error ? (
                  <Badge
                    variant="secondary"
                    className="gap-1 text-emerald-700 dark:text-emerald-400"
                  >
                    <CheckCircle2 className="size-3.5" aria-hidden />
                    מעודכן
                  </Badge>
                ) : null}
              </div>
            </div>
            <CardDescription>
              בדיקת גרסאות חדשות של Tuck ישירות מ־GitHub Releases.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {updateQuery.data?.updateAvailable && (
              <>
                {updateQuery.data.releaseNotes && (
                  <div className="max-h-32 overflow-y-auto rounded-lg border bg-muted/30 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                    {updateQuery.data.releaseNotes.slice(0, 600)}
                    {updateQuery.data.releaseNotes.length > 600 ? '…' : ''}
                  </div>
                )}

                {updateProgress && updateProgress.stage !== 'error' && (
                  <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/25 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Spinner className="size-3.5" aria-hidden />
                        {updateProgress.message}
                      </span>
                      {updateProgress.stage === 'downloading' &&
                        typeof updateProgress.percent === 'number' && (
                          <bdi dir="ltr" className="font-mono text-[11px]">
                            {updateProgress.percent}%
                          </bdi>
                        )}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      {updateProgress.stage === 'downloading' &&
                      typeof updateProgress.percent === 'number' ? (
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-200"
                          style={{
                            width: `${Math.max(2, updateProgress.percent)}%`,
                          }}
                        />
                      ) : (
                        <div className="h-full w-full animate-pulse rounded-full bg-primary/75" />
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {updateQuery.data.canInstallOta ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isOtaInstalling}
                      onClick={() => void handleInstallUpdate()}
                    >
                      {isOtaInstalling ? (
                        <Spinner data-icon="inline-start" aria-hidden />
                      ) : (
                        <Download data-icon="inline-start" />
                      )}
                      {isOtaInstalling ? 'מתקין עדכון...' : 'עדכן והפעל מחדש'}
                    </Button>
                  ) : (
                    (updateQuery.data.downloadUrl ??
                      updateQuery.data.releaseUrl) && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const target =
                            updateQuery.data.downloadUrl ??
                            updateQuery.data.releaseUrl
                          if (target) void handleOpenUpdateUrl(target)
                        }}
                      >
                        <Download data-icon="inline-start" />
                        הורדת גרסה חדשה
                      </Button>
                    )
                  )}

                  {updateQuery.data.releaseUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground"
                      onClick={() => {
                        if (updateQuery.data.releaseUrl) {
                          void handleOpenUpdateUrl(updateQuery.data.releaseUrl)
                        }
                      }}
                    >
                      <ExternalLink data-icon="inline-start" />
                      פרטי הגרסה
                    </Button>
                  )}
                </div>

                {!updateQuery.data.canInstallOta && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">
                      לאחר העתקת האפליקציה ל־Applications (עבור גרסה לא חתומה):
                    </span>
                    <div className="flex items-center gap-1.5">
                      <code
                        dir="ltr"
                        className="rounded bg-background/80 px-2 py-0.5 font-mono text-[11px] text-foreground"
                      >
                        xattr -cr /Applications/Tuck.app
                      </code>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          void copyRelayValue(
                            'xattr',
                            'xattr -cr /Applications/Tuck.app',
                          )
                        }
                      >
                        {copiedRelayField === 'xattr' ? (
                          <Check data-icon="inline-start" />
                        ) : (
                          <Copy data-icon="inline-start" />
                        )}
                        {copiedRelayField === 'xattr' ? 'הועתק' : 'העתקה'}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {updateQuery.data?.checkedAt
                  ? `נבדק לאחרונה · ${formatTimestamp(updateQuery.data.checkedAt)}`
                  : 'טרם נבדקו עדכונים'}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  updateQuery.isFetching ||
                  isOtaInstalling ||
                  !isElectronBridgeAvailable()
                }
                onClick={() => void updateQuery.refetch()}
              >
                {updateQuery.isFetching ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <RefreshCw data-icon="inline-start" />
                )}
                בדיקת עדכונים
              </Button>
            </div>

            {(updateOpenError ||
              (updateProgress?.stage === 'error'
                ? updateProgress.message
                : null) ||
              updateQuery.data?.error) && (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertDescription>
                  {updateOpenError ??
                    (updateProgress?.stage === 'error'
                      ? updateProgress.message
                      : null) ??
                    updateQuery.data?.error}
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-1 px-1 text-xs text-muted-foreground">
          <p>
            הנתונים והשיחות נשמרים במחשב בלבד. פרטי ההתחברות השמורים מוגנים
            בצרור המפתחות של macOS.
          </p>
          <p>
            בשימוש בעוזר, השאלה ונתונים רלוונטיים נשלחים לעיבוד בספק המקומי
            שנבחר (Claude Code או Codex).
          </p>
        </div>
      </section>

      <Separator />

      {/* Section 3: עוזר AI */}
      <section
        className="flex flex-col gap-4"
        aria-labelledby="settings-ai-heading"
      >
        <h2
          id="settings-ai-heading"
          className="text-sm font-semibold text-muted-foreground"
        >
          עוזר AI
        </h2>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <span>עוזר AI מקומי</span>
              </CardTitle>
              <CardDescription>
                עובד עם המנוי המקומי שלכם ל־Claude Code או ל־Codex (ללא מפתחות
                API נוספים)
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRecheckingAssistant}
                onClick={() => void recheckAssistantStatus()}
              >
                {isRecheckingAssistant ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <RefreshCw data-icon="inline-start" />
                )}
                בדיקה חוזרת
              </Button>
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
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {/* Provider cards (T3-Code style) */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {(['claude', 'codex'] as Array<AgentProvider>).map(
                (providerId) => {
                  const info: AgentProviderStatus | undefined =
                    assistantStatus?.providers[providerId]
                  const isSelected = activeProvider === providerId
                  const binaryPath = info?.binaryPath ?? info?.cliPath
                  const isInstalled = Boolean(binaryPath)
                  const isReady = Boolean(info?.available)
                  const isBusy = busyAgentProvider === providerId
                  const providerSubtitle =
                    providerId === 'claude'
                      ? 'מנוי Claude Pro / Max'
                      : 'מנוי ChatGPT Plus / Pro'

                  return (
                    <div
                      key={providerId}
                      className={cn(
                        'flex flex-col justify-between gap-3 rounded-lg border p-3.5 text-sm transition-colors',
                        isReady && isSelected
                          ? 'border-primary/40 bg-primary/[0.03]'
                          : 'border-border/75 bg-muted/20',
                      )}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-foreground">
                              <bdi dir="ltr">{getProviderLabel(providerId)}</bdi>
                            </span>
                            {isSelected && isReady && (
                              <Badge variant="outline" className="text-[11px]">
                                פעיל
                              </Badge>
                            )}
                          </div>

                          {!info ? (
                            <Badge variant="outline" className="font-normal">
                              בודק…
                            </Badge>
                          ) : isReady ? (
                            <Badge
                              variant="secondary"
                              className="gap-1 bg-emerald-500/12 font-normal text-emerald-700 dark:text-emerald-400"
                            >
                              <CheckCircle2 className="size-3" />
                              מוכן
                            </Badge>
                          ) : isInstalled ? (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 font-normal text-amber-700 dark:text-amber-400"
                            >
                              דרושה התחברות
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="font-normal text-muted-foreground"
                            >
                              לא מותקן
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                          <span>
                            {isReady
                              ? (info?.accountSummary ?? providerSubtitle)
                              : providerSubtitle}
                          </span>
                          {info?.cliVersion && (
                            <span className="font-mono text-[11px] text-muted-foreground/90">
                              <bdi dir="ltr">{info.cliVersion}</bdi>
                            </span>
                          )}
                          {binaryPath && (
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <code
                                dir="ltr"
                                title={binaryPath}
                                className="min-w-0 truncate rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground/80"
                              >
                                {binaryPath}
                              </code>
                              {info?.isCustomBinary && (
                                <span className="shrink-0 text-[10px] text-primary">
                                  נתיב ידני
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {!info ? null : !isInstalled ? (
                          <>
                            <Button
                              type="button"
                              variant="default"
                              size="xs"
                              disabled={isBusy}
                              onClick={() =>
                                void handleOpenAgentInstallTerminal(providerId)
                              }
                            >
                              {isBusy ? (
                                <Spinner data-icon="inline-start" aria-hidden />
                              ) : (
                                <Terminal data-icon="inline-start" />
                              )}
                              התקנה בטרמינל
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePickAgentBinary(providerId)
                              }
                            >
                              <FolderOpen data-icon="inline-start" />
                              בחירת נתיב ידני
                            </Button>
                          </>
                        ) : !isReady ? (
                          <>
                            <Button
                              type="button"
                              variant="default"
                              size="xs"
                              disabled={isBusy}
                              onClick={() =>
                                void handleRunAgentLogin(providerId)
                              }
                            >
                              {isBusy ? (
                                <Spinner data-icon="inline-start" aria-hidden />
                              ) : (
                                <LogIn data-icon="inline-start" />
                              )}
                              התחברות
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isRecheckingAssistant || isBusy}
                              onClick={() => void recheckAssistantStatus()}
                            >
                              <RefreshCw data-icon="inline-start" />
                              בדיקה חוזרת
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePickAgentBinary(providerId)
                              }
                            >
                              שינוי נתיב
                            </Button>
                            {info.isCustomBinary && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleResetAgentBinary(providerId)
                                }
                              >
                                איפוס נתיב
                              </Button>
                            )}
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePickAgentBinary(providerId)
                              }
                            >
                              <FolderOpen data-icon="inline-start" />
                              שינוי נתיב
                            </Button>
                            {info.isCustomBinary && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleResetAgentBinary(providerId)
                                }
                              >
                                <RotateCcw data-icon="inline-start" />
                                איפוס נתיב
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )
                },
              )}
            </div>

            <FieldGroup>
              <Field>
                <FieldLabel id="assistant-provider-label">ספק מועדף</FieldLabel>
                <ToggleGroup
                  aria-labelledby="assistant-provider-label"
                  value={[assistantPrefs.preferredProvider ?? 'auto']}
                  onValueChange={(values) => {
                    const next = values[0] as
                      | AgentProviderPreference
                      | undefined
                    if (!next) return
                    updateAssistantPrefs({
                      preferredProvider: next === 'auto' ? undefined : next,
                    })
                  }}
                  variant="outline"
                  size="sm"
                >
                  <ToggleGroupItem value="auto">אוטומטי</ToggleGroupItem>
                  <ToggleGroupItem
                    value="claude"
                    disabled={!assistantStatus?.providers.claude.available}
                  >
                    Claude Code
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="codex"
                    disabled={!assistantStatus?.providers.codex.available}
                  >
                    Codex
                  </ToggleGroupItem>
                </ToggleGroup>
                {activeProvider && (
                  <FieldDescription>
                    שיחות חדשות ירוצו דרך{' '}
                    <bdi dir="ltr">{getProviderLabel(activeProvider)}</bdi>.
                  </FieldDescription>
                )}
              </Field>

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
                  disabled={!activeProvider}
                >
                  <SelectTrigger id="assistant-model" className="w-full max-w-sm">
                    <SelectValue>
                      {assistantPrefs.defaultModel
                        ? (activeModels.find(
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
                      {activeModels.map((m) => (
                        <SelectItem key={m.id} value={m.id} dir="ltr">
                          {m.displayName}
                          {m.isDefault ? ' (מומלץ)' : ''}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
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
      </section>

      <Separator />

      <MobileSyncCard />

      {/* Section 4 (Collapsed by default): הגדרות מתקדמות */}
      <section
        className="flex flex-col gap-2"
        aria-labelledby="settings-advanced-heading"
      >
        <Disclosure
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span
                id="settings-advanced-heading"
                className="text-sm font-semibold text-muted-foreground"
              >
                הגדרות מתקדמות
              </span>
              {relayStatus?.configured && (
                <Badge
                  variant="secondary"
                  className="gap-1 bg-emerald-500/12 font-normal text-emerald-700 dark:text-emerald-400"
                >
                  <CheckCircle2 className="size-3" aria-hidden />
                  מחובר
                </Badge>
              )}
            </span>
          }
        >
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-1">
                  <CardTitle className="flex items-center gap-2">
                    <Smartphone className="size-4 text-primary" aria-hidden />
                    MCP בענן
                  </CardTitle>
                  <CardDescription>
                    שרת ה־MCP מאפשר ל־ChatGPT לקרוא תמונת מצב מסוננת. השרת יכול לקרוא את המידע שנשלח אליו.
                  </CardDescription>
                </div>
                {relayStatus?.configured ? (
                  isCheckingRelayHealth && !relayHealth ? (
                    <Badge
                      variant="outline"
                      className="gap-1 font-normal text-muted-foreground"
                    >
                      <Spinner className="size-3" aria-hidden />
                      בודק חיבור
                    </Badge>
                  ) : relayHealth?.ok && relayHealth.hasSnapshot ? (
                    <Badge
                      variant="secondary"
                      className="gap-1 bg-emerald-500/12 font-normal text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-3" />
                      פעיל · <bdi dir="ltr">{relayHealth.latencyMs}ms</bdi>
                    </Badge>
                  ) : relayHealth?.ok ? (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 font-normal text-amber-700 dark:text-amber-400"
                    >
                      מחובר · ממתין לפרסום
                    </Badge>
                  ) : relayHealth && !relayHealth.ok ? (
                    <Badge
                      variant="destructive"
                      className="gap-1 font-normal"
                    >
                      <AlertTriangle className="size-3" />
                      לא זמין
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className="gap-1 bg-emerald-500/12 font-normal text-emerald-700 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-3" />
                      מחובר
                    </Badge>
                  )
                ) : (
                  <Badge
                    variant="outline"
                    className="font-normal text-muted-foreground"
                  >
                    לא מוגדר
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              {!relayStatus?.configured ? (
                <>
                  {relayStatus?.canDeployCloudflare && (
                    <div className="flex flex-col gap-3 rounded-lg border bg-muted/25 p-3.5">
                      <div className="flex flex-col gap-1">
                        <span className="text-sm font-medium">
                          הקמה אוטומטית בחינם (Cloudflare Workers)
                        </span>
                        <span className="text-xs text-muted-foreground">
                          מקים עבורכם שרת אישי מוצפן ב־Cloudflare (ללא כרטיס
                          אשראי), שומר את הטוקן בצרור המפתחות ומפרסם תמונת מצב
                          ראשונה.
                        </span>
                      </div>

                      <Field>
                        <FieldLabel htmlFor="relay-passphrase">
                          סיסמת התחברות ל־ChatGPT (אופציונלי)
                        </FieldLabel>
                        <Input
                          id="relay-passphrase"
                          type="password"
                          dir="ltr"
                          autoComplete="new-password"
                          placeholder="השאירו ריק ליצירת סיסמה חזקה אוטומטית"
                          value={relayPassphraseInput}
                          onChange={(e) =>
                            setRelayPassphraseInput(e.target.value)
                          }
                          disabled={isDeployingRelay}
                        />
                      </Field>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isDeployingRelay}
                          onClick={() =>
                            void handleDeployRelayCloudflare(false)
                          }
                        >
                          {isDeployingRelay ? (
                            <Spinner data-icon="inline-start" aria-hidden />
                          ) : (
                            <CloudUpload data-icon="inline-start" />
                          )}
                          {isDeployingRelay
                            ? (relayDeployStep?.message ??
                              'מקים ב־Cloudflare...')
                            : 'הקמה בלחיצה ב־Cloudflare'}
                        </Button>
                      </div>
                    </div>
                  )}

                  <Collapsible
                    open={relayManualOpen || !relayStatus?.canDeployCloudflare}
                    onOpenChange={setRelayManualOpen}
                  >
                    {relayStatus?.canDeployCloudflare && (
                      <CollapsibleTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="text-muted-foreground"
                          />
                        }
                      >
                        יש לכם כבר שרת Relay? הגדרה ידנית
                        <ChevronDown
                          data-icon="inline-end"
                          className={cn(relayManualOpen && 'rotate-180')}
                        />
                      </CollapsibleTrigger>
                    )}

                    <CollapsibleContent>
                      <form
                        onSubmit={(e) => void handleSaveRelayConfig(e)}
                        className="mt-3 flex flex-col gap-4"
                      >
                        <FieldGroup>
                          <Field>
                            <FieldLabel htmlFor="relay-url">
                              כתובת שרת ה־Relay
                            </FieldLabel>
                            <Input
                              id="relay-url"
                              type="url"
                              dir="ltr"
                              placeholder="https://tuck-mcp-relay.example.workers.dev"
                              value={relayUrlInput}
                              onChange={(e) => setRelayUrlInput(e.target.value)}
                              disabled={isSavingRelay || isDeployingRelay}
                            />
                          </Field>

                          <Field>
                            <FieldLabel htmlFor="relay-token">
                              טוקן פרסום
                            </FieldLabel>
                            <Input
                              id="relay-token"
                              type="password"
                              dir="ltr"
                              autoComplete="off"
                              placeholder="הדביקו את טוקן הפרסום"
                              value={relayTokenInput}
                              onChange={(e) =>
                                setRelayTokenInput(e.target.value)
                              }
                              disabled={isSavingRelay || isDeployingRelay}
                            />
                            <FieldDescription>
                              הטוקן נשמר בצרור המפתחות של macOS בלבד.
                            </FieldDescription>
                          </Field>
                        </FieldGroup>

                        <div className="flex items-center gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={
                              isSavingRelay ||
                              isDeployingRelay ||
                              relayUrlInput.trim().length === 0
                            }
                          >
                            {isSavingRelay && (
                              <Spinner data-icon="inline-start" aria-hidden />
                            )}
                            שמירה וחיבור
                          </Button>
                        </div>
                      </form>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-2.5 rounded-lg border bg-muted/25 p-3.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        כתובת לחיבור ב־ChatGPT (MCP URL)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <code
                          dir="ltr"
                          className="rounded bg-background/80 px-2 py-0.5 font-mono text-xs text-foreground"
                        >
                          {`${relayStatus.relayUrl}/mcp`}
                        </code>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() =>
                            void copyRelayValue(
                              'mcpUrl',
                              `${relayStatus.relayUrl}/mcp`,
                            )
                          }
                        >
                          {copiedRelayField === 'mcpUrl' ? (
                            <Check data-icon="inline-start" />
                          ) : (
                            <Copy data-icon="inline-start" />
                          )}
                          {copiedRelayField === 'mcpUrl' ? 'הועתק' : 'העתקה'}
                        </Button>
                      </div>
                    </div>

                    {deployedPassphrase && (
                      <>
                        <Separator />
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">
                              סיסמת התחברות ל־ChatGPT (שמרו אותה)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <code
                                dir="ltr"
                                className="rounded bg-background px-2 py-0.5 font-mono text-xs text-foreground"
                              >
                                {deployedPassphrase}
                              </code>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  void copyRelayValue(
                                    'passphrase',
                                    deployedPassphrase,
                                  )
                                }
                              >
                                {copiedRelayField === 'passphrase' ? (
                                  <Check data-icon="inline-start" />
                                ) : (
                                  <Copy data-icon="inline-start" />
                                )}
                                {copiedRelayField === 'passphrase'
                                  ? 'הועתק'
                                  : 'העתקה'}
                              </Button>
                            </div>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            ב־ChatGPT: הגדרות ← Connectors ← הוספת חיבור ←
                            הדביקו את הכתובת למעלה ← OAuth ← הזינו את הסיסמה.
                          </span>
                        </div>
                      </>
                    )}

                    <Separator />

                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-muted-foreground">בדיקת שרת</span>
                      <span className="text-foreground">
                        {isCheckingRelayHealth
                          ? 'בודק...'
                          : relayHealth?.ok
                            ? relayHealth.hasSnapshot
                              ? `תקין (${relayHealth.latencyMs}ms) · תמונת מצב זמינה`
                              : `תקין (${relayHealth.latencyMs}ms) · טרם פורסמה תמונת מצב`
                            : relayHealth?.error
                              ? `שגיאה: ${relayHealth.error}`
                              : 'טרם נבדק'}
                      </span>
                    </div>

                    {relayStatus.lastPublishedAt && (
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <span className="text-muted-foreground">
                          פרסום אחרון
                        </span>
                        <span className="text-foreground">
                          {formatTimestamp(relayStatus.lastPublishedAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        isPublishingRelay ||
                        isSavingRelay ||
                        isClearingRelay ||
                        isDeployingRelay
                      }
                      onClick={() => void handlePublishRelayNow()}
                    >
                      {isPublishingRelay ? (
                        <Spinner data-icon="inline-start" aria-hidden />
                      ) : (
                        <Send data-icon="inline-start" />
                      )}
                      פרסום תמונת מצב עכשיו
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isCheckingRelayHealth || isDeployingRelay}
                      onClick={() => void checkRelayHealth()}
                    >
                      {isCheckingRelayHealth ? (
                        <Spinner data-icon="inline-start" aria-hidden />
                      ) : (
                        <Activity data-icon="inline-start" />
                      )}
                      בדיקת חיבור
                    </Button>

                    {relayStatus.hasCloudflareLocalConfig && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isDeployingRelay || isPublishingRelay}
                        onClick={() => void handleDeployRelayCloudflare(true)}
                      >
                        {isDeployingRelay ? (
                          <Spinner data-icon="inline-start" aria-hidden />
                        ) : (
                          <CloudUpload data-icon="inline-start" />
                        )}
                        {isDeployingRelay
                          ? (relayDeployStep?.message ?? 'מעדכן...')
                          : 'עדכון שרת'}
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      disabled={
                        isClearingRelay ||
                        isSavingRelay ||
                        isPublishingRelay ||
                        isDeployingRelay
                      }
                      onClick={() => void handleClearRelayConfig()}
                    >
                      {isClearingRelay ? (
                        <Spinner data-icon="inline-start" aria-hidden />
                      ) : (
                        <Unplug data-icon="inline-start" />
                      )}
                      ניתוק
                    </Button>
                  </div>

                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor="relay-auto-publish">
                        פרסום אוטומטי לאחר סנכרון יומי
                      </FieldLabel>
                      <FieldDescription>
                        כיבוי הפרסום האוטומטי משאיר את תמונת המצב האחרונה זמינה בענן.
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="relay-auto-publish"
                      checked={relayAutoPublish}
                      disabled={isSavingRelay || isClearingRelay}
                      onCheckedChange={(checked) =>
                        void handleToggleRelayAutoPublish(checked)
                      }
                    />
                  </Field>

                  <Collapsible
                    open={relayManualOpen}
                    onOpenChange={setRelayManualOpen}
                  >
                    <CollapsibleTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="text-muted-foreground"
                        />
                      }
                    >
                      עריכת כתובת וטוקן ידנית
                      <ChevronDown
                        data-icon="inline-end"
                        className={cn(relayManualOpen && 'rotate-180')}
                      />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <form
                        onSubmit={(e) => void handleSaveRelayConfig(e)}
                        className="mt-3 flex flex-col gap-4"
                      >
                        <FieldGroup>
                          <Field>
                            <FieldLabel htmlFor="relay-url">
                              כתובת שרת ה־Relay
                            </FieldLabel>
                            <Input
                              id="relay-url"
                              type="url"
                              dir="ltr"
                              value={relayUrlInput}
                              onChange={(e) => setRelayUrlInput(e.target.value)}
                              disabled={isSavingRelay || isClearingRelay}
                            />
                          </Field>

                          <Field>
                            <FieldLabel htmlFor="relay-token">
                              טוקן פרסום
                            </FieldLabel>
                            <Input
                              id="relay-token"
                              type="password"
                              dir="ltr"
                              autoComplete="off"
                              placeholder="שמור בצרור המפתחות — השאירו ריק כדי לא לשנות"
                              value={relayTokenInput}
                              onChange={(e) =>
                                setRelayTokenInput(e.target.value)
                              }
                              disabled={isSavingRelay || isClearingRelay}
                            />
                          </Field>
                        </FieldGroup>

                        <div>
                          <Button
                            type="submit"
                            size="sm"
                            disabled={
                              isSavingRelay ||
                              isClearingRelay ||
                              relayUrlInput.trim().length === 0
                            }
                          >
                            {isSavingRelay && (
                              <Spinner data-icon="inline-start" aria-hidden />
                            )}
                            שמירת שינויים
                          </Button>
                        </div>
                      </form>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}

              {(relayActionError || relayStatus?.lastError) && (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertDescription>
                    {relayActionError ?? relayStatus?.lastError}
                  </AlertDescription>
                </Alert>
              )}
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
                    מריצה סנכרון דמה מקומי ללא חיבור לבנק וללא שמירה במסד
                    הנתונים.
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
                      <span className="text-sm font-medium">
                        יומן פעילות טכני
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="text-muted-foreground"
                          onClick={() => void window.tuck?.openLogsFolder()}
                        >
                          <FolderOpen data-icon="inline-start" />
                          פתיחת תיקיית לוגים
                        </Button>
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
        </Disclosure>
      </section>

      <AlertDialog
        open={restoreConfirmOpen}
        onOpenChange={setRestoreConfirmOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>שחזור נתונים מגיבוי מקומי?</AlertDialogTitle>
            <AlertDialogDescription>
              פעולה זו תחליף את מסד הנתונים הנוכחי בקובץ הגיבוי שתבחרו. לפני
              ההחלפה, Tuck תשמור אוטומטית גיבוי בטיחות של הנתונים הקיימים.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleRestoreBackup()}>
              בחירת קובץ לשחזור
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
