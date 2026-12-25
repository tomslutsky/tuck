import { useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  ChevronDown,
  CircleAlert,
  Globe,
  KeyRound,
  LogIn,
  UserRound,
} from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Spinner } from '~/components/ui/spinner'
import { companionKeys, getBridge } from '~/lib/collectorClient'
import { formatFriendlyError } from '~/lib/format'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function isAllowedUrl(raw: string) {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'https:') return true
    return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

const URL_RULE_MESSAGE =
  'יש להזין כתובת HTTPS, או כתובת מקומית לפיתוח כמו localhost'

const serverUrlSchema = z
  .string()
  .trim()
  .min(1, 'יש להזין כתובת שרת')
  .refine(isAllowedUrl, URL_RULE_MESSAGE)

const browserConnectSchema = z.object({
  appUrl: z
    .string()
    .trim()
    .refine((raw) => raw === '' || isAllowedUrl(raw), URL_RULE_MESSAGE),
  deviceLabel: z.string().trim().max(80, 'עד 80 תווים'),
})

const accountSignInSchema = z.object({
  url: serverUrlSchema,
  username: z.string().trim().min(1, 'יש להזין שם משתמש'),
  password: z.string().min(1, 'יש להזין סיסמה'),
})

const manualKeySchema = z.object({
  url: serverUrlSchema,
  token: z.string().trim().min(1, 'יש להזין מפתח'),
})

type AlternateMethod = 'account' | 'manual' | null

function useInvalidateConnection() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({
      queryKey: companionKeys.configStatus(),
    })
    void queryClient.invalidateQueries({ queryKey: companionKeys.syncPlan() })
  }
}

function errorText(err: unknown, fallback: string) {
  return formatFriendlyError(err, fallback)
}

interface ConnectFamFinProps {
  /** Server URL currently stored in the Keychain, if any. */
  currentUrl?: string | null
  onConnected?: () => void
}

/**
 * Connect this Mac to a FamFin household. The primary path is a one-click
 * approval in the user's regular browser; credentials and manual keys are
 * tucked behind an advanced disclosure for edge cases.
 */
export function ConnectFamFin({ currentUrl, onConnected }: ConnectFamFinProps) {
  const invalidate = useInvalidateConnection()
  const [alternate, setAlternate] = useState<AlternateMethod>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const attemptRef = useRef<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const browserMutation = useMutation({
    mutationFn: async (values: { appUrl: string; deviceLabel: string }) =>
      await getBridge().connectViaBrowser({
        appUrl: values.appUrl.trim() || undefined,
        deviceLabel: values.deviceLabel.trim() || undefined,
      }),
  })

  const form = useForm({
    defaultValues: { appUrl: '', deviceLabel: '' },
    validators: { onSubmit: browserConnectSchema },
    onSubmit: async ({ value }) => {
      const attempt = Date.now()
      attemptRef.current = attempt
      setError(null)
      setWaiting(true)
      try {
        await browserMutation.mutateAsync(value)
        // A key was saved even if the user stopped waiting, so refresh.
        invalidate()
        if (attemptRef.current === attempt) onConnected?.()
      } catch (err) {
        if (attemptRef.current === attempt) {
          setError(errorText(err, 'החיבור דרך הדפדפן לא הושלם.'))
        }
      } finally {
        if (attemptRef.current === attempt) {
          attemptRef.current = null
          setWaiting(false)
        }
      }
    },
  })

  if (alternate) {
    return (
      <div className="flex flex-col gap-5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setAlternate(null)}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה לחיבור דרך הדפדפן
        </Button>
        {alternate === 'account' ? (
          <AccountSignInForm currentUrl={currentUrl} onConnected={onConnected} />
        ) : (
          <ManualKeyForm currentUrl={currentUrl} onConnected={onConnected} />
        )}
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      {waiting ? (
        <div
          role="status"
          className="flex flex-col items-center gap-3 rounded-xl border bg-muted/40 px-4 py-6 text-center"
        >
          <Spinner className="size-5 text-primary" aria-hidden />
          <div className="flex flex-col gap-1">
            <p className="font-medium">ממתינים לאישור בדפדפן</p>
            <p className="text-sm text-muted-foreground">
              אשרו את החיבור בלשונית שנפתחה ואז חזרו לכאן. החלון יתעדכן
              מעצמו.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              attemptRef.current = null
              setWaiting(false)
            }}
          >
            ביטול
          </Button>
        </div>
      ) : (
        <Button type="submit" size="lg" className="w-full">
          <Globe data-icon="inline-start" />
          חיבור דרך הדפדפן
        </Button>
      )}

      {error && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>החיבור לא הושלם</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mx-auto text-muted-foreground"
            />
          }
        >
          הגדרות מתקדמות
          <ChevronDown
            data-icon="inline-end"
            className={advancedOpen ? 'rotate-180' : undefined}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <FieldGroup className="pt-4">
            <form.Field name="appUrl">
              {(field) => {
                const invalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={invalid || undefined}>
                    <FieldLabel htmlFor="connect-app-url">
                      כתובת אפליקציית FamFin
                    </FieldLabel>
                    <Input
                      id="connect-app-url"
                      name={field.name}
                      type="url"
                      dir="ltr"
                      placeholder="http://localhost:3000"
                      autoComplete="off"
                      disabled={waiting}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value)}
                      aria-invalid={invalid || undefined}
                    />
                    <FieldDescription>
                      רק אם FamFin שלכם פועל בכתובת אחרת.
                    </FieldDescription>
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                )
              }}
            </form.Field>

            <form.Field name="deviceLabel">
              {(field) => {
                const invalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={invalid || undefined}>
                    <FieldLabel htmlFor="connect-device-label">
                      שם המחשב ב־FamFin
                    </FieldLabel>
                    <Input
                      id="connect-device-label"
                      name={field.name}
                      placeholder="המק של משפחת לוי"
                      disabled={waiting}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => field.handleChange(event.target.value)}
                      aria-invalid={invalid || undefined}
                    />
                    <FieldDescription>
                      יעזור לזהות את המחשב ברשימת המכשירים המחוברים.
                    </FieldDescription>
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                )
              }}
            </form.Field>

            <FieldSeparator>דרכים נוספות להתחבר</FieldSeparator>

            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={waiting}
                onClick={() => setAlternate('account')}
              >
                <UserRound data-icon="inline-start" />
                שם משתמש וסיסמה
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={waiting}
                onClick={() => setAlternate('manual')}
              >
                <KeyRound data-icon="inline-start" />
                הזנת מפתח ידנית
              </Button>
            </div>
          </FieldGroup>
        </CollapsibleContent>
      </Collapsible>
    </form>
  )
}

