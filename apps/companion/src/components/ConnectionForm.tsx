import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, KeyRound, Save, Trash2 } from 'lucide-react'
import { z } from 'zod'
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { companionKeys, getBridge } from '~/lib/collectorClient'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

const ingestConfigSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'יש להזין כתובת שרת FamFin')
    .refine((raw) => {
      try {
        const parsed = new URL(raw)
        if (parsed.protocol === 'https:') return true
        if (
          parsed.protocol === 'http:' &&
          LOOPBACK_HOSTS.has(parsed.hostname)
        ) {
          return true
        }
        return false
      } catch {
        return false
      }
    }, 'הכתובת חייבת להיות HTTPS או כתובת פיתוח מקומית (localhost / 127.0.0.1)'),
  token: z.string().trim().min(1, 'יש להזין אסימון הזנה (FAMFIN_INGEST_TOKEN)'),
})

interface ConnectionFormProps {
  currentUrl: string | null
  hasToken: boolean
  disabled?: boolean
}

export function ConnectionForm({
  currentUrl,
  hasToken,
  disabled = false,
}: ConnectionFormProps) {
  const queryClient = useQueryClient()
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: async (values: { url: string; token: string }) => {
      await getBridge().saveIngestConfig({
        url: values.url.trim(),
        token: values.token.trim(),
      })
    },
    onSuccess: () => {
      setErrorMessage(null)
      setStatusMessage('פרטי החיבור נשמרו בצורה מאובטחת ב־macOS Keychain.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
    },
    onError: (err) => {
      setStatusMessage(null)
      setErrorMessage(
        err instanceof Error ? err.message : 'שמירת פרטי החיבור נכשלה.',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await getBridge().deleteIngestConfig()
    },
    onSuccess: () => {
      setErrorMessage(null)
      setStatusMessage('פרטי החיבור הוסרו מ־macOS Keychain.')
      void queryClient.invalidateQueries({
        queryKey: companionKeys.configStatus(),
      })
      void queryClient.invalidateQueries({
        queryKey: companionKeys.syncPlan(),
      })
    },
    onError: (err) => {
      setStatusMessage(null)
      setErrorMessage(
        err instanceof Error ? err.message : 'הסרת פרטי החיבור נכשלה.',
      )
    },
  })

  const form = useForm({
    defaultValues: {
      url: currentUrl ?? '',
      token: '',
    },
    validators: {
      onSubmit: ingestConfigSchema,
    },
    onSubmit: async ({ value, formApi }) => {
      setStatusMessage(null)
      setErrorMessage(null)
      await saveMutation.mutateAsync(value)
      formApi.setFieldValue('token', '')
    },
  })

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden />
            חיבור ל־FamFin (macOS Keychain)
          </CardTitle>
          {hasToken && currentUrl ? (
            <Badge variant="teal">
              <CheckCircle2 className="size-3.5" aria-hidden />
              שמור ב־Keychain
            </Badge>
          ) : (
            <Badge variant="warning">לא מוגדר</Badge>
          )}
        </div>
        <CardDescription>
          כתובת ה־Ingest ואסימון{' '}
          <bdi dir="ltr" className="font-mono text-xs">
            FAMFIN_INGEST_TOKEN
          </bdi>{' '}
          נשמרים במפתח המקומי בלבד ואינם נחשפים לממשק.
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form
          id="connection-settings-form"
          className="flex flex-col gap-4"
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
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor="ingest-url">
                      כתובת שרת FamFin
                    </FieldLabel>
                    <Input
                      id="ingest-url"
                      name={field.name}
                      type="url"
                      dir="ltr"
                      placeholder="https://your-deployment.convex.site"
                      autoComplete="off"
                      disabled={disabled || saveMutation.isPending}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      aria-invalid={invalid}
                      aria-describedby={
                        invalid ? 'ingest-url-error' : 'ingest-url-desc'
                      }
                    />
                    <FieldDescription id="ingest-url-desc">
                      נדרשת כתובת HTTPS מאובטחת או כתובת פיתוח מקומית (
                      <bdi dir="ltr">http://127.0.0.1</bdi>).
                    </FieldDescription>
                    {invalid && (
                      <FieldError
                        id="ingest-url-error"
                        errors={field.state.meta.errors}
                      />
                    )}
                  </Field>
                )
              }}
            </form.Field>

            <form.Field name="token">
              {(field) => {
                const invalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor="ingest-token">
                      אסימון הזנה (FAMFIN_INGEST_TOKEN)
                    </FieldLabel>
                    <Input
                      id="ingest-token"
                      name={field.name}
                      type="password"
                      dir="ltr"
                      placeholder={
                        hasToken
                          ? 'הזינו אסימון חדש כדי להחליף את הקיים'
                          : 'הדביקו את האסימון מ־Convex'
                      }
                      autoComplete="off"
                      disabled={disabled || saveMutation.isPending}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) =>
                        field.handleChange(event.target.value)
                      }
                      aria-invalid={invalid}
                      aria-describedby={
                        invalid ? 'ingest-token-error' : undefined
                      }
                    />
                    {invalid && (
                      <FieldError
                        id="ingest-token-error"
                        errors={field.state.meta.errors}
                      />
                    )}
                  </Field>
                )
              }}
            </form.Field>
          </FieldGroup>

          {errorMessage && <FieldError>{errorMessage}</FieldError>}
          {statusMessage && (
            <p
              role="status"
              className="rounded-lg border border-chart-3/30 bg-chart-1/15 px-3 py-2 text-sm text-chart-5"
            >
              {statusMessage}
            </p>
          )}
        </form>
      </CardContent>

      <CardFooter className="justify-between gap-2">
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              type="submit"
              form="connection-settings-form"
              disabled={disabled || isSubmitting || saveMutation.isPending}
            >
              <Save data-icon="inline-start" />
              {isSubmitting || saveMutation.isPending
                ? 'שומר ב־Keychain…'
                : 'שמירה ב־Keychain'}
            </Button>
          )}
        </form.Subscribe>

        {(hasToken || currentUrl) && (
          <Button
            type="button"
            variant="destructive"
            disabled={disabled || deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
          >
            <Trash2 data-icon="inline-start" />
            {deleteMutation.isPending ? 'מוחק…' : 'הסרת פרטי חיבור'}
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}
