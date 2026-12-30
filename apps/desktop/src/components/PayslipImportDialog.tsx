import { useRef, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Lock,
  Upload,
} from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Spinner } from '~/components/ui/spinner'
import { formatFriendlyError, formatWholeCurrency } from '~/lib/format'
import { useParsePayslipPdf } from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type {
  ParsedPayslipResult,
  PayslipConfidence,
  PayslipVendor,
} from '@famfin/backend'

const VENDOR_LABELS: Record<PayslipVendor, string> = {
  hilan: 'חילן (Hilan)',
  malam: 'מלם (Malam)',
  synel: 'סינאל (Synel)',
  michpal: 'מיכפל (Michpal)',
  generic: 'תלוש כללי',
}

function ConfidenceBadge({ level }: { level: PayslipConfidence }) {
  if (level === 'high') {
    return <Badge variant="secondary">זיהוי גבוה</Badge>
  }
  if (level === 'medium') {
    return <Badge variant="outline">זיהוי חלקי</Badge>
  }
  return <Badge variant="outline">הזנה ידנית</Badge>
}

const optionalPositiveStr = z.string().refine((v) => {
  if (v.trim() === '') return true
  const n = Number(v)
  return Number.isFinite(n) && n >= 0
}, 'יש להזין מספר חיובי')

const reviewSchema = z.object({
  payMonth: z
    .string()
    .refine(
      (v) => v.trim() === '' || /^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim()),
      'פורמט YYYY-MM (למשל 2026-03)',
    ),
  monthlyGrossIls: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0
  }, 'יש להזין שכר ברוטו חודשי תקין'),
  ytdGrossIls: optionalPositiveStr,
  creditPoints: z.string().refine((v) => {
    if (v.trim() === '') return true
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 30
  }, 'ערך בין 0 ל-30'),
  pensionEmployeeIls: optionalPositiveStr,
  pensionEmployerIls: optionalPositiveStr,
  hishtalmutEmployeeIls: optionalPositiveStr,
  hishtalmutEmployerIls: optionalPositiveStr,
})

export interface PayslipImportApplyPayload {
  payMonth: string | null
  monthlyGrossIls: number
  annualGrossSalaryIls: number
  ytdGrossIls: number | null
  creditPoints: number | null
  pensionEmployeePct?: number
  pensionEmployerPct?: number
  hishtalmutEmployeePct?: number
  hishtalmutEmployerPct?: number
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : ''
      const idx = res.indexOf(',')
      resolve(idx >= 0 ? res.slice(idx + 1) : res)
    }
    reader.onerror = () => reject(new Error('לא ניתן לקרוא את הקובץ.'))
    reader.readAsDataURL(file)
  })
}

