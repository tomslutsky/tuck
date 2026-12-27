import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { AlertCircle, ShieldCheck } from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { formatTimestamp } from '~/lib/format'
import { trpc, useSaveIbkrConnection } from '~/lib/trpc'
import { Num } from './shared'
import type { IbkrConnection } from './shared'

const ibkrConnectionSchema = z.object({
  label: z.string().trim().min(1, 'יש לתת לחיבור שם').max(80, 'עד 80 תווים'),
  flexQueryId: z
    .string()
    .trim()
    .min(1, 'יש להזין את מזהה השאילתה (Query ID)')
    .max(64, 'עד 64 תווים'),
  flexToken: z.string().trim().max(256, 'עד 256 תווים'),
  enabled: z.boolean(),
})

const feedback = {
  ok: 'החיבור תקין. דוח Flex התקבל ונקרא בהצלחה. הבדיקה לא שמרה נתונים.',
  missing: 'לא נמצא טוקן שמור. הדביקו טוקן Flex ונסו שוב.',
  request:
    'לא ניתן לבקש דוח מ־IBKR. בדקו את מזהה השאילתה, הטוקן והחיבור לאינטרנט.',
  report: 'לא ניתן לקרוא את הדוח. ודאו שהשאילתה מחזירה דוח פעילות בפורמט XML.',
  retry: 'הדוח לא התקבל בזמן. נסו שוב בעוד רגע.',
  error: 'בדיקת החיבור נכשלה. נסו שוב.',
}

interface IbkrConnectionSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  connection: IbkrConnection | null | undefined
}

