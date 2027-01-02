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
  CreditCard,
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
  getLoginFieldMeta,
  getProviderDisplayName,
  getStageHint,
  getStageLabel,
  getStageProgress,
  getSyncResultHeadline,
  formatWholeCurrency,
} from '~/lib/format'
import { useConnectionStates } from '~/lib/hooks'
import {
  PRIMARY_BANK_IDS,
  extractCardOnboardingSuggestions,
  getOnboardingProviderHint,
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
import type { ProviderDescriptor, RawIngestionProvider } from '@tuck/collector'
import type { OnboardingStep } from '~/lib/onboarding'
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
  { step: 3, label: 'התמונה שלך מוכנה' },
]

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
    <nav aria-label="שלבי ההתחלה" className="w-full">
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

interface InlineProviderConnectProps {
  provider: ProviderDescriptor
  existingConnectionId?: string
  backLabel: string
  onBack: () => void
  onSyncStarted: () => void
  onSyncSuccess: (providerId: RawIngestionProvider, connectionId: string) => void
}

function InlineProviderConnect({
  provider,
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
        {hint && (
          <div className="flex items-start gap-2 rounded-lg border bg-background/80 px-3 py-2.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
            <span>{hint}</span>
          </div>
        )}

        {isThisSyncActive && active ? (
          <div
            aria-live="polite"
            className="flex flex-col gap-3 rounded-lg border bg-background p-4"
          >
            <div className="flex items-center gap-2.5">
              <Spinner className="size-4 text-primary" aria-hidden />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">
                  מסנכרן את {displayName}…
                </span>
                <span className="text-xs text-muted-foreground">
                  {active.stage
                    ? getStageLabel(active.stage)
                    : 'מתחיל סנכרון…'}
                  {active.stage && getStageHint(active.stage)
                    ? ` · ${getStageHint(active.stage)}`
                    : ''}
                </span>
              </div>
            </div>
            <Progress
              value={getStageProgress(active.stage)}
              aria-label="התקדמות הסנכרון"
            />
          </div>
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
            <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            שמור ב־macOS Keychain בלבד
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

  const { providers, connections, isLoading: providersLoading } =
    useConnectionStates()
  const { data: accounts } = useAccounts()
  const { data: discrepancies, isLoading: discrepanciesLoading } =
    useCardDiscrepancies()
  const { data: cashflow } = useMonthlyCashFlow()
  const { data: recurring } = useRecurringCharges()
  const { data: portfolio } = usePortfolioOverview()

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
    }, 1400)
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

  const hasSyncedBank = Boolean(
    syncedBankProvider ||
      (accounts && accounts.some((a) => !isCardAccount(a))),
  )
  const hasAnyConnectedCard = connectedCardProviders.size > 0

  // Step 3 live summary figures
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

    const activeRecurring = (recurring?.items ?? [])
      .filter((item) => item.status === 'active')
      .sort((a, b) => b.monthlyEquivalentIls - a.monthlyEquivalentIls)

    return {
      accountCount: accList.length,
      totalBalanceIls: hasKnownBalance ? totalBalanceIls : undefined,
      topRecurring: activeRecurring.slice(0, 3),
    }
  }, [accounts, portfolio?.fxRates, recurring?.items])

  return (
    <section
      dir="rtl"
      aria-label="אשף התחלה מהירה"
      className="flex flex-col gap-6 rounded-xl border bg-card p-5 @lg/page:p-7"
    >
      <StepperHeader currentStep={step} />

      <Separator />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight @lg/page:text-2xl">
              חבר את הבנק הראשון שלך
            </h2>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck
                className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden
              />
              <span>
                הסיסמאות נשמרות רק בכספת של המחשב (macOS Keychain) והסנכרון רץ
                מקומית.
              </span>
            </p>
          </div>

          {selectedBank ? (
            <InlineProviderConnect
              key={selectedBank.id}
              provider={selectedBank}
              existingConnectionId={findReusableConnectionId(selectedBank.id)}
              backLabel="בחירת בנק אחר"
              onBack={() => setSelectedBank(null)}
              onSyncStarted={handleBankSyncStarted}
              onSyncSuccess={(providerId) => handleBankSyncSuccess(providerId)}
            />
          ) : providersLoading ? (
            <div className="grid gap-2.5 sm:grid-cols-2 @3xl/page:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-16 rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 @3xl/page:grid-cols-3">
              {primaryBanks.map((bank) => {
                const displayName = getProviderDisplayName(bank.id, bank.name)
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
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium group-hover:text-foreground">
                          {displayName}
                        </span>
                        {bank.id === 'hapoalim' && !isAlreadySynced && (
                          <span className="truncate text-[11px] text-muted-foreground">
                            שמירת סשן מקומי
                          </span>
                        )}
                      </div>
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

          {hasSyncedBank && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2
                  className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
                <span>הבנק סונכרן בהצלחה! מוכנים לזהות את כרטיסי האשראי שלך.</span>
              </div>
              <Button type="button" size="sm" onClick={() => goToStep(2)}>
                המשך לשלב הבא
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
            <Link
              to="/sources"
              onClick={onSkip}
              className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
            >
              <FileSpreadsheet className="size-3.5" aria-hidden />
              <span>כבר יש לך קבצי CSV / Excel / מסלקה? עבור לייבוא קובץ</span>
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onSkip}
            >
              דלג לסקירה
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl font-semibold tracking-tight @lg/page:text-2xl">
              כרטיסי אשראי שזיהינו אוטומטית
            </h2>
            <p className="text-sm text-muted-foreground">
              {cardSuggestions.detected.length > 0
                ? 'זיהינו חיובי אשראי בחשבון הבנק שלך — חבר אותם כדי לראות את פירוט ההוצאות בלי כפילויות:'
                : 'חבר את כרטיסי האשראי שלך כדי לקבל פירוט הוצאות מלא לפי קטגוריות בלי כפילויות.'}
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
                <div className="grid gap-3 sm:grid-cols-2">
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
                              זוהו חיובים בסך{' '}
                              <bdi
                                dir="ltr"
                                className="font-semibold text-foreground tabular-nums"
                              >
                                {formatWholeCurrency(item.detectedAmountIls)}
                              </bdi>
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
                    <span className="text-xs font-medium text-muted-foreground">
                      כרטיסי אשראי נוספים (אופציונלי)
                    </span>
                  )}
                  <div className="grid gap-2.5 sm:grid-cols-2 @3xl/page:grid-cols-4">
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
                            'group flex items-center justify-between gap-2.5 rounded-xl border bg-background/60 p-3 text-start transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-ring',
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
                            <CreditCard
                              className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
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
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" aria-hidden />
              <h2 className="text-xl font-semibold tracking-tight @lg/page:text-2xl">
                התמונה הראשונה שלך מוכנה!
              </h2>
            </div>
            <p className="text-sm text-muted-foreground">
              הנתונים סונכרנו מקומית ומנותחים על המחשב שלך. הנה מה ש־Tuck כבר
              מצא עבורך:
            </p>
          </div>

          <div className="grid gap-3.5 @3xl/page:grid-cols-3">
            {/* Card 1: Liquid / Account Balance */}
            <Card className="bg-muted/20">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs font-medium">
                  <Landmark className="size-3.5 text-primary" aria-hidden />
                  יתרה בחשבונות
                </CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">
                  <bdi dir="ltr">
                    {formatWholeCurrency(step3Summary.totalBalanceIls)}
                  </bdi>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {step3Summary.accountCount === 1
                  ? 'חשבון אחד מסונכרן'
                  : `${step3Summary.accountCount} חשבונות מסונכרנים`}
              </CardContent>
            </Card>

            {/* Card 2: Current Month Cash Flow */}
            <Card className="bg-muted/20">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs font-medium">
                  <TrendingUp className="size-3.5 text-primary" aria-hidden />
                  תזרים החודש{cashflow?.monthLabel ? ` · ${cashflow.monthLabel}` : ''}
                </CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">
                  <bdi
                    dir="ltr"
                    className={cn(
                      cashflow &&
                        cashflow.net.actualRemaining < 0 &&
                        'text-destructive',
                    )}
                  >
                    {formatWholeCurrency(cashflow?.net.actualRemaining)}
                  </bdi>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>
                  הכנסות{' '}
                  <bdi
                    dir="ltr"
                    className="font-medium text-foreground tabular-nums"
                  >
                    {formatWholeCurrency(cashflow?.income.actual)}
                  </bdi>
                </span>
                <span>·</span>
                <span>
                  הוצאות{' '}
                  <bdi
                    dir="ltr"
                    className="font-medium text-foreground tabular-nums"
                  >
                    {formatWholeCurrency(cashflow?.spending.total)}
                  </bdi>
                </span>
              </CardContent>
            </Card>

            {/* Card 3: Detected Recurring Charges */}
            <Card className="bg-muted/20">
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs font-medium">
                  <Repeat className="size-3.5 text-primary" aria-hidden />
                  מנויים וקבועים שזיהינו
                </CardDescription>
                <CardTitle className="flex items-baseline gap-2 text-2xl font-semibold tabular-nums">
                  <bdi dir="ltr">
                    {formatWholeCurrency(recurring?.summary.monthlyTotalIls ?? 0)}
                  </bdi>
                  <span className="text-xs font-normal text-muted-foreground">
                    / חודש
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1.5 text-xs">
                {step3Summary.topRecurring.length > 0 ? (
                  <>
                    <span className="text-muted-foreground">
                      {recurring?.summary.activeCount === 1
                        ? 'חיוב קבוע אחד זוהה:'
                        : `${recurring?.summary.activeCount ?? 0} חיובים קבועים זוהו:`}
                    </span>
                    <ul className="flex flex-col gap-1 pt-0.5">
                      {step3Summary.topRecurring.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2"
                        >
                          <span className="truncate font-medium">
                            {item.displayName}
                          </span>
                          <bdi
                            dir="ltr"
                            className="shrink-0 text-muted-foreground tabular-nums"
                          >
                            {formatWholeCurrency(item.monthlyEquivalentIls)}
                          </bdi>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    נזהה מנויים וחיובים קבועים אוטומטית ברגע שיצטברו חודשי
                    היסטוריה.
                  </span>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              אפשר להמשיך להשלים אחר כך:
            </span>
            <Button
              variant="outline"
              size="xs"
              nativeButton={false}
              render={<Link to="/sources" onClick={onComplete} />}
            >
              <Building2 data-icon="inline-start" />
              ייבוא מסלקה פנסיונית
            </Button>
            <Button
              variant="outline"
              size="xs"
              nativeButton={false}
              render={<Link to="/accounts" onClick={onComplete} />}
            >
              <Home data-icon="inline-start" />
              הוספת דירה / משכנתא
            </Button>
          </div>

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
            <Button type="button" size="lg" onClick={onComplete}>
              לסקירה המלאה
              <ArrowLeft data-icon="inline-end" />
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
