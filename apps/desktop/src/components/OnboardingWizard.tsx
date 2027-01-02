import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isCardAccount, normalizeProviderCurrency } from '@tuck/shared'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CircleAlert,
  FileSpreadsheet,
  Home,
  Info,
  Landmark,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { z } from 'zod'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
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
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Progress } from '~/components/ui/progress'
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import { companionKeys, getBridge } from '~/lib/collectorClient'
import {
  formatFriendlyError,
  formatWholeCurrency,
  getLoginFieldMeta,
  getProviderDisplayName,
  getStageHint,
  getStageLabel,
  getStageProgress,
  getSyncResultHeadline,
} from '~/lib/format'
import { useConnectionStates } from '~/lib/hooks'
import {
  PRIMARY_BANK_IDS,
  computeOnboardingHeadlineInsight,
  detectClientPlatform,
  extractCardOnboardingSuggestions,
  formatCardDetectionWindow,
  getCredentialVaultShortLabel,
  getCredentialVaultText,
  getOnboardingProviderHint,
  normalizeClientPlatform,
  selectOrderedProviders,
  setOnboardingActiveStep,
} from '~/lib/onboarding'
import {
  backendKeys,
  useAccounts,
  useCardDiscrepancies,
  useCreateConnection,
  useMonthlyCashFlow,
  usePortfolioOverview,
  useRecurringCharges,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type {
  ProviderDescriptor,
  RawIngestionProvider,
  SyncProgressEvent,
} from '@tuck/collector'
import type { ClientPlatformKind, OnboardingStep } from '~/lib/onboarding'
import type { PortfolioOverviewData } from '~/lib/trpc'

interface OnboardingWizardProps {
  initialStep: OnboardingStep
  onActivate: () => void
  onComplete: () => void
  onSkip: () => void
}

const STEPS: ReadonlyArray<{ step: OnboardingStep; label: string }> = [
  { step: 1, label: 'בנק ראשון' },
  { step: 2, label: 'כרטיסי אשראי' },
  { step: 3, label: 'סיכום' },
]

const LIVE_SYNC_PHASES: ReadonlyArray<{
  id: string
  label: string
  minProgress: number
}> = [
  { id: 'connect', label: 'פותח חיבור מאובטח לאתר הבנק', minProgress: 1 },
  { id: 'auth', label: 'מתחבר ומאמת גישה לחשבון', minProgress: 38 },
  { id: 'scrape', label: 'אוסף תנועות ויתרות', minProgress: 68 },
  { id: 'save', label: 'שומר את הנתונים מקומית במחשב', minProgress: 88 },
]

function useClientPlatform() {
  const [platform, setPlatform] = useState<ClientPlatformKind>(() =>
    detectClientPlatform(),
  )

  useEffect(() => {
    const bridge = window.tuck
    if (!bridge?.getWindowChromeState) return
    let active = true
    void bridge
      .getWindowChromeState()
      .then((chrome) => {
        if (!active) return
        setPlatform(normalizeClientPlatform(chrome.platform))
      })
      .catch(() => {
        // Keep synchronous navigator fallback
      })
    return () => {
      active = false
    }
  }, [])

  return platform
}

function convertAmountToIls(
  amount: number | undefined,
  currency: string,
  rates: PortfolioOverviewData['fxRates'],
) {
  if (amount === undefined) return undefined
  if (currency === 'ILS') return amount
  const fx = rates
    .filter(
      (r) =>
        r.rate > 0 &&
        ((r.fromCurrency === currency && r.toCurrency === 'ILS') ||
          (r.fromCurrency === 'ILS' && r.toCurrency === currency)),
    )
    .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
  if (!fx) return undefined
  const rate = fx.fromCurrency === currency ? fx.rate : 1 / fx.rate
  return amount * rate
}

function StepperHeader({
  currentStep,
  onSkip,
}: {
  currentStep: OnboardingStep
  onSkip: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="שלבי ההתחלה" className="min-w-0 flex-1">
        <ol className="flex items-center gap-2 sm:gap-3">
          {STEPS.map((item, idx) => {
            const isCompleted = currentStep > item.step
            const isActive = currentStep === item.step
            return (
              <li
                key={item.step}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2',
                  idx < STEPS.length - 1 && 'flex-1',
                )}
              >
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors',
                      isCompleted
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500'
                        : isActive
                          ? 'bg-primary text-primary-foreground'
                          : 'border bg-muted/50 text-muted-foreground',
                    )}
                  >
                    {isCompleted ? (
                      <Check className="size-3.5" aria-hidden />
                    ) : (
                      item.step
                    )}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-medium whitespace-nowrap sm:text-sm',
                      isActive
                        ? 'text-foreground'
                        : isCompleted
                          ? 'text-foreground/80'
                          : 'text-muted-foreground',
                    )}
                  >
                    {item.label}
                  </span>
                </div>
                {idx < STEPS.length - 1 && (
                  <div
                    aria-hidden
                    className={cn(
                      'h-px flex-1 transition-colors',
                      isCompleted ? 'bg-emerald-500/60' : 'bg-border',
                    )}
                  />
                )}
              </li>
            )
          })}
        </ol>
      </nav>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 shrink-0 px-2.5 text-xs text-muted-foreground hover:text-foreground"
        onClick={onSkip}
      >
        דלג לסקירה
      </Button>
    </div>
  )
}

