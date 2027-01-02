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
  Eye,
  EyeOff,
  FileSpreadsheet,
  Home,
  Info,
  Landmark,
  ReceiptText,
  Repeat,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import { z } from 'zod'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '~/components/ui/input-group'
import { Progress } from '~/components/ui/progress'
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import { companionKeys, getBridge } from '~/lib/collectorClient'
import {
  formatCount,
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
  computeOnboardingHeadlineInsight,
  detectClientPlatform,
  extractCardOnboardingSuggestions,
  getOnboardingLiveSyncHint,
  getOnboardingTrustLine,
  markOnboardingCompleted,
  normalizeClientPlatform,
  selectSupportedBanks,
  setOnboardingActiveStep,
  setOnboardingSkipped,
} from '~/lib/onboarding'
import {
  backendKeys,
  useAccounts,
  useCardDiscrepancies,
  useCreateConnection,
  useDataSources,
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

function StepperHeader({ currentStep }: { currentStep: OnboardingStep }) {
  return (
    <nav aria-label="שלבי ההתחלה" className="min-w-0">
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
  )
}

function LiveSyncProgress({
  displayName,
  stage,
  smsHint,
}: {
  displayName: string
  stage: SyncProgressEvent['stage'] | null
  smsHint: string
}) {
  const progress = getStageProgress(stage)
  const stageLabel = stage ? getStageLabel(stage) : 'מתחיל סנכרון…'
  const stageHint = stage ? getStageHint(stage) : undefined

  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-3.5 rounded-lg border bg-muted/20 p-4"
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

      <div className="flex items-start gap-2 border-t pt-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>{smsHint}</span>
      </div>
    </div>
  )
}

interface InlineProviderConnectProps {
  provider: ProviderDescriptor
  platform: ClientPlatformKind
  existingConnectionId?: string
  onSyncStarted: () => void
  onSyncSuccess: (providerId: RawIngestionProvider, connectionId: string) => void
}

