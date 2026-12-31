import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  SUPPORTED_ISRAEL_TAX_YEARS,
} from '@tuck/shared'
import { Calculator, CheckCircle2, FileUp } from 'lucide-react'
import { z } from 'zod'
import { PayslipImportDialog } from '~/components/PayslipImportDialog'
import { Alert, AlertDescription } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  Field,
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
import { Spinner } from '~/components/ui/spinner'
import { formatFriendlyError } from '~/lib/format'
import { usePlanningProfile, useUpdatePlanningProfile } from '~/lib/trpc'
import type { PlanningProfileDto } from '@tuck/backend'
import type { PayslipImportApplyPayload } from '~/components/PayslipImportDialog'

const taxProfileSchema = z.object({
  monthlyGrossIls: z.string().refine((value) => {
    const trimmed = value.trim()
    if (trimmed === '') return true
    const num = Number(trimmed)
    return Number.isFinite(num) && num >= 0 && num <= 10_000_000
  }, 'יש להזין שכר חודשי תקין'),
  taxCreditPoints: z.string().refine((value) => {
    const trimmed = value.trim()
    if (trimmed === '') return false
    const num = Number(trimmed)
    return Number.isFinite(num) && num >= 0 && num <= 30
  }, 'יש להזין ערך בין 0 ל־30'),
  taxYear: z.string().refine((value) => {
    const num = Number(value)
    return SUPPORTED_ISRAEL_TAX_YEARS.some((year) => year === num)
  }, 'יש לבחור שנת מס נתמכת'),
})

function resolveTaxYear(year: number | undefined) {
  if (year && SUPPORTED_ISRAEL_TAX_YEARS.some((supported) => supported === year)) {
    return year
  }
  return DEFAULT_ISRAEL_TAX_YEAR
}

export function TaxProfileCard() {
  const { data: profile, isLoading } = usePlanningProfile()
  const updateProfile = useUpdatePlanningProfile()
  const [payslipOpen, setPayslipOpen] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const formKey = profile
    ? `${profile.annualGrossSalaryIls ?? ''}-${profile.taxCreditPoints}-${profile.taxYear}`
    : 'loading'

  async function handlePayslipApply(payload: PayslipImportApplyPayload) {
    setSaveError(null)
    setSavedNotice(false)
    const parsedYear = payload.payMonth
      ? Number(payload.payMonth.slice(0, 4))
      : undefined
    const nextTaxYear =
      parsedYear &&
      SUPPORTED_ISRAEL_TAX_YEARS.some((supported) => supported === parsedYear)
        ? parsedYear
        : resolveTaxYear(profile?.taxYear)

    try {
      await updateProfile.mutateAsync({
        annualGrossSalaryIls: Math.round(payload.monthlyGrossIls * 12),
        taxCreditPoints: payload.creditPoints ?? profile?.taxCreditPoints ?? 2.25,
        taxYear: nextTaxYear,
      })
      setSavedNotice(true)
    } catch (error) {
      setSaveError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'שמירת פרופיל המס נכשלה.',
        ),
      )
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4 text-primary" aria-hidden />
              פרופיל מס (אופציונלי)
            </CardTitle>
            <CardDescription>
              נשמר מקומית בלבד ומשמש לחישובי שווי נקי אחרי מס ולחישובי העוזר.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading || updateProfile.isPending}
            onClick={() => setPayslipOpen(true)}
          >
            <FileUp data-icon="inline-start" />
            מלא מתלוש PDF
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <TaxProfileForm
          key={formKey}
          profile={profile}
          isLoading={isLoading}
          isSaving={updateProfile.isPending}
          savedNotice={savedNotice}
          onDirty={() => {
            if (savedNotice) setSavedNotice(false)
            if (saveError) setSaveError(null)
          }}
          onSubmitValues={async (values) => {
            setSaveError(null)
            setSavedNotice(false)
            try {
              await updateProfile.mutateAsync(values)
              setSavedNotice(true)
            } catch (error) {
              setSaveError(
                formatFriendlyError(
                  error instanceof Error ? error.message : undefined,
                  'שמירת פרופיל המס נכשלה.',
                ),
              )
            }
          }}
        />

        {saveError && (
          <Alert variant="destructive">
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      <PayslipImportDialog
        open={payslipOpen}
        onOpenChange={setPayslipOpen}
        onApply={(payload) => void handlePayslipApply(payload)}
      />
    </Card>
  )
}

