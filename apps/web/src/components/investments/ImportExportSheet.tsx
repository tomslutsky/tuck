import { useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useAction } from 'convex/react'
import { AlertCircle, CheckCircle2, FileUp } from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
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
import { Textarea } from '~/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { api } from '../../../../../convex/_generated/api'
import { Num } from './shared'

export type ImportProvider = 'ibkr' | 'schwab'
type ImportFormat = 'auto' | 'xml' | 'json' | 'csv'

const importSchema = z.object({
  provider: z.enum(['ibkr', 'schwab']),
  format: z.enum(['auto', 'xml', 'json', 'csv']),
  content: z.string().trim().min(1, 'בחרו קובץ או הדביקו את תוכנו'),
})

type Receipt = {
  status: 'ingested' | 'duplicate' | 'conflict'
  inserted: number
  updated: number
  unchanged: number
  accountsUpdated: number
  provider: ImportProvider
}

interface ImportExportSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultProvider?: ImportProvider
}

export function ImportExportSheet({
  open,
  onOpenChange,
  defaultProvider = 'ibkr',
}: ImportExportSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>ייבוא קובץ השקעות</SheetTitle>
          <SheetDescription>
            דוח Flex מ־IBKR או יצוא מ־Schwab Equity Award Center. קובץ שכבר
            נקלט מזוהה ולא נספר פעמיים.
          </SheetDescription>
        </SheetHeader>
        {open && (
          <ImportForm
            key={defaultProvider}
            defaultProvider={defaultProvider}
            onDone={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ImportForm({
  defaultProvider,
  onDone,
}: {
  defaultProvider: ImportProvider
  onDone: () => void
}) {
  const uploadInvestmentExport = useAction(
    api.investments.uploadInvestmentExport,
  )
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file')
  const [fileLabel, setFileLabel] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: {
      provider: defaultProvider as ImportProvider,
      format: (defaultProvider === 'ibkr' ? 'xml' : 'auto') as ImportFormat,
      content: '',
    },
    validators: { onSubmit: importSchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      setReceipt(null)
      try {
        const format =
          value.provider === 'ibkr'
            ? 'xml'
            : value.format === 'auto'
              ? undefined
              : value.format
        const result = await uploadInvestmentExport({
          provider: value.provider,
          format,
          content: value.content,
        })
        setReceipt({
          status: result.status,
          inserted: result.inserted,
          updated: result.updated,
          unchanged: result.unchanged,
          accountsUpdated: result.accountsUpdated,
          provider: value.provider,
        })
        form.setFieldValue('content', '')
        setFileLabel(null)
        if (fileInputRef.current) fileInputRef.current.value = ''
      } catch {
        setSubmitError(
          value.provider === 'ibkr'
            ? 'לא הצלחנו לקרוא את הקובץ. ודאו שזה דוח Flex בפורמט XML.'
            : 'לא הצלחנו לקרוא את הקובץ. ודאו שזה יצוא JSON או CSV מ־Schwab.',
        )
      }
    },
  })

  async function handleFile(file: File | undefined) {
    if (!file) return
    setSubmitError(null)
    setReceipt(null)
    try {
      const text = await file.text()
      form.setFieldValue('content', text)
      const kb = Math.max(1, Math.round(file.size / 1024))
      setFileLabel(`${file.name} · ${kb.toLocaleString('he-IL')} KB`)
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.xml')) {
        form.setFieldValue('provider', 'ibkr')
        form.setFieldValue('format', 'xml')
      } else if (lower.endsWith('.json')) {
        form.setFieldValue('provider', 'schwab')
        form.setFieldValue('format', 'json')
      } else if (lower.endsWith('.csv')) {
        form.setFieldValue('provider', 'schwab')
        form.setFieldValue('format', 'csv')
      }
    } catch {
      setSubmitError('הדפדפן לא הצליח לקרוא את הקובץ.')
    }
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
        {submitError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>הייבוא לא הושלם</AlertTitle>
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        )}

        {receipt && (
          <Alert>
            <CheckCircle2 />
            <AlertTitle>
              {receipt.status === 'ingested'
                ? 'הקובץ נקלט'
                : receipt.status === 'duplicate'
                  ? 'הקובץ הזה כבר נקלט בעבר'
                  : 'קובץ אחר כבר נקלט עם אותו מזהה'}
            </AlertTitle>
            <AlertDescription>
              {receipt.status === 'ingested' ? (
                <span>
                  {receipt.provider === 'ibkr' ? 'חשבונות' : 'מענקים'}:{' '}
                  <Num>{receipt.accountsUpdated.toLocaleString('he-IL')}</Num> ·
                  רשומות חדשות:{' '}
                  <Num>{receipt.inserted.toLocaleString('he-IL')}</Num> ·
                  עודכנו: <Num>{receipt.updated.toLocaleString('he-IL')}</Num>{' '}
                  · ללא שינוי:{' '}
                  <Num>{receipt.unchanged.toLocaleString('he-IL')}</Num>
                </span>
              ) : (
                'לא בוצעו שינויים בנתונים.'
              )}
            </AlertDescription>
          </Alert>
        )}

        <form
          id="investment-import-form"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field
              name="provider"
              children={(field) => (
                <FieldSet>
                  <FieldLegend variant="label">מקור הקובץ</FieldLegend>
                  <ToggleGroup
                    variant="outline"
                    className="w-full"
                    value={[field.state.value]}
                    onValueChange={(vals) => {
                      const next = vals[0]
                      if (next === 'ibkr' || next === 'schwab') {
                        field.handleChange(next)
                        form.setFieldValue(
                          'format',
                          next === 'ibkr' ? 'xml' : 'auto',
                        )
                      }
                    }}
                  >
                    <ToggleGroupItem value="ibkr" className="flex-1">
                      IBKR · Flex XML
                    </ToggleGroupItem>
                    <ToggleGroupItem value="schwab" className="flex-1">
                      Schwab · JSON / CSV
                    </ToggleGroupItem>
                  </ToggleGroup>
                </FieldSet>
              )}
            />

            <form.Subscribe
              selector={(state) => state.values.provider}
              children={(provider) =>
                provider === 'schwab' ? (
                  <form.Field
                    name="format"
                    children={(field) => (
                      <FieldSet>
                        <FieldLegend variant="label">פורמט</FieldLegend>
                        <ToggleGroup
                          variant="outline"
                          size="sm"
                          value={[field.state.value]}
                          onValueChange={(vals) => {
                            const next = vals[0]
                            if (
                              next === 'auto' ||
                              next === 'json' ||
                              next === 'csv'
                            ) {
                              field.handleChange(next)
                            }
                          }}
                        >
                          <ToggleGroupItem value="auto">זיהוי אוטומטי</ToggleGroupItem>
                          <ToggleGroupItem value="json">JSON</ToggleGroupItem>
                          <ToggleGroupItem value="csv">CSV</ToggleGroupItem>
                        </ToggleGroup>
                      </FieldSet>
                    )}
                  />
                ) : null
              }
            />

            <form.Field
              name="content"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return inputMode === 'file' ? (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor="investment-import-file">קובץ</FieldLabel>
                    <Input
                      ref={fileInputRef}
                      id="investment-import-file"
                      type="file"
                      accept=".xml,.json,.csv"
                      aria-invalid={isInvalid || undefined}
                      onChange={(e) => void handleFile(e.target.files?.[0])}
                    />
                    <FieldDescription>
                      {fileLabel ? (
                        <span dir="ltr" className="inline-block">
                          {fileLabel}
                        </span>
                      ) : (
                        'הקובץ נקרא בדפדפן, נשמר כמקור ומעובד בשרת.'
                      )}
                    </FieldDescription>
                    {isInvalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                ) : (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>תוכן הקובץ</FieldLabel>
                    <Textarea
                      id={field.name}
                      dir="ltr"
                      rows={8}
                      className="font-mono text-xs"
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

            <Button
              type="button"
              variant="link"
              size="sm"
              className="self-start px-0"
              onClick={() => {
                setInputMode((m) => (m === 'file' ? 'paste' : 'file'))
                setFileLabel(null)
                form.setFieldValue('content', '')
              }}
            >
              {inputMode === 'file'
                ? 'אין קובץ? הדביקו את התוכן ידנית'
                : 'חזרה לבחירת קובץ'}
            </Button>
          </FieldGroup>
        </form>
      </div>

      <SheetFooter className="flex-row justify-start border-t">
        <form.Subscribe
          selector={(state) => state.isSubmitting}
          children={(isSubmitting) => (
            <Button
              type="submit"
              form="investment-import-form"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <FileUp data-icon="inline-start" />
              )}
              ייבוא
            </Button>
          )}
        />
        {receipt ? (
          <Button variant="ghost" onClick={onDone}>
            סיום
          </Button>
        ) : (
          <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
        )}
      </SheetFooter>
    </>
  )
}