function InlineProviderConnect({
  provider,
  platform,
  existingConnectionId,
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
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, boolean>>(
    {},
  )
  const handledOutcomeRef = useRef<number | null>(null)

  const displayName = getProviderDisplayName(provider.id, provider.name)
  const smsHint = getOnboardingLiveSyncHint(provider.id)
  const trustLine = getOnboardingTrustLine(platform)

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
    <div className="flex flex-col gap-4">
      {isThisSyncActive && active ? (
        <LiveSyncProgress
          displayName={displayName}
          stage={active.stage}
          smsHint={smsHint}
        />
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
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup className="grid gap-3.5 sm:grid-cols-2">
            {provider.loginFields.map((fieldKey) => {
              const meta = getLoginFieldMeta(fieldKey)
              const isVisible = Boolean(visibleSecrets[fieldKey])
              return (
                <form.Field key={fieldKey} name={fieldKey}>
                  {(field) => {
                    const invalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    const inputId = `wizard-${provider.id}-${fieldKey}`
                    const errorId = `${inputId}-error`
                    return (
                      <Field data-invalid={invalid || undefined}>
                        <FieldLabel htmlFor={inputId}>{meta.label}</FieldLabel>
                        {meta.secret ? (
                          <InputGroup>
                            <InputGroupInput
                              id={inputId}
                              name={field.name}
                              type={isVisible ? 'text' : 'password'}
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
                            <InputGroupAddon align="inline-end">
                              <InputGroupButton
                                size="icon-xs"
                                disabled={isFormBusy}
                                aria-label={
                                  isVisible ? 'הסתרת סיסמה' : 'הצגת סיסמה'
                                }
                                onClick={() =>
                                  setVisibleSecrets((prev) => ({
                                    ...prev,
                                    [fieldKey]: !prev[fieldKey],
                                  }))
                                }
                              >
                                {isVisible ? (
                                  <EyeOff className="size-3.5" aria-hidden />
                                ) : (
                                  <Eye className="size-3.5" aria-hidden />
                                )}
                              </InputGroupButton>
                            </InputGroupAddon>
                          </InputGroup>
                        ) : (
                          <Input
                            id={inputId}
                            name={field.name}
                            type="text"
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
                        )}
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

          <div className="flex flex-col gap-2.5">
            <form.Subscribe
              selector={(state) => ({
                isSubmitting: state.isSubmitting,
                values: state.values,
              })}
            >
              {({ isSubmitting, values }) => {
                const busy = isSubmitting || connectAndSyncMutation.isPending
                const allFilled = provider.loginFields.every(
                  (key) => (values[key] ?? '').trim().length > 0,
                )
                return (
                  <div>
                    <Button
                      type="submit"
                      disabled={!allFilled || busy || isRunning}
                    >
                      {busy ? (
                        <Spinner data-icon="inline-start" aria-hidden />
                      ) : (
                        <ShieldCheck data-icon="inline-start" />
                      )}
                      {submitPhase === 'verifying'
                        ? 'מאמת התחברות…'
                        : submitPhase === 'saving'
                          ? 'שומר ומסנכרן…'
                          : 'חברו וסנכרנו'}
                    </Button>
                  </div>
                )
              }}
            </form.Subscribe>

            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck
                className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
              <span>{trustLine}</span>
            </p>
          </div>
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
    </div>
  )
}

export function OnboardingWizard({
  initialStep,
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
  const { enterOnboardingFocus, dismissOutcome, isRunning } = useSyncActivity()
  const {
    providers,
    connections,
    isLoading: providersLoading,
  } = useConnectionStates()
  const { data: accounts } = useAccounts()
  const { data: discrepancies, isLoading: discrepanciesLoading } =
    useCardDiscrepancies()
  const { data: cashflow } = useMonthlyCashFlow()
  const { data: recurring } = useRecurringCharges()
  const { data: portfolio } = usePortfolioOverview()
  const { data: dataSources } = useDataSources()

  useEffect(() => enterOnboardingFocus(), [enterOnboardingFocus])

  useEffect(() => {
    setStep(initialStep)
  }, [initialStep])

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current)
      }
    }
  }, [])

  const supportedBanks = useMemo(
    () => selectSupportedBanks(providers),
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

  function handleLinkComplete() {
    dismissOutcome()
    markOnboardingCompleted()
  }

  function handleLinkSkip() {
    dismissOutcome()
    setOnboardingSkipped()
  }

  function goToStep(nextStep: OnboardingStep) {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current)
      autoAdvanceTimerRef.current = null
    }
    setStep(nextStep)
    setOnboardingActiveStep(nextStep)
  }

  function findReusableConnectionId(providerId: RawIngestionProvider) {
    const existing = connections.find(
      (c) => c.provider.id === providerId && !c.hasCredentials,
    )
    return existing?.connection.id
  }

  function handleBankSyncStarted() {
    setOnboardingActiveStep(1)
  }

  function handleBankSyncSuccess(providerId: RawIngestionProvider) {
    setSyncedBankProvider(providerId)
    setOnboardingActiveStep(2)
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

    const totalTransactions = (dataSources ?? []).reduce(
      (sum, source) => sum + source.recordCount,
      0,
    )

    return {
      accountCount: accList.length,
      totalBalanceIls: totalBalance,
      headlineInsight,
      fixedBillCount: recurring?.summary.fixedBillCount ?? 0,
      fixedBillsMonthlyIls: recurring?.summary.fixedBillsMonthlyIls ?? 0,
      totalTransactions,
    }
  }, [accounts, cashflow, dataSources, portfolio?.fxRates, recurring])

  const selectedBankDisplayName = selectedBank
    ? getProviderDisplayName(selectedBank.id, selectedBank.name)
    : null
  const selectedCardDisplayName = selectedCard
    ? getProviderDisplayName(selectedCard.id, selectedCard.name)
    : null

  return (
    <section
      dir="rtl"
      aria-label="אשף התחלה מהירה"
      className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-xl border bg-card p-5 sm:p-7"
    >
      <StepperHeader currentStep={step} />

      <Separator />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          {selectedBank ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <ProviderIcon provider={selectedBank.id} />
                  <div className="flex flex-col gap-0.5">
                    <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                      התחברות ל{selectedBankDisplayName}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      הזינו את פרטי ההתחברות שלכם לסנכרון מקומי ומאובטח
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isRunning}
                  onClick={() => setSelectedBank(null)}
                >
                  <ArrowRight data-icon="inline-start" />
                  בחירת בנק אחר
                </Button>
              </div>

              <InlineProviderConnect
                key={selectedBank.id}
                provider={selectedBank}
                platform={platform}
                existingConnectionId={findReusableConnectionId(selectedBank.id)}
                onSyncStarted={handleBankSyncStarted}
                onSyncSuccess={(providerId) =>
                  handleBankSyncSuccess(providerId)
                }
              />
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  חברו את הבנק הראשון שלכם
                </h2>
                <p className="text-sm text-muted-foreground">
                  בחרו את הבנק שלכם לסנכרון מקומי ומאובטח של יתרות ותנועות
                  ישירות מהמחשב.
                </p>
              </div>

              {providersLoading ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-12 rounded-lg" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {supportedBanks.map((bank) => {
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
                          setSelectedBank(bank)
                        }}
                        className={cn(
                          'flex items-center gap-2.5 rounded-lg border bg-background/70 px-3 py-2.5 text-start transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-ring',
                          isAlreadySynced &&
                            'border-emerald-500/40 bg-emerald-500/5',
                        )}
                      >
                        <Landmark
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {displayName}
                        </span>
                        {isAlreadySynced && (
                          <CheckCircle2
                            className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-label="מסונכרן"
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
                <span>מעדיפים לא להזין סיסמה?</span>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-foreground"
                  nativeButton={false}
                  render={<Link to="/sources" onClick={handleLinkSkip} />}
                >
                  <FileSpreadsheet data-icon="inline-start" />
                  ייבוא קובץ Excel / CSV
                </Button>
              </div>

              {hasSyncedBank && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/35 bg-emerald-500/8 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium sm:text-sm">
                    <CheckCircle2
                      className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                    <span>הבנק סונכרן בהצלחה — אפשר להמשיך לכרטיסי האשראי.</span>
                  </div>
                  <Button type="button" size="sm" onClick={() => goToStep(2)}>
                    המשיכו לשלב הבא
                    <ArrowLeft data-icon="inline-end" />
                  </Button>
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={handleExitSkip}
            >
              דלגו לסקירה
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-5">
          {selectedCard ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <ProviderIcon provider={selectedCard.id} />
                  <div className="flex flex-col gap-0.5">
                    <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                      התחברות ל{selectedCardDisplayName}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      הזינו את פרטי ההתחברות שלכם לסנכרון פירוט ההוצאות
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isRunning}
                  onClick={() => setSelectedCard(null)}
                >
                  <ArrowRight data-icon="inline-start" />
                  חזרה לכרטיסי האשראי
                </Button>
              </div>

              <InlineProviderConnect
                key={selectedCard.id}
                provider={selectedCard}
                platform={platform}
                existingConnectionId={findReusableConnectionId(selectedCard.id)}
                onSyncStarted={() => {
                  setOnboardingActiveStep(2)
                }}
                onSyncSuccess={(providerId) =>
                  handleCardSyncSuccess(providerId)
                }
              />
            </>
          ) : (
            <>
              {syncedBankReceipt && (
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
                    ? 'זיהינו חיובי אשראי בחשבון הבנק שלכם'
                    : 'חיבור כרטיסי אשראי (אופציונלי)'}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {cardSuggestions.detected.length > 0
                    ? 'חברו את הכרטיסים שזיהינו כדי לראות פירוט הוצאות מלא לפי קטגוריות בלי כפילויות.'
                    : 'חברו את כרטיסי האשראי שלכם כדי לראות פירוט הוצאות מלא לפי קטגוריות בלי כפילויות, או דלגו ישר לסיכום.'}
                </p>
              </div>

              {lastSyncedCardName && (
                <Alert className="border-emerald-500/40 bg-emerald-500/10 text-foreground">
                  <CheckCircle2
                    className="size-4 text-emerald-600 dark:text-emerald-400"
                    aria-hidden
                  />
                  <AlertDescription className="text-xs">
                    {lastSyncedCardName} חובר וסונכרן בהצלחה! תוכלו להוסיף כרטיס
                    נוסף או להמשיך לסיכום.
                  </AlertDescription>
                </Alert>
              )}

              {discrepanciesLoading ? (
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
                                : 'border-border bg-muted/25',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <ProviderIcon provider={item.provider.id} />
                              <div className="flex min-w-0 flex-col gap-0.5">
                                <span className="truncate text-sm font-semibold">
                                  {displayName}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  בבנק רואים רק חיוב אחד של{' '}
                                  <bdi
                                    dir="ltr"
                                    className="font-semibold text-foreground tabular-nums"
                                  >
                                    {formatWholeCurrency(
                                      item.detectedAmountIls,
                                    )}
                                  </bdi>{' '}
                                  — חברו את {displayName} כדי לראות על מה הכסף
                                  הלך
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
                                variant="outline"
                                size="sm"
                                className="shrink-0"
                                onClick={() => {
                                  setLastSyncedCardName(null)
                                  setSelectedCard(item.provider)
                                }}
                              >
                                חברו עכשיו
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
                      <div className="grid grid-cols-2 gap-2">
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
                                'flex items-center justify-between gap-2.5 rounded-lg border bg-background/70 px-3 py-2.5 text-start transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-ring',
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
                              {item.isConnected && (
                                <Badge variant="teal" className="shrink-0">
                                  <CheckCircle2 aria-hidden />
                                  מחובר
                                </Badge>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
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
              חזרו
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={handleExitSkip}
              >
                דלגו לסקירה
              </Button>
              <Button
                type="button"
                variant={hasAnyConnectedCard ? 'default' : 'outline'}
                onClick={() => {
                  setSelectedCard(null)
                  goToStep(3)
                }}
              >
                {hasAnyConnectedCard ? 'המשיכו לסיכום' : 'המשיכו'}
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </div>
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
                  החיבור נשמר, אבל עדיין לא נקלטו תנועות — תוכלו להמשיך לסקירה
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
                <Button type="button" size="sm" onClick={handleExitComplete}>
                  לסקירה המלאה
                  <ArrowLeft data-icon="inline-end" />
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  התמונה הראשונה שלכם מוכנה
                </h2>
                <p className="text-sm text-muted-foreground">
                  הנתונים סונכרנו מקומית ומנותחים על המחשב שלכם.
                </p>
              </div>

              {/* Calm, trustworthy hero headline insight */}
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-5">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    תובנה ראשונה מהנתונים שלכם
                  </span>
                  <h3 className="text-lg leading-snug font-semibold sm:text-xl">
                    {step3Summary.headlineInsight.kind === 'subscriptions' && (
                      <>
                        זיהינו{' '}
                        {step3Summary.headlineInsight.count === 1
                          ? 'מנוי אחד'
                          : `${step3Summary.headlineInsight.count} מנויים`}{' '}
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
                        {step3Summary.headlineInsight.monthLabel
                          ? `ב${step3Summary.headlineInsight.monthLabel}`
                          : 'החודש'}{' '}
                        הוצאתם{' '}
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
                  </h3>
                </div>

                {step3Summary.headlineInsight.kind === 'subscriptions' &&
                  step3Summary.headlineInsight.topCharges.length > 0 && (
                    <ul
                      aria-label="מנויים שזוהו"
                      className="flex flex-wrap gap-1.5"
                    >
                      {step3Summary.headlineInsight.topCharges.map((item) => (
                        <li
                          key={item.id}
                          className="inline-flex items-center gap-1.5 rounded-md bg-background/80 px-2.5 py-1 text-xs text-foreground"
                        >
                          <span className="font-medium">
                            {item.displayName}
                          </span>
                          <span className="text-muted-foreground">·</span>
                          <span className="text-muted-foreground">
                            <bdi dir="ltr" className="tabular-nums">
                              {formatWholeCurrency(item.monthlyEquivalentIls)}
                            </bdi>{' '}
                            לחודש
                          </span>
                        </li>
                      ))}
                      {step3Summary.headlineInsight.remainingCount > 0 && (
                        <li className="inline-flex items-center rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                          <bdi dir="ltr" className="tabular-nums">
                            +{step3Summary.headlineInsight.remainingCount}
                          </bdi>
                          &nbsp;נוספים
                        </li>
                      )}
                    </ul>
                  )}

                {step3Summary.headlineInsight.kind === 'cashflow' &&
                  step3Summary.headlineInsight.monthLabel && (
                    <p className="text-xs text-muted-foreground">
                      נתוני {step3Summary.headlineInsight.monthLabel} על בסיס
                      התנועות שסונכרנו מהבנק והכרטיסים.
                    </p>
                  )}
              </div>

              {/* 3 non-duplicative supporting metric cards */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1 rounded-xl border bg-background/60 p-3.5">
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

                <div className="flex flex-col gap-1 rounded-xl border bg-background/60 p-3.5">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <TrendingUp className="size-3.5" aria-hidden />
                    תזרים {cashflow?.monthLabel ?? 'החודש'}
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <bdi
                      dir="ltr"
                      className={cn(
                        'text-lg font-semibold tabular-nums',
                        cashflow &&
                          cashflow.net.actualRemaining < 0 &&
                          'text-destructive',
                      )}
                    >
                      {formatWholeCurrency(cashflow?.net.actualRemaining)}
                    </bdi>
                    <span className="text-[11px] text-muted-foreground">
                      נטו
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span>הכנסות</span>
                      <bdi dir="ltr" className="tabular-nums">
                        {formatWholeCurrency(cashflow?.income.actual)}
                      </bdi>
                    </span>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span>הוצאות</span>
                      <bdi dir="ltr" className="tabular-nums">
                        {formatWholeCurrency(cashflow?.spending.total)}
                      </bdi>
                    </span>
                  </div>
                </div>

                {step3Summary.fixedBillCount > 0 &&
                step3Summary.fixedBillsMonthlyIls > 0 ? (
                  <div className="flex flex-col gap-1 rounded-xl border bg-background/60 p-3.5">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Repeat className="size-3.5" aria-hidden />
                      הוצאות קבועות
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <bdi
                        dir="ltr"
                        className="text-lg font-semibold tabular-nums"
                      >
                        {formatWholeCurrency(step3Summary.fixedBillsMonthlyIls)}
                      </bdi>
                      <span className="text-[11px] text-muted-foreground">
                        לחודש
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {step3Summary.fixedBillCount === 1
                        ? 'הוצאה קבועה אחת'
                        : `${step3Summary.fixedBillCount} הוצאות קבועות`}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 rounded-xl border bg-background/60 p-3.5">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ReceiptText className="size-3.5" aria-hidden />
                      תנועות שנקלטו
                    </span>
                    <bdi
                      dir="ltr"
                      className="w-fit text-lg font-semibold tabular-nums"
                    >
                      {formatCount(step3Summary.totalTransactions)}
                    </bdi>
                    <span className="text-[11px] text-muted-foreground">
                      סווגו אוטומטית מקומית
                    </span>
                  </div>
                )}
              </div>

              {/* Clearly actionable next-step buttons */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  אפשר להשלים בהמשך:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<Link to="/sources" onClick={handleLinkComplete} />}
                  >
                    <Building2 data-icon="inline-start" />
                    ייבוא מסלקה פנסיונית
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={
                      <Link to="/accounts" onClick={handleLinkComplete} />
                    }
                  >
                    <Home data-icon="inline-start" />
                    הוספת דירה / משכנתא
                  </Button>
                </div>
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
              חזרו לכרטיסי האשראי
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