export function IbkrConnectionSheet({
  open,
  onOpenChange,
  connection,
}: IbkrConnectionSheetProps) {
  const isConnected = Boolean(connection?.hasToken)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>
            {isConnected ? 'הגדרות חיבור IBKR' : 'חיבור Interactive Brokers'}
          </SheetTitle>
          <SheetDescription>
            קריאה בלבד דרך Flex Web Service. FamFin מושך פעם ביום דוח של שווי
            התיק, החזקות, מזומן ושערי המרה — ולא יכול לבצע פעולות בחשבון.
          </SheetDescription>
        </SheetHeader>
        {open && (
          <IbkrConnectionForm
            key={connection?.id ?? 'new'}
            connection={connection}
            onSaved={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function IbkrConnectionForm({
  connection,
  onSaved,
}: {
  connection: IbkrConnection | null | undefined
  onSaved: () => void
}) {
  const saveIbkrConnection = useSaveIbkrConnection()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const hasToken = Boolean(connection?.hasToken)

  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<keyof typeof feedback | null>(null)
  const schema = ibkrConnectionSchema.refine(
    (value) => hasToken || !!value.flexToken,
    {
      path: ['flexToken'],
      message: 'יש להדביק את טוקן ה־Flex',
    },
  )
  const form = useForm({
    defaultValues: {
      label: connection?.label ?? 'IBKR',
      flexQueryId: connection?.flexQueryId ?? '',
      flexToken: '',
      enabled: connection?.enabled ?? true,
    },
    validators: { onSubmit: schema },
    onSubmit: async ({ value }) => {
      if (checking) return
      setSubmitError(null)
      try {
        await saveIbkrConnection.mutateAsync({
          label: value.label.trim(),
          flexQueryId: value.flexQueryId.trim(),
          flexToken: value.flexToken.trim(),
          enabled: value.enabled,
        })
        onSaved()
      } catch {
        setSubmitError('השמירה לא הצליחה. נסו שוב בעוד רגע.')
      }
    },
  })

  async function testConnection() {
    const { flexToken, flexQueryId } = form.state.values
    setChecking(true)
    setResult(null)
    setSubmitError(null)
    try {
      const response = await trpc.investments.testIbkrConnection.mutate({
        flexToken: flexToken.trim(),
        flexQueryId: flexQueryId.trim(),
      })
      setResult(response.status)
    } catch {
      setResult('error')
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
        {connection?.lastSyncStatus === 'error' && connection.lastError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>הסנכרון האחרון נכשל</AlertTitle>
            <AlertDescription>
              <span dir="ltr" className="block text-start font-mono text-xs">
                {connection.lastError}
              </span>
            </AlertDescription>
          </Alert>
        )}

        {submitError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>לא נשמר</AlertTitle>
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        )}

        {!hasToken && (
          <ol className="flex list-decimal flex-col gap-1.5 ps-4 text-sm text-muted-foreground">
            <li>
              ב־IBKR Portal, תחת{' '}
              <span dir="ltr">Performance &amp; Reports › Flex Queries</span>,
              צרו Activity Flex Query שכוללת NAV, Open Positions, Cash Report
              ושערי המרה.
            </li>
            <li>
              הפעילו את <span dir="ltr">Flex Web Service</span> וצרו טוקן.
            </li>
            <li>הדביקו כאן את מזהה השאילתה ואת הטוקן.</li>
          </ol>
        )}

        <form
          id="ibkr-connection-form"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field
              name="label"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>שם החיבור</FieldLabel>
                    <Input
                      id={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={isInvalid || undefined}
                    />
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="flexQueryId"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      מזהה שאילתה (Query ID)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="numeric"
                      className="font-mono tabular-nums"
                      placeholder="123456"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      disabled={checking}
                      onChange={(e) => {
                        setResult(null)
                        field.handleChange(e.target.value)
                      }}
                      aria-invalid={isInvalid || undefined}
                    />
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="flexToken"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>טוקן Flex</FieldLabel>
                    <Input
                      id={field.name}
                      type="password"
                      dir="ltr"
                      autoComplete="off"
                      className="font-mono"
                      placeholder={hasToken ? '••••••••••••' : undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      disabled={checking}
                      onChange={(e) => {
                        setResult(null)
                        field.handleChange(e.target.value)
                      }}
                      aria-invalid={isInvalid || undefined}
                    />
                    <FieldDescription>
                      {hasToken
                        ? 'השאירו ריק כדי להשתמש בטוקן השמור, או הדביקו טוקן חדש.'
                        : 'הטוקן יישמר בצרור המפתחות של macOS רק לאחר השמירה.'}
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <FieldSeparator />

            <form.Field
              name="enabled"
              children={(field) => (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor={field.name}>
                      סנכרון יומי אוטומטי
                    </FieldLabel>
                    <FieldDescription>
                      אפשר תמיד לסנכרן ידנית מעמוד התיק.
                    </FieldDescription>
                  </FieldContent>
                  <Switch
                    id={field.name}
                    checked={field.state.value}
                    onCheckedChange={(checked) =>
                      field.handleChange(Boolean(checked))
                    }
                  />
                </Field>
              )}
            />
          </FieldGroup>
        </form>

        {connection && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" />
            <span>
              מחובר בשם “{connection.label}”
              {connection.lastSyncAt && (
                <>
                  {' '}
                  · סנכרון אחרון{' '}
                  <Num>{formatTimestamp(connection.lastSyncAt)}</Num>
                </>
              )}
            </span>
          </div>
        )}
      </div>

      <SheetFooter className="border-t">
        <div role="status" aria-live="polite">
          {result && (
            <Alert variant={result === 'ok' ? 'default' : 'destructive'}>
              {result === 'ok' ? <ShieldCheck /> : <AlertCircle />}
              <AlertDescription>{feedback[result]}</AlertDescription>
            </Alert>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form.Subscribe
            selector={(state) =>
              !state.isSubmitting &&
              !!state.values.flexQueryId.trim() &&
              (hasToken || !!state.values.flexToken.trim()) &&
              state.values.flexQueryId.trim().length <= 64 &&
              state.values.flexToken.trim().length <= 256
            }
            children={(ready) => (
              <Button
                type="button"
                variant="outline"
                disabled={!ready || checking}
                onClick={() => void testConnection()}
              >
                {checking && <Spinner data-icon="inline-start" />}
                {checking ? 'בודק חיבור…' : 'בדיקת חיבור'}
              </Button>
            )}
          />
          <form.Subscribe
            selector={(state) => state.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="ibkr-connection-form"
                disabled={isSubmitting || checking}
              >
                {isSubmitting && <Spinner data-icon="inline-start" />}
                {hasToken ? 'שמירת שינויים' : 'שמירת חיבור'}
              </Button>
            )}
          />
          <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
        </div>
      </SheetFooter>
    </>
  )
}
