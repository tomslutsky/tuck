import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  FolderClock,
  KeyRound,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react'
import { z } from 'zod'
import type { ProviderDescriptor } from '@famfin/collector'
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
import { Switch } from '~/components/ui/switch'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  browserSessionQueryOptions,
  companionKeys,
  getBridge,
} from '~/lib/collectorClient'
import { getLoginFieldMeta, getProviderDisplayName } from '~/lib/format'

interface CredentialsFormProps {
  provider: ProviderDescriptor
  hasCredentials: boolean
}

export function CredentialsForm({
  provider,
  hasCredentials,
}: CredentialsFormProps) {
  const queryClient = useQueryClient()
  const { getManualLogin, setManualLogin } = useSyncActivity()
  const manualLogin = getManualLogin(provider.id)

  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const sessionQuery = useQuery(
    browserSessionQueryOptions(provider.id, provider.supportsPersistentSession),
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

  const saveMutation = useMutation({
    mutationFn: async (credentials: Record<string, string>) => {
      const trimmed: Record<string, string> = {}
      for (const [k, v] of Object.entries(credentials)) {
        trimmed[k] = v.trim()
      }
      await getBridge().saveProviderCredentials(provider.id, trimmed)
    },
    onSuccess: () => {
      setErrorMessage(null)
      setFeedback('פרטי ההתחברות נשמרו ב־macOS Keychain.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        err instanceof Error ? err.message : 'שמירת פרטי ההתחברות נכשלה.',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await getBridge().deleteProviderCredentials(provider.id)
    },
    onSuccess: () => {
      setErrorMessage(null)
      setFeedback('פרטי ההתחברות הוסרו מ־macOS Keychain.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        err instanceof Error ? err.message : 'הסרת פרטי ההתחברות נכשלה.',
      )
    },
  })

  const resetSessionMutation = useMutation({
    mutationFn: async () => {
      await getBridge().resetBrowserSession(provider.id)
    },
    onSuccess: () => {
      setErrorMessage(null)
      setFeedback('פרופיל הדפדפן המקומי אופס. בכניסה הבאה תידרש הזדהות מחדש.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.browserSession(provider.id),
      })
    },
    onError: (err) => {
      setFeedback(null)
      setErrorMessage(
        err instanceof Error ? err.message : 'איפוס פרופיל הדפדפן נכשל.',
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
      await saveMutation.mutateAsync(value)
      formApi.reset()
    },
  })

  const displayName = getProviderDisplayName(provider.id, provider.name)

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" aria-hidden />
              פרטי התחברות — {displayName}
            </CardTitle>
            {hasCredentials ? (
              <Badge variant="teal">
                <CheckCircle2 className="size-3.5" aria-hidden />
                שמור ב־Keychain
              </Badge>
            ) : (
              <Badge variant="outline">לא שמור</Badge>
            )}
          </div>
          <CardDescription>
            הסיסמה ופרטי ההתחברות נשמרים אך ורק ב־macOS Keychain במחשב זה ולא
            נשלחים לשום שרת חיצוני.
          </CardDescription>
        </CardHeader>

        <CardContent>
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
                        <Field data-invalid={invalid}>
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
                            disabled={saveMutation.isPending}
                            value={field.state.value ?? ''}
                            onBlur={field.handleBlur}
                            onChange={(event) =>
                              field.handleChange(event.target.value)
                            }
                            aria-invalid={invalid}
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

            {errorMessage && <FieldError>{errorMessage}</FieldError>}
            {feedback && (
              <p
                role="status"
                className="rounded-lg border border-chart-3/30 bg-chart-1/15 px-3 py-2 text-sm text-chart-5"
              >
                {feedback}
              </p>
            )}
          </form>
        </CardContent>

        <CardFooter className="justify-between gap-2">
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <Button
                type="submit"
                form="provider-credentials-form"
                disabled={isSubmitting || saveMutation.isPending}
              >
                <Save data-icon="inline-start" />
                {isSubmitting || saveMutation.isPending
                  ? 'שומר…'
                  : 'שמירה ב־Keychain'}
              </Button>
            )}
          </form.Subscribe>

          {hasCredentials && (
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              <Trash2 data-icon="inline-start" />
              {deleteMutation.isPending ? 'מסיר…' : 'הסרת פרטים'}
            </Button>
          )}
        </CardFooter>
      </Card>

      {(provider.supportsManualLogin || provider.supportsPersistentSession) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderClock className="size-4 text-primary" aria-hidden />
              דפדפן וסשן מקומי
            </CardTitle>
            <CardDescription>
              אפשרויות התחברות אינטראקטיבית ושמירת פרופיל דפדפן עבור אימות
              דו־שלבי (SMS).
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {provider.supportsManualLogin && (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>התחברות ידנית בדפדפן</FieldTitle>
                  <FieldDescription>
                    פתיחת חלון דפדפן גלוי להזנת קוד SMS או התחברות ידנית ללא
                    שמירת סיסמה.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  aria-label="התחברות ידנית בדפדפן"
                  checked={manualLogin}
                  onCheckedChange={(checked) =>
                    setManualLogin(provider.id, checked)
                  }
                />
              </Field>
            )}

            {provider.supportsPersistentSession && (
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/35 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">
                      פרופיל דפדפן שמור (Persistent Session)
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {sessionQuery.isLoading
                        ? 'בודק סטטוס סשן…'
                        : sessionQuery.data?.exists
                          ? 'קיים פרופיל שמור לשימוש חוזר באימות SMS.'
                          : 'עדיין לא נוצר פרופיל דפדפן שמור.'}
                    </div>
                  </div>
                  <Badge
                    variant={sessionQuery.data?.exists ? 'teal' : 'secondary'}
                  >
                    {sessionQuery.data?.exists ? 'פעיל' : 'ריק'}
                  </Badge>
                </div>

                {sessionQuery.data?.profileDir && (
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    <bdi dir="ltr">{sessionQuery.data.profileDir}</bdi>
                  </p>
                )}

                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      !sessionQuery.data?.exists ||
                      resetSessionMutation.isPending
                    }
                    onClick={() => resetSessionMutation.mutate()}
                  >
                    <RotateCcw data-icon="inline-start" />
                    {resetSessionMutation.isPending
                      ? 'מאפס סשן…'
                      : 'איפוס סשן דפדפן'}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