export function PayslipImportDialog({
  open,
  onOpenChange,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (payload: PayslipImportApplyPayload) => void
}) {
  const [parsed, setParsed] = useState<ParsedPayslipResult | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const parseMutation = useParsePayslipPdf()

  const resetState = () => {
    setParsed(null)
    setFileName(null)
    setErrorMsg(null)
    setIsDragging(false)
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) resetState()
    onOpenChange(next)
  }

  const handleFile = async (file: File) => {
    setErrorMsg(null)
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('נא לבחור קובץ PDF בלבד.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('גודל הקובץ חורג מ־10MB.')
      return
    }
    try {
      setFileName(file.name)
      const base64 = await readFileAsBase64(file)
      const res = await parseMutation.mutateAsync(base64)
      setParsed(res)
    } catch (err) {
      setErrorMsg(formatFriendlyError(err, 'שגיאה בפענוח קובץ התלוש.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 overflow-hidden sm:max-w-2xl">
        <DialogHeader className="pe-8">
          <DialogTitle className="flex items-center gap-2">
            <FileText />
            {parsed ? 'בדיקת נתוני תלוש' : 'ייבוא תלוש שכר (PDF)'}
          </DialogTitle>
          <DialogDescription>
            תומך בתלושי חילן, מלם, סינאל, מיכפל ותלושים כלליים — כולל פענוח
            עברית הפוכה (RTL).
          </DialogDescription>
        </DialogHeader>

        <Alert>
          <Lock />
          <AlertTitle>הקובץ מפוענח מקומית ואינו נשמר</AlertTitle>
          <AlertDescription>
            תלוש השכר נקרא בזיכרון המחשב בלבד לצורך חילוץ המספרים ואינו נשמר
            בדיסק או במסד הנתונים.
          </AlertDescription>
        </Alert>

        {!parsed ? (
          <div className="flex flex-col gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleFile(file)
                e.target.value = ''
              }}
            />

            <div
              role="button"
              tabIndex={0}
              className={cn(
                'flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors',
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:border-primary/50',
              )}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  fileInputRef.current?.click()
                }
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDragging(false)
                const file = e.dataTransfer.files?.[0]
                if (file) void handleFile(file)
              }}
            >
              {parseMutation.isPending ? (
                <>
                  <Spinner />
                  <p className="text-sm font-medium">
                    מפענח את {fileName ?? 'התלוש'} מקומית...
                  </p>
                </>
              ) : (
                <>
                  <Upload className="size-8 text-muted-foreground" />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium">
                      גררו לכאן קובץ תלוש PDF או לחצו לבחירה
                    </p>
                    <p className="text-xs text-muted-foreground">
                      עד 10MB · חילן, מלם, סינאל, מיכפל או כללי
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm">
                    בחירת קובץ PDF
                  </Button>
                </>
              )}
            </div>

            {errorMsg && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>לא ניתן לפענח את הקובץ</AlertTitle>
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <DialogClose render={<Button variant="outline">סגירה</Button>} />
            </DialogFooter>
          </div>
        ) : (
          <PayslipReviewForm
            parsed={parsed}
            fileName={fileName}
            onBack={() => resetState()}
            onApply={(payload) => {
              onApply(payload)
              handleOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function PayslipReviewForm({
  parsed,
  fileName,
  onBack,
  onApply,
}: {
  parsed: ParsedPayslipResult
  fileName: string | null
  onBack: () => void
  onApply: (payload: PayslipImportApplyPayload) => void
}) {
  const form = useForm({
    defaultValues: {
      payMonth: parsed.payMonth ?? '',
      monthlyGrossIls:
        parsed.monthlyGrossIls !== null ? String(parsed.monthlyGrossIls) : '',
      ytdGrossIls:
        parsed.ytdGrossIls !== null ? String(parsed.ytdGrossIls) : '',
      creditPoints:
        parsed.creditPoints !== null ? String(parsed.creditPoints) : '',
      pensionEmployeeIls:
        parsed.pensionEmployeeIls !== null
          ? String(parsed.pensionEmployeeIls)
          : '',
      pensionEmployerIls:
        parsed.pensionEmployerIls !== null
          ? String(parsed.pensionEmployerIls)
          : '',
      hishtalmutEmployeeIls:
        parsed.hishtalmutEmployeeIls !== null
          ? String(parsed.hishtalmutEmployeeIls)
          : '',
      hishtalmutEmployerIls:
        parsed.hishtalmutEmployerIls !== null
          ? String(parsed.hishtalmutEmployerIls)
          : '',
    },
    validators: { onChange: reviewSchema },
    onSubmit: ({ value }) => {
      const monthlyGross = Number(value.monthlyGrossIls)
      const ytdGross =
        value.ytdGrossIls.trim() !== '' ? Number(value.ytdGrossIls) : null
      const creditPoints =
        value.creditPoints.trim() !== '' ? Number(value.creditPoints) : null

      const penEmpIls =
        value.pensionEmployeeIls.trim() !== ''
          ? Number(value.pensionEmployeeIls)
          : null
      const penErIls =
        value.pensionEmployerIls.trim() !== ''
          ? Number(value.pensionEmployerIls)
          : null

      const pensionEmployeePct =
        penEmpIls !== null && monthlyGross > 0
          ? Math.round((penEmpIls / monthlyGross) * 1000) / 10
          : undefined
      const pensionEmployerPct =
        penErIls !== null && monthlyGross > 0
          ? Math.round((penErIls / monthlyGross) * 1000) / 10
          : undefined

      onApply({
        payMonth: value.payMonth.trim() || null,
        monthlyGrossIls: monthlyGross,
        annualGrossSalaryIls: Math.round(monthlyGross * 12),
        ytdGrossIls: ytdGross,
        creditPoints,
        ...(pensionEmployeePct !== undefined &&
        pensionEmployeePct >= 0 &&
        pensionEmployeePct <= 25
          ? { pensionEmployeePct }
          : {}),
        ...(pensionEmployerPct !== undefined &&
        pensionEmployerPct >= 0 &&
        pensionEmployerPct <= 25
          ? { pensionEmployerPct }
          : {}),
      })
    },
  })

  return (
    <form
      className="flex flex-1 flex-col gap-4 overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto pe-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-primary" />
            <span className="text-sm font-medium">
              {fileName ?? 'תלוש שכר'}
            </span>
          </div>
          <Badge variant="secondary">
            ספק שזוהה: {VENDOR_LABELS[parsed.vendor]}
          </Badge>
        </div>

        {parsed.warnings.length > 0 && (
          <Alert>
            <AlertTriangle />
            <AlertTitle>שימו לב לפני השמירה</AlertTitle>
            <AlertDescription>
              <ul className="list-disc ps-4">
                {parsed.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {(parsed.netSalaryIls !== null ||
          parsed.incomeTaxIls !== null ||
          parsed.bituachLeumiIls !== null) && (
          <Card size="sm">
            <CardHeader>
              <CardTitle>ניכויים ונטו שזוהו בתלוש (להשוואה)</CardTitle>
              <CardDescription>
                נתונים אינדיקטיביים מהתלוש — מנוע המס יחשב מחדש לפי המדרגות
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">נטו לתשלום</span>
                <span className="font-semibold tabular-nums">
                  {parsed.netSalaryIls !== null
                    ? formatWholeCurrency(parsed.netSalaryIls)
                    : '—'}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">מס הכנסה</span>
                <span className="font-semibold tabular-nums">
                  {parsed.incomeTaxIls !== null
                    ? formatWholeCurrency(parsed.incomeTaxIls)
                    : '—'}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">
                  ביטוח לאומי
                </span>
                <span className="font-semibold tabular-nums">
                  {parsed.bituachLeumiIls !== null
                    ? formatWholeCurrency(parsed.bituachLeumiIls)
                    : '—'}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">
                  ביטוח בריאות
                </span>
                <span className="font-semibold tabular-nums">
                  {parsed.healthTaxIls !== null
                    ? formatWholeCurrency(parsed.healthTaxIls)
                    : '—'}
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <form.Field name="monthlyGrossIls">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="ps-gross">
                      שכר ברוטו חודשי (₪)
                    </FieldLabel>
                    <ConfidenceBadge level={parsed.confidence.monthlyGrossIls} />
                  </div>
                  <Input
                    id="ps-gross"
                    type="number"
                    step="0.01"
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
          </form.Field>

          <form.Field name="payMonth">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="ps-month">חודש תלוש (YYYY-MM)</FieldLabel>
                    <ConfidenceBadge level={parsed.confidence.payMonth} />
                  </div>
                  <Input
                    id="ps-month"
                    placeholder="2026-03"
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
          </form.Field>

          <form.Field name="creditPoints">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="ps-points">נקודות זיכוי</FieldLabel>
                    <ConfidenceBadge level={parsed.confidence.creditPoints} />
                  </div>
                  <Input
                    id="ps-points"
                    type="number"
                    step="0.25"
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
          </form.Field>

          <form.Field name="ytdGrossIls">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="ps-ytd">ברוטו מצטבר שנתי (₪)</FieldLabel>
                    <ConfidenceBadge level={parsed.confidence.ytdGrossIls} />
                  </div>
                  <Input
                    id="ps-ytd"
                    type="number"
                    step="1"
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
          </form.Field>

          <form.Field name="pensionEmployeeIls">
            {(field) => (
              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="ps-pen-emp">פנסיה עובד (₪)</FieldLabel>
                  <ConfidenceBadge level={parsed.confidence.pensionEmployeeIls} />
                </div>
                <Input
                  id="ps-pen-emp"
                  type="number"
                  step="1"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>

          <form.Field name="pensionEmployerIls">
            {(field) => (
              <Field>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="ps-pen-er">פנסיה מעסיק (₪)</FieldLabel>
                  <ConfidenceBadge level={parsed.confidence.pensionEmployerIls} />
                </div>
                <Input
                  id="ps-pen-er"
                  type="number"
                  step="1"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>
        </FieldGroup>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          בחירת קובץ אחר
        </Button>
        <Button type="submit">עדכן פרופיל שכר</Button>
      </DialogFooter>
    </form>
  )
}
