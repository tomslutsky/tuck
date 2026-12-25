import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useMutation } from 'convex/react'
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
import { api } from '../../../../../convex/_generated/api'
import { Num } from './shared'
import type { IbkrConnection } from './shared'

const ibkrConnectionSchema = z.object({
  label: z.string().trim().min(1, 'יש לתת לחיבור שם').max(80, 'עד 80 תווים'),
  flexQueryId: z
    .string()
    .trim()
    .min(1, 'יש להזין את מזהה השאילתה (Query ID)')
    .max(64, 'עד 64 תווים'),
  flexToken: z
    .string()
    .trim()
    .min(1, 'יש להדביק את טוקן ה־Flex')
    .max(256, 'עד 256 תווים'),
  enabled: z.boolean(),
})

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
            key={connection?._id ?? 'new'}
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
  const saveIbkrConnection = useMutation(api.investments.saveIbkrConnection)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const hasToken = Boolean(connection?.hasToken)

  const form = useForm({
    defaultValues: {
      label: connection?.label ?? 'IBKR',
      flexQueryId: connection?.flexQueryId ?? '',
      flexToken: '',
      enabled: connection?.enabled ?? true,
    },
    validators: { onSubmit: ibkrConnectionSchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      try {
        await saveIbkrConnection({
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
                    {isInvalid && <FieldError errors={field.state.meta.errors} />}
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
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={isInvalid || undefined}
                    />
                    {isInvalid && <FieldError errors={field.state.meta.errors} />}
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
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={isInvalid || undefined}
                    />
                    <FieldDescription>
                      {hasToken
                        ? 'הטוקן השמור לא מוצג. כדי לשמור שינויים, הדביקו אותו שוב.'
                        : 'נשמר בשרת בלבד ולא מוצג שוב בדפדפן.'}
                    </FieldDescription>
                    {isInvalid && <FieldError errors={field.state.meta.errors} />}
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
                    <FieldLabel htmlFor={field.name}>סנכרון יומי אוטומטי</FieldLabel>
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

      <SheetFooter className="flex-row justify-start border-t">
        <form.Subscribe
          selector={(state) => state.isSubmitting}
          children={(isSubmitting) => (
            <Button
              type="submit"
              form="ibkr-connection-form"
              disabled={isSubmitting}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              {hasToken ? 'שמירת שינויים' : 'חיבור'}
            </Button>
          )}
        />
        <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
      </SheetFooter>
    </>
  )
}
