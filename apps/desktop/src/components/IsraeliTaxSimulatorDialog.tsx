import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  SUPPORTED_ISRAEL_TAX_YEARS,
  simulateMarginalTaxEvent,
} from '@famfin/shared'
import { Calculator, Sparkles } from 'lucide-react'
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import { Separator } from '~/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { formatWholeCurrency } from '~/lib/format'
import type { PlanningProfileDto } from '@famfin/backend'

type EventPreset = 'bonus' | 'rsu102' | 'capgains'

const simulatorFormSchema = z.object({
  taxYear: z.string(),
  baseAnnualGrossIls: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'יש להזין סכום חיובי'),
  creditPoints: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 30
  }, 'ערך בין 0 ל-30'),
  ordinaryIncomeDeltaIls: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'יש להזין סכום חיובי'),
  capitalGainsDeltaIls: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'יש להזין סכום חיובי'),
})

function parseNonNegative(value: string) {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function IsraeliTaxSimulatorDialog({
  open,
  profile,
  onOpenChange,
}: {
  open: boolean
  profile: PlanningProfileDto | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 overflow-hidden sm:max-w-2xl">
        <DialogHeader className="pe-8">
          <DialogTitle className="flex items-center gap-2">
            <Calculator />
            סימולטור מס ישראלי (מדרגות, ביטוח לאומי, מס יסף ו־102)
          </DialogTitle>
          <DialogDescription>
            הדמיית מס שולי מדויקת לבונוס, העלאת שכר או מכירת RSU בסעיף 102 —
            כולל השוואה בין מימוש בשנה אחת לפיצול 50/50 על פני שתי שנות מס.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <IsraeliTaxSimulatorBody
            key={`${profile?.updatedAt ?? 'default'}-${profile?.annualGrossSalaryIls ?? 'none'}`}
            profile={profile}
          />
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline">סגירה</Button>} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function IsraeliTaxSimulatorBody({
  profile,
}: {
  profile: PlanningProfileDto | null
}) {
  const [preset, setPreset] = useState<EventPreset>('rsu102')

  const form = useForm({
    defaultValues: {
      taxYear: String(profile?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR),
      baseAnnualGrossIls: String(profile?.annualGrossSalaryIls ?? 480000),
      creditPoints: String(profile?.taxCreditPoints ?? 2.25),
      ordinaryIncomeDeltaIls: '120000',
      capitalGainsDeltaIls: '180000',
    },
    validators: { onChange: simulatorFormSchema },
    onSubmit: () => {},
  })

  const applyPreset = (nextPreset: EventPreset) => {
    setPreset(nextPreset)
    if (nextPreset === 'bonus') {
      form.setFieldValue('ordinaryIncomeDeltaIls', '80000')
      form.setFieldValue('capitalGainsDeltaIls', '0')
    } else if (nextPreset === 'rsu102') {
      form.setFieldValue('ordinaryIncomeDeltaIls', '120000')
      form.setFieldValue('capitalGainsDeltaIls', '180000')
    } else {
      form.setFieldValue('ordinaryIncomeDeltaIls', '0')
      form.setFieldValue('capitalGainsDeltaIls', '250000')
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-y-auto pe-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          סוג אירוע מס
        </span>
        <ToggleGroup
          value={[preset]}
          variant="outline"
          size="sm"
          spacing={0}
          onValueChange={(values) => {
            const next = values[0] as EventPreset | undefined
            if (next) applyPreset(next)
          }}
        >
          <ToggleGroupItem value="rsu102">מכירת RSU (102)</ToggleGroupItem>
          <ToggleGroupItem value="bonus">בונוס / העלאה</ToggleGroupItem>
          <ToggleGroupItem value="capgains">רווח הון</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <FieldGroup>
          <div className="grid gap-3 sm:grid-cols-3">
            <form.Field
              name="baseAnnualGrossIls"
              children={(field) => {
                const isInvalid = !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      שכר ברוטו שנתי בסיסי (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="10000"
                      dir="ltr"
                      aria-invalid={isInvalid || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="creditPoints"
              children={(field) => {
                const isInvalid = !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>נקודות זיכוי</FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="0.25"
                      dir="ltr"
                      aria-invalid={isInvalid || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="taxYear"
              children={(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>שנת מס</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(v) => {
                      if (v) field.handleChange(v)
                    }}
                  >
                    <SelectTrigger id={field.name}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {SUPPORTED_ISRAEL_TAX_YEARS.map((yr) => (
                          <SelectItem key={yr} value={String(yr)}>
                            {yr}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <form.Field
              name="ordinaryIncomeDeltaIls"
              children={(field) => {
                const isInvalid = !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      תוספת הכנסה פירותית (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="5000"
                      dir="ltr"
                      aria-invalid={isInvalid || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      בונוס, העלאה שנתית, או החלק הפירותי (מחיר הענקה) ב־102.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="capitalGainsDeltaIls"
              children={(field) => {
                const isInvalid = !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      תוספת רווח הון ריאלי (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="5000"
                      dir="ltr"
                      aria-invalid={isInvalid || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      רווח הוני ב־102 מעל מחיר הענקה, או רווח הון בתיק השקעות.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />
          </div>
        </FieldGroup>
      </form>

      <Separator />

      <form.Subscribe
        selector={(state) => state.values}
        children={(values) => (
          <SimulatorResults
            taxYear={Number(values.taxYear) || DEFAULT_ISRAEL_TAX_YEAR}
            baseAnnualGrossIls={parseNonNegative(values.baseAnnualGrossIls)}
            creditPoints={parseNonNegative(values.creditPoints)}
            ordinaryIncomeDeltaIls={parseNonNegative(
              values.ordinaryIncomeDeltaIls,
            )}
            capitalGainsDeltaIls={parseNonNegative(values.capitalGainsDeltaIls)}
            capitalGainsBaseRatePct={profile?.capitalGainsTaxRatePct ?? 25}
          />
        )}
      />
    </div>
  )
}

function SimulatorResults({
  taxYear,
  baseAnnualGrossIls,
  creditPoints,
  ordinaryIncomeDeltaIls,
  capitalGainsDeltaIls,
  capitalGainsBaseRatePct,
}: {
  taxYear: number
  baseAnnualGrossIls: number
  creditPoints: number
  ordinaryIncomeDeltaIls: number
  capitalGainsDeltaIls: number
  capitalGainsBaseRatePct: number
}) {
  const result = useMemo(
    () =>
      simulateMarginalTaxEvent({
        taxYear,
        baseAnnualGrossIls,
        creditPoints,
        ordinaryIncomeDeltaIls,
        capitalGainsDeltaIls,
        capitalGainsBaseRatePct,
      }),
    [
      taxYear,
      baseAnnualGrossIls,
      creditPoints,
      ordinaryIncomeDeltaIls,
      capitalGainsDeltaIls,
      capitalGainsBaseRatePct,
    ],
  )

  const split = result.twoYearSplitComparison

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardDescription>נטו ביד (בשנה אחת)</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              <bdi dir="ltr">{formatWholeCurrency(result.netProceedsIls)}</bdi>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            מתוך ברוטו{' '}
            <bdi dir="ltr">
              {formatWholeCurrency(result.totalEventGrossIls)}
            </bdi>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>סך מס תוספתי</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              <bdi dir="ltr">
                {formatWholeCurrency(result.totalIncrementalTaxIls)}
              </bdi>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>שיעור אפקטיבי:</span>
            <Badge variant="secondary" className="tabular-nums">
              {result.effectiveEventTaxRatePct}%
            </Badge>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>חיסכון בפיצול ל־2 שנות מס</CardDescription>
            <CardTitle className="text-xl tabular-nums">
              <bdi dir="ltr">{formatWholeCurrency(split.taxSavedIls)}</bdi>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>מס בפיצול:</span>
            <Badge
              variant={split.taxSavedIls > 0 ? 'default' : 'secondary'}
              className="tabular-nums"
            >
              {split.twoYearEffectiveTaxRatePct}%
            </Badge>
          </CardContent>
        </Card>
      </div>

      {split.taxSavedIls > 0 && (
        <Alert>
          <Sparkles />
          <AlertTitle>פיצול 50/50 בין שתי שנות מס חוסך מס</AlertTitle>
          <AlertDescription>
            מימוש בשנה אחת גורר מס של{' '}
            <bdi dir="ltr" className="font-medium">
              {formatWholeCurrency(split.singleYearTaxIls)}
            </bdi>
            , לעומת{' '}
            <bdi dir="ltr" className="font-medium">
              {formatWholeCurrency(split.totalTwoYearTaxIls)}
            </bdi>{' '}
            בפיצול שווה על פני שתי שנות מס (
            <bdi dir="ltr">{formatWholeCurrency(split.perYearSplitTaxIls)}</bdi>{' '}
            בכל שנה) — חיסכון נקי של{' '}
            <bdi dir="ltr" className="font-semibold">
              {formatWholeCurrency(split.taxSavedIls)}
            </bdi>
            .
          </AlertDescription>
        </Alert>
      )}

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>רכיב מס</TableHead>
              <TableHead className="text-end">סכום (₪)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>מס הכנסה שולי (הכנסה פירותית)</TableCell>
              <TableCell className="text-end tabular-nums">
                <bdi dir="ltr">
                  {formatWholeCurrency(result.incrementalIncomeTaxIls)}
                </bdi>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                ביטוח לאומי וביטוח בריאות (עד תקרת{' '}
                <bdi dir="ltr">
                  {formatWholeCurrency(
                    result.baseSummary.bituachLeumiAnnualCapIls / 12,
                  )}
                </bdi>{' '}
                לחודש)
              </TableCell>
              <TableCell className="text-end tabular-nums">
                <bdi dir="ltr">
                  {formatWholeCurrency(
                    result.incrementalBituachLeumiIls +
                      result.incrementalHealthTaxIls,
                  )}
                </bdi>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                מס רווחי הון בסיסי ({capitalGainsBaseRatePct}%)
              </TableCell>
              <TableCell className="text-end tabular-nums">
                <bdi dir="ltr">
                  {formatWholeCurrency(result.capitalGainsBaseTaxIls)}
                </bdi>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                מס יסף (תיקון 277: +3% פירותי / +5% הוני מעל{' '}
                <bdi dir="ltr">
                  {formatWholeCurrency(result.baseSummary.surtaxThresholdIls)}
                </bdi>
                )
              </TableCell>
              <TableCell className="text-end tabular-nums">
                <bdi dir="ltr">
                  {formatWholeCurrency(result.incrementalSurtaxIls)}
                </bdi>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
