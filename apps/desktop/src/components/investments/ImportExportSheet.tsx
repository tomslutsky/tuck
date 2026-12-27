import { useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { cn } from 'cn'
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FileUp,
  X,
} from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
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
import { useUploadInvestmentExport } from '~/lib/trpc'
import { Num } from './shared'

export type ImportProvider = 'ibkr' | 'schwab'
type ImportFormat = 'auto' | 'xml' | 'json' | 'csv' | 'xlsx'

const importSchema = z.object({
  provider: z.enum(['ibkr', 'schwab']),
  format: z.enum(['auto', 'xml', 'json', 'csv', 'xlsx']),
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

type SelectedFileMeta = {
  name: string
  sizeLabel: string
}

interface ImportExportSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultProvider?: ImportProvider
}

const PROVIDER_COPY: Record<
  ImportProvider,
  {
    title: string
    description: string
    accept: string
    extensions: ReadonlyArray<string>
    dropTitle: string
    dropHint: string
    fileLabel: string
    invalidExtensionError: string
    submitError: string
  }
> = {
  schwab: {
    title: 'ייבוא מ־Schwab',
    description:
      'ייצאו את קובץ ה־Excel (.xlsx) מ־Schwab Equity Award Center (Equity Details) וגררו אותו לכאן — כולל מענקים ולוחות הבשלה עתידיים.',
    accept: '.xlsx,.json,.csv',
    extensions: ['.xlsx', '.json', '.csv'],
    dropTitle: 'גררו קובץ לכאן או לחצו לבחירה',
    dropHint: 'קובץ .xlsx מ־Schwab EAC (נתמכים גם .json ו־.csv)',
    fileLabel: 'קובץ יצוא מ־Schwab',
    invalidExtensionError:
      'סוג קובץ לא נתמך. בחרו קובץ .xlsx, .json או .csv מ־Schwab.',
    submitError:
      'לא הצלחנו לקרוא את הקובץ. ודאו שזה קובץ יצוא תקין מ־Schwab (.xlsx, .json או .csv).',
  },
  ibkr: {
    title: 'ייבוא מ־IBKR',
    description:
      'העלו דוח Flex בפורמט XML מ־Interactive Brokers. קובץ שכבר נקלט מזוהה ולא נספר פעמיים.',
    accept: '.xml',
    extensions: ['.xml'],
    dropTitle: 'גררו קובץ XML לכאן או לחצו לבחירה',
    dropHint: 'דוח Flex בפורמט .xml מ־Interactive Brokers',
    fileLabel: 'קובץ Flex XML',
    invalidExtensionError: 'סוג קובץ לא נתמך. בחרו קובץ .xml מ־IBKR.',
    submitError:
      'לא הצלחנו לקרוא את הקובץ. ודאו שזה דוח Flex תקין בפורמט XML.',
  },
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  const kb = Math.max(1, Math.round(bytes / 1024))
  return `${kb.toLocaleString('he-IL')} KB`
}

export function ImportExportSheet({
  open,
  onOpenChange,
  defaultProvider = 'ibkr',
}: ImportExportSheetProps) {
  const copy = PROVIDER_COPY[defaultProvider]

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>{copy.title}</SheetTitle>
          <SheetDescription>{copy.description}</SheetDescription>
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
  const copy = PROVIDER_COPY[defaultProvider]
  const uploadInvestmentExport = useUploadInvestmentExport()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file')
  const [selectedFile, setSelectedFile] = useState<SelectedFileMeta | null>(
    null,
  )
  const [isDragging, setIsDragging] = useState(false)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm({
    defaultValues: {
      provider: defaultProvider,
      format: (defaultProvider === 'ibkr' ? 'xml' : 'auto') as ImportFormat,
      content: '',
    },
    validators: { onSubmit: importSchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      setReceipt(null)
      try {
        const format =
          defaultProvider === 'ibkr'
            ? 'xml'
            : value.format === 'auto'
              ? undefined
              : value.format
        const result = await uploadInvestmentExport.mutateAsync({
          provider: defaultProvider,
          format,
          content: value.content,
        })
        setReceipt({
          status: result.status,
          inserted: result.inserted,
          updated: result.updated,
          unchanged: result.unchanged,
          accountsUpdated: result.accountsUpdated,
          provider: defaultProvider,
        })
        clearFileSelection()
      } catch {
        setSubmitError(copy.submitError)
      }
    },
  })

  function clearFileSelection() {
    form.setFieldValue('content', '')
    form.setFieldValue('format', defaultProvider === 'ibkr' ? 'xml' : 'auto')
    setSelectedFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function handleFile(file: File | undefined) {
    if (!file) return
    setSubmitError(null)
    setReceipt(null)

    const lower = file.name.toLowerCase()
    const isAllowed = copy.extensions.some((ext) => lower.endsWith(ext))
    if (!isAllowed) {
      clearFileSelection()
      setSubmitError(copy.invalidExtensionError)
      return
    }

    try {
      setSelectedFile({
        name: file.name,
        sizeLabel: formatFileSize(file.size),
      })

      if (defaultProvider === 'schwab' && lower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer()
        const bytes = new Uint8Array(buffer)
        let binary = ''
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i])
        }
        form.setFieldValue('format', 'xlsx')
        form.setFieldValue('content', btoa(binary))
        return
      }

      const text = await file.text()
      form.setFieldValue('content', text)
      if (defaultProvider === 'ibkr') {
        form.setFieldValue('format', 'xml')
      } else if (lower.endsWith('.json')) {
        form.setFieldValue('format', 'json')
      } else if (lower.endsWith('.csv')) {
        form.setFieldValue('format', 'csv')
      } else {
        form.setFieldValue('format', 'auto')
      }
    } catch {
      clearFileSelection()
      setSubmitError('לא הצלחנו לקרוא את הקובץ. נסו לבחור אותו שוב.')
    }
  }

  const FileIcon = defaultProvider === 'schwab' ? FileSpreadsheet : FileText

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
                ? 'הקובץ נקלט בהצלחה'
                : receipt.status === 'duplicate'
                  ? 'הקובץ הזה כבר נקלט בעבר'
                  : 'קובץ אחר כבר נקלט עם אותו מזהה'}
            </AlertTitle>
            <AlertDescription>
              {receipt.status === 'ingested' ? (
                <span>
                  {receipt.provider === 'ibkr' ? 'חשבונות' : 'מענקים'}:{' '}
                  <Num>{receipt.accountsUpdated.toLocaleString('he-IL')}</Num> ·
                  חדשים: <Num>{receipt.inserted.toLocaleString('he-IL')}</Num> ·
                  עודכנו: <Num>{receipt.updated.toLocaleString('he-IL')}</Num> ·
                  ללא שינוי:{' '}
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
              name="content"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return inputMode === 'file' ? (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor="investment-import-file">
                      {copy.fileLabel}
                    </FieldLabel>

                    <input
                      ref={fileInputRef}
                      id="investment-import-file"
                      type="file"
                      accept={copy.accept}
                      className="sr-only"
                      aria-invalid={isInvalid || undefined}
                      onChange={(e) => void handleFile(e.target.files?.[0])}
                    />

                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={copy.dropTitle}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          fileInputRef.current?.click()
                        }
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault()
                        setIsDragging(true)
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        if (!isDragging) setIsDragging(true)
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault()
                        if (
                          !e.currentTarget.contains(e.relatedTarget as Node)
                        ) {
                          setIsDragging(false)
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        setIsDragging(false)
                        void handleFile(e.dataTransfer.files?.[0])
                      }}
                      className={cn(
                        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isDragging
                          ? 'border-primary bg-primary/5'
                          : selectedFile
                            ? 'border-border bg-muted/40 hover:bg-muted/60'
                            : 'border-border/80 bg-muted/20 hover:border-muted-foreground/50 hover:bg-muted/40',
                        isInvalid && 'border-destructive',
                      )}
                    >
                      {selectedFile ? (
                        <>
                          <div className="flex size-10 items-center justify-center rounded-lg bg-background shadow-xs ring-1 ring-border">
                            <FileIcon className="size-5 text-foreground" />
                          </div>
                          <div className="flex max-w-full flex-col items-center gap-0.5">
                            <span
                              dir="ltr"
                              className="max-w-full truncate text-sm font-medium text-foreground"
                            >
                              {selectedFile.name}
                            </span>
                            <span
                              dir="ltr"
                              className="text-xs text-muted-foreground tabular-nums"
                            >
                              {selectedFile.sizeLabel}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="mt-1"
                            onClick={(e) => {
                              e.stopPropagation()
                              clearFileSelection()
                            }}
                          >
                            <X data-icon="inline-start" />
                            החלפת קובץ
                          </Button>
                        </>
                      ) : (
                        <>
                          <div className="flex size-10 items-center justify-center rounded-lg bg-background shadow-xs ring-1 ring-border">
                            <FileUp className="size-5 text-muted-foreground" />
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-sm font-medium text-foreground">
                              {copy.dropTitle}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {copy.dropHint}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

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
                clearFileSelection()
              }}
            >
              {inputMode === 'file'
                ? 'אין קובץ? הדביקו את התוכן ידנית'
                : 'חזרה להעלאת קובץ'}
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