function LiveSyncProgress({
  displayName,
  stage,
}: {
  displayName: string
  stage: SyncProgressEvent['stage'] | null
}) {
  const progress = getStageProgress(stage)
  const stageLabel = stage ? getStageLabel(stage) : 'מתחיל סנכרון…'
  const stageHint = stage ? getStageHint(stage) : undefined

  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-3.5 rounded-lg border bg-background p-4"
    >
      <div className="flex items-center gap-2.5">
        <Spinner className="size-4 shrink-0 text-primary" aria-hidden />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">מסנכרן את {displayName}…</span>
          <span className="text-xs text-muted-foreground">
            {stageLabel}
            {stageHint ? ` · ${stageHint}` : ''}
          </span>
        </div>
      </div>

      <Progress value={progress} aria-label="התקדמות הסנכרון" />

      <ol className="flex flex-col gap-1.5 pt-0.5 text-xs">
        {LIVE_SYNC_PHASES.map((phase, idx) => {
          const nextPhase = LIVE_SYNC_PHASES[idx + 1]
          const isDone =
            stage === 'completed' ||
            (nextPhase ? progress >= nextPhase.minProgress : false)
          const isCurrent =
            !isDone &&
            progress >= phase.minProgress &&
            (!nextPhase || progress < nextPhase.minProgress)

          return (
            <li
              key={phase.id}
              className={cn(
                'flex items-center gap-2 transition-colors',
                isDone
                  ? 'text-foreground/80'
                  : isCurrent
                    ? 'font-medium text-foreground'
                    : 'text-muted-foreground/70',
              )}
            >
              {isDone ? (
                <CheckCircle2
                  className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
              ) : isCurrent ? (
                <Spinner className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : (
                <span
                  aria-hidden
                  className="mx-1 size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
                />
              )}
              <span>{phase.label}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

interface InlineProviderConnectProps {
  provider: ProviderDescriptor
  platform: ClientPlatformKind
  existingConnectionId?: string
  backLabel: string
  onBack: () => void
  onSyncStarted: () => void
  onSyncSuccess: (providerId: RawIngestionProvider, connectionId: string) => void
}

function InlineProviderConnect({
  provider,
  platform,
  existingConnectionId,
  backLabel,
  onBack,
  onSyncStarted,
  onSyncSuccess,
}: InlineProviderConnectProps) {
  const queryClient = useQueryClient()
  const createConnection = useCreateConnection()
  const { active, outcome, isRunning, triggerSync } = useSyncActivity()

  const [submitPhase, setSubmitPhase] = useState<'verifying' | 'saving' | null>(
    null,
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [trackedConnectionId, setTrackedConnectionId] = useState<string | null>(
    existingConnectionId ?? null,
  )
  const [syncLaunched, setSyncLaunched] = useState(false)
  const handledOutcomeRef = useRef<number | null>(null)

  const displayName = getProviderDisplayName(provider.id, provider.name)
  const hint = getOnboardingProviderHint(provider.id)
  const trustBullets = useMemo(
    () => [
      'נכנסים לאתר הבנק מהמחשב שלך בלבד',
      getCredentialVaultText(platform),
      'לוקח כדקה; בפעם הראשונה ייתכן קוד SMS מהבנק',
      'Tuck לא שולחת נתונים לשום שרת חיצוני',
    ],
    [platform],
  )

  const credentialsSchema = useMemo(() => {
    const shape: Record<string, z.ZodString> = {}
    for (const fieldName of provider.loginFields) {
      const meta = getLoginFieldMeta(fieldName)
      shape[fieldName] = z
        .string()
        .trim()
        .min(1, `יש להזין ${meta.label}`)
    }
    return z.object(shape)
  }, [provider.loginFields])

  const defaultValues = useMemo(() => {
    const values: Record<string, string> = {}
    for (const fieldName of provider.loginFields) {
      values[fieldName] = ''
    }
    return values
  }, [provider.loginFields])

  const connectAndSyncMutation = useMutation({
    mutationFn: async (credentials: Record<string, string>) => {
      const trimmed: Record<string, string> = {}
      for (const [k, v] of Object.entries(credentials)) {
        trimmed[k] = v.trim()
      }

      onSyncStarted()
      setSubmitPhase('verifying')
      await getBridge().testProviderCredentials(provider.id, trimmed)

      setSubmitPhase('saving')
      let connectionId = trackedConnectionId
      if (!connectionId) {
        const created = await createConnection.mutateAsync({
          provider: provider.id,
          label: '',
        })
        connectionId = created.id
        setTrackedConnectionId(connectionId)
      }

      await getBridge().saveProviderCredentials(
        provider.id,
        trimmed,
        connectionId,
      )
      return { connectionId }
    },
    onSuccess: ({ connectionId }) => {
      setErrorMessage(null)
      setSyncLaunched(true)
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connections,
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connection(connectionId),
      })
      triggerSync({
        provider: provider.id,
        connectionId,
        displayLabel: displayName,
        mode: 'auto',
      })
    },
    onError: (err) => {
      setErrorMessage(
        formatFriendlyError(
          err,
          'ההתחברות למוסד הפיננסי לא הצליחה. בדקו את הפרטים ונסו שוב.',
        ),
      )
    },
    onSettled: () => {
      setSubmitPhase(null)
    },
  })

  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: credentialsSchema,
    },
    onSubmit: async ({ value }) => {
      setErrorMessage(null)
      await connectAndSyncMutation.mutateAsync(value)
    },
  })

  const isThisSyncActive = Boolean(
    active &&
      (trackedConnectionId
        ? active.connectionId === trackedConnectionId
        : active.provider === provider.id),
  )

  const matchingOutcome =
    syncLaunched &&
    outcome &&
    (trackedConnectionId
      ? outcome.connectionId === trackedConnectionId ||
        outcome.provider === provider.id
      : outcome.provider === provider.id)
      ? outcome
      : null

  useEffect(() => {
    if (
      matchingOutcome &&
      matchingOutcome.kind === 'success' &&
      trackedConnectionId &&
      handledOutcomeRef.current !== matchingOutcome.finishedAt
    ) {
      handledOutcomeRef.current = matchingOutcome.finishedAt
      onSyncSuccess(provider.id, trackedConnectionId)
    }
  }, [matchingOutcome, onSyncSuccess, provider.id, trackedConnectionId])

  const isFormBusy =
    connectAndSyncMutation.isPending || isThisSyncActive || isRunning
  const formId = `wizard-connect-form-${provider.id}`

  return (
    <Card className="border-primary/20 bg-muted/15">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ProviderIcon provider={provider.id} />
            <div className="flex flex-col">
              <CardTitle className="text-base">{displayName}</CardTitle>
              <CardDescription className="text-xs">
                הזינו פרטי התחברות לסנכרון מקומי ומאובטח
              </CardDescription>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={connectAndSyncMutation.isPending || isThisSyncActive}
            onClick={onBack}
          >
            <ArrowRight data-icon="inline-start" />
            {backLabel}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {!isThisSyncActive && matchingOutcome?.kind !== 'success' && (
          <div
            aria-label="פרטיות ואבטחת התחברות"
            className="flex flex-col gap-2 rounded-lg border bg-background/85 px-3.5 py-3 text-xs"
          >
            <div className="flex items-center gap-1.5 font-medium text-foreground">
              <ShieldCheck
                className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
              <span>פרטיות ואבטחה מקומית</span>
            </div>
            <ul className="flex flex-col gap-1.5 text-muted-foreground">
              {trustBullets.map((bullet) => (
                <li key={bullet} className="flex items-start gap-2">
                  <Check
                    className="mt-0.5 size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {hint && !isThisSyncActive && matchingOutcome?.kind !== 'success' && (
          <div className="flex items-start gap-2 rounded-lg border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
            <span>{hint}</span>
          </div>
        )}

        {isThisSyncActive && active ? (
          <LiveSyncProgress displayName={displayName} stage={active.stage} />
        ) : matchingOutcome?.kind === 'success' ? (
          <Alert className="border-emerald-500/40 bg-emerald-500/10 text-foreground">
            <CheckCircle2
              className="size-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
            <AlertTitle className="text-sm font-semibold">
              סונכרן בהצלחה!
            </AlertTitle>
            <AlertDescription className="text-xs">
              {getSyncResultHeadline(matchingOutcome.result)} — הנתונים נשמרו
              מקומית במחשב.
            </AlertDescription>
          </Alert>
        ) : (
          <form
            id={formId}
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void form.handleSubmit()
            }}
          >
            <FieldGroup className="grid gap-3 sm:grid-cols-2">
              {provider.loginFields.map((fieldKey) => {
                const meta = getLoginFieldMeta(fieldKey)
                return (
                  <form.Field key={fieldKey} name={fieldKey}>
                    {(field) => {
                      const invalid =
                        field.state.meta.isTouched && !field.state.meta.isValid
                      const inputId = `wizard-${provider.id}-${fieldKey}`
                      const errorId = `${inputId}-error`
                      return (
                        <Field data-invalid={invalid || undefined}>
                          <FieldLabel htmlFor={inputId}>
                            {meta.label}
                          </FieldLabel>
                          <Input
                            id={inputId}
                            name={field.name}
                            type={meta.secret ? 'password' : 'text'}
                            dir="ltr"
                            autoComplete="off"
                            placeholder={meta.placeholder}
                            disabled={isFormBusy}
                            value={field.state.value ?? ''}
                            onBlur={field.handleBlur}
                            onChange={(event) =>
                              field.handleChange(event.target.value)
                            }
                            aria-invalid={invalid || undefined}
                            aria-describedby={invalid ? errorId : undefined}
                          />
                          {invalid && (
                            <FieldError
                              id={errorId}
                              errors={field.state.meta.errors}
                            />
                          )}
                        </Field>
                      )
                    }}
                  </form.Field>
                )
              })}
            </FieldGroup>
          </form>
        )}

        {errorMessage && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden />
            <AlertTitle>ההתחברות לא הושלמה</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        {matchingOutcome?.kind === 'error' && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden />
            <AlertTitle>הסנכרון של {displayName} לא הושלם</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>
                בדקו את פרטי ההתחברות ונסו שוב. אם נפתח חלון של הבנק, ודאו
                שהשלמתם בו את ההזדהות.
              </span>
              {trackedConnectionId && (
                <div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isRunning}
                    onClick={() =>
                      triggerSync({
                        provider: provider.id,
                        connectionId: trackedConnectionId,
                        displayLabel: displayName,
                        mode: 'auto',
                      })
                    }
                  >
                    <RotateCcw data-icon="inline-start" />
                    ניסיון סנכרון נוסף
                  </Button>
                </div>
              )}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>

      {!isThisSyncActive && matchingOutcome?.kind !== 'success' && (
        <CardFooter className="justify-between gap-2 pt-0">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {getCredentialVaultShortLabel(platform)}
          </span>
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => {
              const busy = isSubmitting || connectAndSyncMutation.isPending
              return (
                <Button type="submit" form={formId} disabled={busy || isRunning}>
                  {busy ? (
                    <Spinner data-icon="inline-start" aria-hidden />
                  ) : (
                    <ShieldCheck data-icon="inline-start" />
                  )}
                  {submitPhase === 'verifying'
                    ? 'מאמת התחברות…'
                    : submitPhase === 'saving'
                      ? 'שומר ומסנכרן…'
                      : 'חבר וסנכרן עכשיו'}
                </Button>
              )
            }}
          </form.Subscribe>
        </CardFooter>
      )}
    </Card>
  )
}

export function OnboardingWizard({
  initialStep,
  onActivate,
  onComplete,
  onSkip,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<OnboardingStep>(initialStep)
  const [selectedBank, setSelectedBank] = useState<ProviderDescriptor | null>(
    null,
  )
  const [syncedBankProvider, setSyncedBankProvider] =
    useState<RawIngestionProvider | null>(null)
  const [selectedCard, setSelectedCard] = useState<ProviderDescriptor | null>(
    null,
  )
  const [sessionConnectedCards, setSessionConnectedCards] = useState<
    Set<RawIngestionProvider>
  >(() => new Set())
  const [lastSyncedCardName, setLastSyncedCardName] = useState<string | null>(
    null,
  )
  const autoAdvanceTimerRef = useRef<number | null>(null)

  const platform = useClientPlatform()
  const { suppressGlobalBanner, dismissOutcome } = useSyncActivity()
  const { providers, connections, isLoading: providersLoading } =
    useConnectionStates()
  const { data: accounts } = useAccounts()
  const { data: discrepancies, isLoading: discrepanciesLoading } =
    useCardDiscrepancies()
  const { data: cashflow } = useMonthlyCashFlow()
  const { data: recurring } = useRecurringCharges()
  const { data: portfolio } = usePortfolioOverview()

  useEffect(() => suppressGlobalBanner(), [suppressGlobalBanner])

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current)
      }
    }
  }, [])

  const primaryBanks = useMemo(
    () => selectOrderedProviders(providers, PRIMARY_BANK_IDS),
    [providers],
  )

  const connectedCardProviders = useMemo(() => {
    const set = new Set<RawIngestionProvider>(sessionConnectedCards)
    for (const acc of accounts ?? []) {
      if (isCardAccount(acc)) {
        set.add(acc.provider as RawIngestionProvider)
      }
    }
    for (const conn of connections) {
      if (
        conn.kind === 'card' &&
        conn.hasCredentials &&
        (conn.plan?.lastSuccessfulSyncAt || conn.connection.lastSyncAt)
      ) {
        set.add(conn.provider.id)
      }
    }
    return set
  }, [accounts, connections, sessionConnectedCards])

  const cardSuggestions = useMemo(
    () =>
      extractCardOnboardingSuggestions({
        discrepancies,
        providers,
        connectedCardProviders,
      }),
    [connectedCardProviders, discrepancies, providers],
  )

  function handleExitComplete() {
    dismissOutcome()
    onComplete()
  }

  function handleExitSkip() {
    dismissOutcome()
    onSkip()
  }

  function goToStep(nextStep: OnboardingStep) {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current)
      autoAdvanceTimerRef.current = null
    }
    setStep(nextStep)
    setOnboardingActiveStep(nextStep)
    onActivate()
  }

  function findReusableConnectionId(providerId: RawIngestionProvider) {
    const existing = connections.find(
      (c) => c.provider.id === providerId && !c.hasCredentials,
    )
    return existing?.connection.id
  }

  function handleBankSyncStarted() {
    setOnboardingActiveStep(1)
    onActivate()
  }

  function handleBankSyncSuccess(providerId: RawIngestionProvider) {
    setSyncedBankProvider(providerId)
    setOnboardingActiveStep(2)
    onActivate()
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current)
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null
      setSelectedBank(null)
      setStep(2)
    }, 1200)
  }

  function handleCardSyncSuccess(providerId: RawIngestionProvider) {
    setSessionConnectedCards((prev) => {
      const next = new Set(prev)
      next.add(providerId)
      return next
    })
    setLastSyncedCardName(getProviderDisplayName(providerId))
    setSelectedCard(null)
  }

  const bankAccounts = useMemo(
    () => (accounts ?? []).filter((a) => !isCardAccount(a)),
    [accounts],
  )

  const activeSyncedBankProvider = useMemo<RawIngestionProvider | null>(() => {
    if (syncedBankProvider) return syncedBankProvider
    const firstBankAccount = bankAccounts[0]
    return firstBankAccount
      ? (firstBankAccount.provider as RawIngestionProvider)
      : null
  }, [bankAccounts, syncedBankProvider])

  const syncedBankReceipt = useMemo(() => {
    if (!activeSyncedBankProvider) return null
    const providerAccounts = bankAccounts.filter(
      (a) => a.provider === activeSyncedBankProvider,
    )
    const count =
      providerAccounts.length > 0
        ? providerAccounts.length
        : bankAccounts.length
    return {
      providerName: getProviderDisplayName(activeSyncedBankProvider),
      accountCount: count,
    }
  }, [activeSyncedBankProvider, bankAccounts])

  const hasSyncedBank = Boolean(activeSyncedBankProvider)
  const hasAnyConnectedCard = connectedCardProviders.size > 0
  const detectionWindowText = formatCardDetectionWindow(
    discrepancies?.windowLabel,
  )

  // Step 3 live summary figures + deterministic headline insight
  const step3Summary = useMemo(() => {
    const accList = accounts ?? []
    const fxRates = portfolio?.fxRates ?? []
    let totalBalanceIls = 0
    let hasKnownBalance = false
    for (const acc of accList) {
      if (acc.balance === undefined) continue
      const currency = normalizeProviderCurrency(acc.currency)
      const ils = convertAmountToIls(acc.balance, currency, fxRates)
      if (ils !== undefined) {
        totalBalanceIls += ils
        hasKnownBalance = true
      }
    }

    const totalBalance = hasKnownBalance ? totalBalanceIls : undefined
    const headlineInsight = computeOnboardingHeadlineInsight({
      accountCount: accList.length,
      totalBalanceIls: totalBalance,
      cashflow,
      recurring,
    })

    return {
      accountCount: accList.length,
      totalBalanceIls: totalBalance,
      headlineInsight,
    }
  }, [accounts, cashflow, portfolio?.fxRates, recurring])

  return (
    <section
      dir="rtl"
      aria-label="אשף התחלה מהירה"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-xl border bg-card p-5 sm:p-7"
    >
      <StepperHeader currentStep={step} onSkip={handleExitSkip} />

      <Separator />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
              איך נתחיל?
            </h2>
            <p className="text-sm text-muted-foreground">
              אפשר לחבר את הבנק ישירות מהמחשב שלך, או להתחיל מייבוא קבצים בלי
              להזין סיסמאות.
            </p>
          </div>

          {!selectedBank && (
            <div
              role="group"
              aria-label="בחירת דרך התחלה"
              className="grid gap-3 sm:grid-cols-2"
            >
              <div className="flex flex-col justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 p-4 text-start">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Landmark className="size-4" aria-hidden />
                  </span>
                  <Badge variant="secondary" className="text-[11px]">
                    מומלץ
                  </Badge>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-foreground">
                    חיבור אוטומטי לבנק
                  </span>
                  <span className="text-xs text-muted-foreground">
                    סנכרון שוטף ומאובטח של יתרות ותנועות ישירות מהמחשב שלך
                  </span>
                </div>
              </div>

              <Link
                to="/sources"
                onClick={handleExitSkip}
                className="group flex flex-col justify-between gap-2 rounded-xl border bg-background/60 p-4 text-start transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-ring"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-foreground">
                    <FileSpreadsheet className="size-4" aria-hidden />
                  </span>
                  <ArrowLeft
                    className="size-4 text-muted-foreground transition-transform group-hover:-translate-x-0.5 group-hover:text-foreground"
                    aria-hidden
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-foreground">
                    ייבוא קובץ (מסלקה / Excel / CSV)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    התחלה מיידית מקבצים קיימים — בלי להזין פרטי בנק
                  </span>
                </div>
              </Link>
            </div>
          )}

          {selectedBank ? (
            <InlineProviderConnect
              key={selectedBank.id}
              provider={selectedBank}
              platform={platform}
              existingConnectionId={findReusableConnectionId(selectedBank.id)}
              backLabel="בחירת בנק אחר"
              onBack={() => setSelectedBank(null)}
              onSyncStarted={handleBankSyncStarted}
              onSyncSuccess={(providerId) => handleBankSyncSuccess(providerId)}
            />
          ) : (
            <div className="flex flex-col gap-2.5">
              <span className="text-xs font-medium text-muted-foreground">
                בחרו את הבנק הראשון שלכם
              </span>
              {providersLoading ? (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-14 rounded-xl" />
                  ))}
                </div>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {primaryBanks.map((bank) => {
                    const displayName = getProviderDisplayName(
                      bank.id,
                      bank.name,
                    )
                    const isAlreadySynced =
                      syncedBankProvider === bank.id ||
                      Boolean(
                        accounts?.some(
                          (a) => a.provider === bank.id && !isCardAccount(a),
                        ),
                      )
                    return (
                      <button
                        key={bank.id}
                        type="button"
                        onClick={() => {
                          setOnboardingActiveStep(1)
                          onActivate()
                          setSelectedBank(bank)
                        }}
                        className={cn(
                          'group flex items-center justify-between gap-3 rounded-xl border bg-background/60 p-3.5 text-start transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-ring',
                          isAlreadySynced &&
                            'border-emerald-500/40 bg-emerald-500/5',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ProviderIcon provider={bank.id} />
                          <span className="truncate text-sm font-medium group-hover:text-foreground">
                            {displayName}
                          </span>
                        </div>
                        {isAlreadySynced ? (
                          <Badge variant="teal" className="shrink-0">
                            <CheckCircle2 aria-hidden />
                            מסונכרן
                          </Badge>
                        ) : (
                          <ArrowLeft
                            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5 group-hover:text-foreground"
                            aria-hidden
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {hasSyncedBank && !selectedBank && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2
                  className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
                <span>הבנק סונכרן בהצלחה! מוכנים להמשיך לכרטיסי האשראי.</span>
              </div>
              <Button type="button" size="sm" onClick={() => goToStep(2)}>
                המשך לשלב הבא
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-5">
          {syncedBankReceipt && !selectedCard && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/8 px-3.5 py-2 text-xs font-medium text-foreground"
            >
              <CheckCircle2
                className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
              <span>
                {syncedBankReceipt.providerName} · מחובר ומסונכרן
                {syncedBankReceipt.accountCount > 0
                  ? syncedBankReceipt.accountCount === 1
                    ? ' · חשבון אחד'
                    : ` · ${syncedBankReceipt.accountCount} חשבונות`
                  : ''}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {cardSuggestions.detected.length > 0
                ? 'זיהינו חיובי אשראי בחשבון הבנק שלך'
                : 'חיבור כרטיסי אשראי (אופציונלי)'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {cardSuggestions.detected.length > 0
                ? 'חבר את הכרטיסים שזיהינו כדי לראות פירוט הוצאות מלא לפי קטגוריות בלי כפילויות.'
                : 'חבר את כרטיסי האשראי שלך כדי לראות פירוט הוצאות מלא לפי קטגוריות בלי כפילויות, או דלג ישר לסיכום.'}
            </p>
          </div>

          {lastSyncedCardName && !selectedCard && (
            <Alert className="border-emerald-500/40 bg-emerald-500/10 text-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
              <AlertDescription className="text-xs">
                {lastSyncedCardName} חובר וסונכרן בהצלחה! אפשר להוסיף כרטיס
                נוסף או להמשיך לסיכום.
              </AlertDescription>
            </Alert>
          )}

          {selectedCard ? (
            <InlineProviderConnect
              key={selectedCard.id}
              provider={selectedCard}
              platform={platform}
              existingConnectionId={findReusableConnectionId(selectedCard.id)}
              backLabel="חזרה לכרטיסי האשראי"
              onBack={() => setSelectedCard(null)}
              onSyncStarted={() => {
                setOnboardingActiveStep(2)
                onActivate()
              }}
              onSyncSuccess={(providerId) => handleCardSyncSuccess(providerId)}
            />
          ) : discrepanciesLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-20 rounded-xl" />
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {cardSuggestions.detected.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  {cardSuggestions.detected.map((item) => {
                    const displayName = getProviderDisplayName(
                      item.provider.id,
                      item.provider.name,
                    )
                    return (
                      <div
                        key={item.provider.id}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-xl border p-4',
                          item.isConnected
                            ? 'border-emerald-500/40 bg-emerald-500/8'
                            : 'border-amber-500/40 bg-amber-500/8 dark:bg-amber-500/10',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ProviderIcon provider={item.provider.id} />
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="truncate text-sm font-semibold">
                              {displayName}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              זיהינו חיובים של{' '}
                              <bdi
                                dir="ltr"
                                className="font-semibold text-foreground tabular-nums"
                              >
                                {formatWholeCurrency(item.detectedAmountIls)}
                              </bdi>{' '}
                              {detectionWindowText}
                            </span>
                          </div>
                        </div>
                        {item.isConnected ? (
                          <Badge variant="teal" className="shrink-0">
                            <CheckCircle2 aria-hidden />
                            מחובר ומסונכרן
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            className="shrink-0"
                            onClick={() => {
                              setLastSyncedCardName(null)
                              setSelectedCard(item.provider)
                            }}
                          >
                            חבר עכשיו
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {cardSuggestions.optional.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  {cardSuggestions.detected.length > 0 && (
                    <>
                      <Separator />
                      <span className="text-xs font-medium text-muted-foreground">
                        כרטיסי אשראי נוספים (אופציונלי)
                      </span>
                    </>
                  )}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {cardSuggestions.optional.map((item) => {
                      const displayName = getProviderDisplayName(
                        item.provider.id,
                        item.provider.name,
                      )
                      return (
                        <button
                          key={item.provider.id}
                          type="button"
                          onClick={() => {
                            setLastSyncedCardName(null)
                            setSelectedCard(item.provider)
                          }}
                          className={cn(
                            'group flex items-center justify-between gap-2.5 rounded-xl border bg-background/60 p-3.5 text-start transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-ring',
                            item.isConnected &&
                              'border-emerald-500/40 bg-emerald-500/5',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ProviderIcon provider={item.provider.id} />
                            <span className="truncate text-sm font-medium">
                              {displayName}
                            </span>
                          </div>
                          {item.isConnected ? (
                            <Badge variant="teal" className="shrink-0">
                              <CheckCircle2 aria-hidden />
                              מחובר ומסונכרן
                            </Badge>
                          ) : (
                            <ArrowLeft
                              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5 group-hover:text-foreground"
                              aria-hidden
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedCard(null)
                goToStep(1)
              }}
            >
              <ArrowRight data-icon="inline-start" />
              חזור
            </Button>
            <Button
              type="button"
              variant={hasAnyConnectedCard ? 'default' : 'outline'}
              onClick={() => {
                setSelectedCard(null)
                goToStep(3)
              }}
            >
              {hasAnyConnectedCard ? 'המשך לסיכום' : 'דלג לשלב הבא'}
              <ArrowLeft data-icon="inline-end" />
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col gap-6">
          {step3Summary.headlineInsight.kind === 'empty' ? (
            <>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Info
                    className="size-5 text-muted-foreground"
                    aria-hidden
                  />
                  <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                    עדיין לא נקלטו תנועות
                  </h2>
                </div>
                <p className="text-sm text-muted-foreground">
                  החיבור נשמר, אבל עדיין לא נקלטו תנועות — אפשר להמשיך לסקירה
                  או לסנכרן ממקורות.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-muted/20 p-4">
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/sources" onClick={handleExitComplete} />}
                >
                  <RotateCcw data-icon="inline-start" />
                  למקורות וסנכרון
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleExitComplete}
                >
                  לסקירה המלאה
                  <ArrowLeft data-icon="inline-end" />
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-5 text-primary" aria-hidden />
                  <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                    התמונה הראשונה שלך מוכנה!
                  </h2>
                </div>
                <p className="text-sm text-muted-foreground">
                  הנתונים סונכרנו מקומית ומנותחים על המחשב שלך.
                </p>
              </div>

              {/* Hero headline insight card */}
              <Card className="border-primary/25 bg-primary/5">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium text-primary">
                    תובנה ראשונה מהנתונים שלך
                  </CardDescription>
                  <CardTitle className="text-lg leading-snug font-semibold sm:text-xl">
                    {step3Summary.headlineInsight.kind === 'recurring' && (
                      <>
                        זיהינו{' '}
                        {step3Summary.headlineInsight.count === 1
                          ? 'מנוי או הוצאה קבועה אחת'
                          : `${step3Summary.headlineInsight.count} מנויים והוצאות קבועות`}{' '}
                        בסך{' '}
                        <bdi dir="ltr" className="tabular-nums">
                          {formatWholeCurrency(
                            step3Summary.headlineInsight.annualTotalIls,
                          )}
                        </bdi>{' '}
                        בשנה
                      </>
                    )}
                    {step3Summary.headlineInsight.kind === 'cashflow' && (
                      <>
                        החודש הוצאתם{' '}
                        <bdi dir="ltr" className="tabular-nums">
                          {formatWholeCurrency(
                            step3Summary.headlineInsight.expensesIls,
                          )}
                        </bdi>{' '}
                        מול הכנסות של{' '}
                        <bdi dir="ltr" className="tabular-nums">
                          {formatWholeCurrency(
                            step3Summary.headlineInsight.incomeIls,
                          )}
                        </bdi>
                      </>
                    )}
                    {step3Summary.headlineInsight.kind === 'accounts' && (
                      <>
                        {step3Summary.headlineInsight.accountCount === 1
                          ? 'מחובר חשבון אחד'
                          : `מחוברים ${step3Summary.headlineInsight.accountCount} חשבונות`}
                        {step3Summary.headlineInsight.totalBalanceIls !==
                        undefined ? (
                          <>
                            {' '}
                            ביתרה כוללת של{' '}
                            <bdi dir="ltr" className="tabular-nums">
                              {formatWholeCurrency(
                                step3Summary.headlineInsight.totalBalanceIls,
                              )}
                            </bdi>
                          </>
                        ) : (
                          ' ומוכנים למעקב'
                        )}
                      </>
                    )}
                  </CardTitle>
                </CardHeader>

                {step3Summary.headlineInsight.kind === 'recurring' &&
                  step3Summary.headlineInsight.topCharges.length > 0 && (
                    <CardContent className="flex flex-col gap-2 pt-0">
                      <ul className="flex flex-wrap gap-2">
                        {step3Summary.headlineInsight.topCharges.map((item) => (
                          <li
                            key={item.id}
                            className="inline-flex items-center gap-1.5 rounded-md border bg-background/80 px-2.5 py-1 text-xs"
                          >
                            <span className="font-medium">
                              {item.displayName}
                            </span>
                            <span className="text-muted-foreground">·</span>
                            <bdi
                              dir="ltr"
                              className="text-muted-foreground tabular-nums"
                            >
                              {formatWholeCurrency(item.monthlyEquivalentIls)}
                              /חודש
                            </bdi>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  )}

                {step3Summary.headlineInsight.kind === 'cashflow' &&
                  step3Summary.headlineInsight.monthLabel && (
                    <CardContent className="pt-0 text-xs text-muted-foreground">
                      נתוני {step3Summary.headlineInsight.monthLabel} על בסיס
                      התנועות שסונכרנו מהבנק והכרטיסים.
                    </CardContent>
                  )}
              </Card>

              {/* Quiet secondary supporting metrics */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1 rounded-xl border bg-muted/15 p-3.5">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Landmark className="size-3.5" aria-hidden />
                    יתרה בחשבונות
                  </span>
                  <bdi
                    dir="ltr"
                    className="w-fit text-lg font-semibold tabular-nums"
                  >
                    {formatWholeCurrency(step3Summary.totalBalanceIls)}
                  </bdi>
                  <span className="text-[11px] text-muted-foreground">
                    {step3Summary.accountCount === 1
                      ? 'חשבון אחד מסונכרן'
                      : `${step3Summary.accountCount} חשבונות מסונכרנים`}
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-xl border bg-muted/15 p-3.5">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <TrendingUp className="size-3.5" aria-hidden />
                    תזרים החודש
                  </span>
                  <bdi
                    dir="ltr"
                    className={cn(
                      'w-fit text-lg font-semibold tabular-nums',
                      cashflow &&
                        cashflow.net.actualRemaining < 0 &&
                        'text-destructive',
                    )}
                  >
                    {formatWholeCurrency(cashflow?.net.actualRemaining)}
                  </bdi>
                  <span className="text-[11px] text-muted-foreground">
                    הוצאות{' '}
                    <bdi dir="ltr" className="tabular-nums">
                      {formatWholeCurrency(cashflow?.spending.total)}
                    </bdi>
                  </span>
                </div>

                <div className="flex flex-col gap-1 rounded-xl border bg-muted/15 p-3.5">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Repeat className="size-3.5" aria-hidden />
                    מנויים וקבועים
                  </span>
                  <div className="flex items-baseline gap-1">
                    <bdi
                      dir="ltr"
                      className="text-lg font-semibold tabular-nums"
                    >
                      {formatWholeCurrency(
                        recurring?.summary.monthlyTotalIls ?? 0,
                      )}
                    </bdi>
                    <span className="text-[11px] text-muted-foreground">
                      /חודש
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {recurring?.summary.activeCount
                      ? `${recurring.summary.activeCount} חיובים פעילים`
                      : 'יזוהו עם הצטברות היסטוריה'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  אפשר להמשיך להשלים אחר כך:
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  nativeButton={false}
                  render={<Link to="/sources" onClick={handleExitComplete} />}
                >
                  <Building2 data-icon="inline-start" />
                  ייבוא מסלקה פנסיונית
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  nativeButton={false}
                  render={<Link to="/accounts" onClick={handleExitComplete} />}
                >
                  <Home data-icon="inline-start" />
                  הוספת דירה / משכנתא
                </Button>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => goToStep(2)}
            >
              <ArrowRight data-icon="inline-start" />
              חזור לכרטיסי אשראי
            </Button>
            {step3Summary.headlineInsight.kind !== 'empty' && (
              <Button type="button" size="lg" onClick={handleExitComplete}>
                לסקירה המלאה
                <ArrowLeft data-icon="inline-end" />
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
