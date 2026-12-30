import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  CircleAlert,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { z } from 'zod'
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
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Separator } from '~/components/ui/separator'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  browserSessionQueryOptions,
  companionKeys,
  getBridge,
} from '~/lib/collectorClient'
import {
  formatFriendlyError,
  getLoginFieldMeta,
  getProviderDisplayName,
} from '~/lib/format'
import { backendKeys } from '~/lib/trpc'
import type { ProviderDescriptor } from '@famfin/collector'

interface CredentialsFormProps {
  provider: ProviderDescriptor
  hasCredentials: boolean
  connectionId?: string
  displayNameOverride?: string
  manualLoginOverride?: boolean
  onManualLoginChange?: (enabled: boolean) => void
}

export function CredentialsForm({
  provider,
  hasCredentials,
  connectionId,
  displayNameOverride,
  manualLoginOverride,
  onManualLoginChange,
}: CredentialsFormProps) {
  const queryClient = useQueryClient()
  const { getManualLogin, setManualLogin, isRunning, triggerSync } =
    useSyncActivity()
  const manualLogin =
    manualLoginOverride !== undefined
      ? manualLoginOverride
      : getManualLogin(provider.id)

  const handleManualLoginChange = (checked: boolean) => {
    if (onManualLoginChange) {
      onManualLoginChange(checked)
    } else {
      setManualLogin(provider.id, checked)
    }
  }

  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [submitPhase, setSubmitPhase] = useState<'verifying' | 'saving' | null>(
    null,
  )

  const sessionQuery = useQuery(
    browserSessionQueryOptions(
      provider.id,
      provider.supportsPersistentSession,
      connectionId,
    ),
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

  const verifyAndSaveMutation = useMutation({
    mutationFn: async (credentials: Record<string, string>) => {
      const trimmed: Record<string, string> = {}
      for (const [k, v] of Object.entries(credentials)) {
        trimmed[k] = v.trim()
      }
      setSubmitPhase('verifying')
      const verified = await getBridge().testProviderCredentials(
        provider.id,
        trimmed,
      )
      setSubmitPhase('saving')
      await getBridge().saveProviderCredentials(
        provider.id,
        trimmed,
        connectionId,
      )
      return verified
    },
    onSuccess: (res) => {
      setErrorMessage(null)
      const willAutoSync = !isRunning
      setFeedback(
        res.accountCount > 0
          ? willAutoSync
            ? `ההתחברות אומתה (זוהו ${res.accountCount} חשבונות) והפרטים נשמרו — מתחיל סנכרון ראשוני…`
            : `ההתחברות אומתה (זוהו ${res.accountCount} חשבונות) והפרטים נשמרו במחשב.`
          : willAutoSync
            ? 'ההתחברות אומתה והפרטים נשמרו — מתחיל סנכרון ראשוני…'
            : 'ההתחברות אומתה והפרטים נשמרו במחשב.',
      )
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connections,
      })
      if (connectionId) {
        void queryClient.invalidateQueries({
          queryKey: backendKeys.connection(connectionId),
        })
      }
      if (willAutoSync) {
        triggerSync({
          provider: provider.id,
          connectionId,
          mode: 'auto',
        })
      }
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        formatFriendlyError(
          err,
          'ההתחברות לבנק לא הצליחה. בדקו את הפרטים ונסו שוב.',
        ),
      )
    },
    onSettled: () => {
      setSubmitPhase(null)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await getBridge().deleteProviderCredentials(provider.id, connectionId)
    },
    onSuccess: () => {
      setErrorMessage(null)
      setFeedback('פרטי ההתחברות הוסרו מהמחשב.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connections,
      })
      if (connectionId) {
        void queryClient.invalidateQueries({
          queryKey: backendKeys.connection(connectionId),
        })
      }
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        formatFriendlyError(err, 'הסרת פרטי ההתחברות נכשלה. נסו שוב.'),
      )
    },
  })

  const resetSessionMutation = useMutation({
    mutationFn: async () => {
      await getBridge().resetBrowserSession(provider.id, connectionId)
    },
    onSuccess: () => {
      setErrorMessage(null)
      setFeedback('סשן הדפדפן אופס. בסנכרון הבא תידרש הזדהות מחדש.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.browserSession(provider.id, connectionId),
      })
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        formatFriendlyError(err, 'איפוס סשן הדפדפן נכשל. נסו שוב.'),
      )
    },
  })

  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: credentialsSchema,
    },
    onSubmit: async ({ value, formApi }) => {
      setFeedback(null)
      setErrorMessage(null)
      await verifyAndSaveMutation.mutateAsync(value)
      formApi.reset()
    },
  })

  const displayName =
    displayNameOverride || getProviderDisplayName(provider.id, provider.name)
  const isBusy = verifyAndSaveMutation.isPending

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden />
              פרטי התחברות
            </CardTitle>
            {hasCredentials ? (
              <Badge variant="teal">
                <CheckCircle2 aria-hidden />
                שמור במחשב
              </Badge>
            ) : (
              <Badge variant="outline">לא שמור</Badge>
            )}
          </div>
          <CardDescription>
            הפרטים נשמרים בצורה מוצפנת במחשב בלבד ולא יוצאים ממנו.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <form
            id="provider-credentials-form"
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void form.handleSubmit()
            }}
          >
            <FieldGroup>
              {provider.loginFields.map((fieldKey) => {
                const meta = getLoginFieldMeta(fieldKey)
                return (
                  <form.Field key={fieldKey} name={fieldKey}>
                    {(field) => {
                      const invalid =
                        field.state.meta.isTouched && !field.state.meta.isValid
                      const inputId = `cred-${provider.id}-${fieldKey}`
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
                            disabled={isBusy}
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

          {errorMessage && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertTitle>הפעולה לא הושלמה</AlertTitle>
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          {feedback && (
            <Alert>
              <ShieldCheck aria-hidden />
              <AlertDescription>{feedback}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-2">
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => {
              const busy = isSubmitting || verifyAndSaveMutation.isPending
              return (
                <Button
                  type="submit"
                  form="provider-credentials-form"
                  disabled={busy}
                >
                  {busy ? (
                    <Spinner data-icon="inline-start" aria-hidden />
                  ) : (
                    <ShieldCheck data-icon="inline-start" />
                  )}
                  {submitPhase === 'verifying'
                    ? 'מאמת התחברות…'
                    : submitPhase === 'saving'
                      ? 'שומר…'
                      : hasCredentials
                        ? 'אימות ועדכון פרטים'
                        : 'אימות ושמירה'}
                </Button>
              )
            }}
          </form.Subscribe>

          {hasCredentials && (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={deleteMutation.isPending || isBusy}
                  />
                }
              >
                <Trash2 data-icon="inline-start" />
                הסרת פרטים
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    להסיר את פרטי ההתחברות של {displayName}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    הפרטים יימחקו מהמחשב. נתונים שכבר סונכרנו ל־Tuck יישמרו.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ביטול</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => deleteMutation.mutate()}
                  >
                    הסרת פרטים
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </CardFooter>
      </Card>

      {(provider.supportsManualLogin || provider.supportsPersistentSession) && (
        <Card>
          <CardHeader>
            <CardTitle>דפדפן וסשן מקומי</CardTitle>
            <CardDescription>
              אפשרויות התחברות ואימות דו־שלבי עבור {displayName}.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {provider.supportsPersistentSession && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">סשן דפדפן שמור</span>
                    <Badge
                      variant={sessionQuery.data?.exists ? 'teal' : 'secondary'}
                    >
                      {sessionQuery.isLoading
                        ? 'בודק…'
                        : sessionQuery.data?.exists
                          ? 'פעיל'
                          : 'לא פעיל'}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    הדפדפן שומר חיבור מקומי כדי לצמצם בקשות SMS.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    !sessionQuery.data?.exists || resetSessionMutation.isPending
                  }
                  onClick={() => resetSessionMutation.mutate()}
                >
                  {resetSessionMutation.isPending ? (
                    <Spinner data-icon="inline-start" aria-hidden />
                  ) : (
                    <RotateCcw data-icon="inline-start" />
                  )}
                  איפוס סשן
                </Button>
              </div>
            )}

            {provider.supportsPersistentSession &&
              provider.supportsManualLogin && <Separator />}

            {provider.supportsManualLogin && (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>התחברות ידנית בדפדפן</FieldTitle>
                  <FieldDescription>
                    פתיחת חלון דפדפן גלוי להזנת פרטי ההתחברות או קוד SMS ידנית,
                    ללא שמירת סיסמה.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  aria-label="התחברות ידנית בדפדפן"
                  checked={manualLogin}
                  onCheckedChange={handleManualLoginChange}
                />
              </Field>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