function TaxProfileForm({
  profile,
  isLoading,
  isSaving,
  savedNotice,
  onDirty,
  onSubmitValues,
}: {
  profile: PlanningProfileDto | undefined
  isLoading: boolean
  isSaving: boolean
  savedNotice: boolean
  onDirty: () => void
  onSubmitValues: (values: {
    annualGrossSalaryIls: number | null
    taxCreditPoints: number
    taxYear: number
  }) => Promise<void>
}) {
  const initialMonthly =
    profile?.annualGrossSalaryIls != null && profile.annualGrossSalaryIls > 0
      ? String(Math.round(profile.annualGrossSalaryIls / 12))
      : ''

  const form = useForm({
    defaultValues: {
      monthlyGrossIls: initialMonthly,
      taxCreditPoints: String(profile?.taxCreditPoints ?? 2.25),
      taxYear: String(resolveTaxYear(profile?.taxYear)),
    },
    validators: { onChange: taxProfileSchema },
    onSubmit: async ({ value }) => {
      const trimmedMonthly = value.monthlyGrossIls.trim()
      const annualGrossSalaryIls =
        trimmedMonthly === '' ? null : Math.round(Number(trimmedMonthly) * 12)
      await onSubmitValues({
        annualGrossSalaryIls,
        taxCreditPoints: Number(value.taxCreditPoints),
        taxYear: Number(value.taxYear),
      })
    },
  })

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <form.Field name="monthlyGrossIls">
          {(field) => {
            const isInvalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={isInvalid || undefined}>
                <FieldLabel htmlFor="tax-monthly-gross">
                  שכר ברוטו חודשי (₪)
                </FieldLabel>
                <Input
                  id="tax-monthly-gross"
                  type="number"
                  min={0}
                  step={500}
                  dir="ltr"
                  placeholder="28000"
                  disabled={isLoading || isSaving}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => {
                    onDirty()
                    field.handleChange(e.target.value)
                  }}
                  aria-invalid={isInvalid || undefined}
                />
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>

        <form.Field name="taxCreditPoints">
          {(field) => {
            const isInvalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={isInvalid || undefined}>
                <FieldLabel htmlFor="tax-credit-points">נקודות זיכוי</FieldLabel>
                <Input
                  id="tax-credit-points"
                  type="number"
                  min={0}
                  max={30}
                  step={0.25}
                  dir="ltr"
                  disabled={isLoading || isSaving}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => {
                    onDirty()
                    field.handleChange(e.target.value)
                  }}
                  aria-invalid={isInvalid || undefined}
                />
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>

        <form.Field name="taxYear">
          {(field) => {
            const isInvalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={isInvalid || undefined}>
                <FieldLabel htmlFor="tax-year">שנת מס</FieldLabel>
                <Select
                  value={field.state.value}
                  disabled={isLoading || isSaving}
                  onValueChange={(value) => {
                    if (value !== null) {
                      onDirty()
                      field.handleChange(value)
                    }
                  }}
                >
                  <SelectTrigger
                    id="tax-year"
                    aria-invalid={isInvalid || undefined}
                  >
                    <SelectValue>
                      <bdi dir="ltr" className="font-mono">
                        {field.state.value}
                      </bdi>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SUPPORTED_ISRAEL_TAX_YEARS.map((year) => (
                        <SelectItem key={year} value={String(year)}>
                          <bdi dir="ltr" className="font-mono">
                            {year}
                          </bdi>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        </form.Field>
      </FieldGroup>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={isLoading || isSaving}>
          {isSaving && <Spinner data-icon="inline-start" aria-hidden />}
          שמירה
        </Button>
        {savedNotice && (
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" aria-hidden />
            נשמר
          </span>
        )}
      </div>
    </form>
  )
}