function AccountSignInForm({ currentUrl, onConnected }: ConnectFamFinProps) {
  const invalidate = useInvalidateConnection()
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: async (values: z.infer<typeof accountSignInSchema>) =>
      await getBridge().signInAndProvisionKey({
        serverUrl: values.url.trim(),
        username: values.username.trim(),
        password: values.password,
      }),
  })

  const form = useForm({
    defaultValues: { url: currentUrl ?? '', username: '', password: '' },
    validators: { onSubmit: accountSignInSchema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      try {
        await mutation.mutateAsync(value)
        invalidate()
        onConnected?.()
      } catch (err) {
        setError(errorText(err, 'ההתחברות לשרת לא הצליחה.'))
      } finally {
        formApi.setFieldValue('password', '')
      }
    },
  })

  const busy = mutation.isPending

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <FieldGroup>
        <form.Field name="url">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="account-server-url">כתובת השרת</FieldLabel>
                <Input
                  id="account-server-url"
                  name={field.name}
                  type="url"
                  dir="ltr"
                  placeholder="https://example.convex.site"
                  autoComplete="off"
                  disabled={busy}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid || undefined}
                />
                {invalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
        <form.Field name="username">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="account-username">שם משתמש</FieldLabel>
                <Input
                  id="account-username"
                  name={field.name}
                  dir="ltr"
                  autoComplete="username"
                  disabled={busy}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid || undefined}
                />
                {invalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
        <form.Field name="password">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="account-password">סיסמה</FieldLabel>
                <Input
                  id="account-password"
                  name={field.name}
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  disabled={busy}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid || undefined}
                />
                <FieldDescription>
                  הסיסמה משמשת רק להנפקת מפתח למחשב הזה ואינה נשמרת.
                </FieldDescription>
                {invalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
      </FieldGroup>

      {error && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>ההתחברות לא הצליחה</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" disabled={busy} className="w-full">
        {busy ? (
          <Spinner data-icon="inline-start" aria-hidden />
        ) : (
          <LogIn data-icon="inline-start" />
        )}
        {busy ? 'מתחבר…' : 'התחברות'}
      </Button>
    </form>
  )
}

function ManualKeyForm({ currentUrl, onConnected }: ConnectFamFinProps) {
  const invalidate = useInvalidateConnection()
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: async (values: z.infer<typeof manualKeySchema>) => {
      await getBridge().saveIngestConfig({
        url: values.url.trim(),
        token: values.token.trim(),
      })
    },
  })

  const form = useForm({
    defaultValues: { url: currentUrl ?? '', token: '' },
    validators: { onSubmit: manualKeySchema },
    onSubmit: async ({ value, formApi }) => {
      setError(null)
      try {
        await mutation.mutateAsync(value)
        formApi.setFieldValue('token', '')
        invalidate()
        onConnected?.()
      } catch (err) {
        setError(errorText(err, 'שמירת המפתח לא הצליחה.'))
      }
    },
  })

  const busy = mutation.isPending

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <FieldGroup>
        <form.Field name="url">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="manual-ingest-url">כתובת הקליטה</FieldLabel>
                <Input
                  id="manual-ingest-url"
                  name={field.name}
                  type="url"
                  dir="ltr"
                  placeholder="https://example.convex.site/api/v1/raw-ingestions"
                  autoComplete="off"
                  disabled={busy}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid || undefined}
                />
                {invalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
        <form.Field name="token">
          {(field) => {
            const invalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="manual-ingest-token">מפתח API</FieldLabel>
                <Input
                  id="manual-ingest-token"
                  name={field.name}
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  disabled={busy}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  aria-invalid={invalid || undefined}
                />
                <FieldDescription>
                  המפתח יישמר בצורה מאובטחת במחשב בלבד.
                </FieldDescription>
                {invalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
      </FieldGroup>

      {error && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>המפתח לא נשמר</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Button type="submit" disabled={busy} className="w-full">
        {busy ? (
          <Spinner data-icon="inline-start" aria-hidden />
        ) : (
          <KeyRound data-icon="inline-start" />
        )}
        {busy ? 'שומר…' : 'שמירת המפתח'}
      </Button>
    </form>
  )
}
