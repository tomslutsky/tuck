import { Disclosure } from './Disclosure'
import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { AlertCircle, Plus, Trash2 } from 'lucide-react'
import { z } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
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
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import { Textarea } from '~/components/ui/textarea'
import { useUpsertEquityGrant } from '~/lib/trpc'

export type EquityGrantType = 'rsu' | 'espp' | 'option'
export type EquityTrancheStatus =
  'unvested' | 'vested' | 'sellable' | 'sold' | 'forfeited'

export interface EditableEquityTranche {
  vestDate: string
  shares: number
  status: EquityTrancheStatus
  fmvAtVest?: number
  currency?: string
  taxWithheldShares?: number
  taxWithheldAmount?: number
  netSharesDelivered?: number
  section102ReleaseDate?: string
}

export interface EditableEquityGrant {
  id: string
  provider: 'schwab' | 'trustee'
  grantId: string
  employerSymbol: string
  grantType: EquityGrantType
  grantDate?: string
  totalShares: number
  vestedShares: number
  unvestedShares: number
  soldShares: number
  grantPrice?: number
  grantPriceCurrency?: string
  section102LockupDate?: string
  trusteeName?: string
  notes?: string
  tranches: Array<EditableEquityTranche>
}

interface TrancheDraft {
  vestDate: string
  shares: string
  status: EquityTrancheStatus
  fmvAtVest: string
  currency: string
  section102ReleaseDate: string
}

const PROVIDER_ITEMS: Array<{ value: 'schwab' | 'trustee'; label: string }> = [
  { value: 'schwab', label: 'Charles Schwab (EAC)' },
  { value: 'trustee', label: 'נאמן ישראלי (סעיף 102)' },
]

const GRANT_TYPE_ITEMS: Array<{ value: EquityGrantType; label: string }> = [
  { value: 'rsu', label: 'RSU — מניות חסומות' },
  { value: 'espp', label: 'ESPP — רכישת מניות עובדים' },
  { value: 'option', label: 'אופציות עובדים' },
]

const TRANCHE_STATUS_ITEMS: Array<{
  value: EquityTrancheStatus
  label: string
}> = [
  { value: 'unvested', label: 'טרם הבשילה' },
  { value: 'vested', label: 'הבשילה' },
  { value: 'sellable', label: 'זמינה למכירה' },
  { value: 'sold', label: 'נמכרה' },
  { value: 'forfeited', label: 'בוטלה' },
]

const optionalIsoDate = z
  .string()
  .trim()
  .refine(
    (val) => val === '' || /^\d{4}-\d{2}-\d{2}$/.test(val),
    'יש להזין תאריך תקין (YYYY-MM-DD)',
  )

const nonNegativeNumberString = z
  .string()
  .trim()
  .refine((val) => {
    if (val === '') return false
    const num = Number(val)
    return Number.isFinite(num) && num >= 0
  }, 'יש להזין מספר חיובי או אפס')

const equityGrantFormSchema = z.object({
  provider: z.enum(['schwab', 'trustee']),
  grantId: z
    .string()
    .trim()
    .min(1, 'יש להזין מזהה מענק')
    .max(100, 'עד 100 תווים'),
  employerSymbol: z
    .string()
    .trim()
    .min(1, 'יש להזין סימול מניה')
    .max(32, 'עד 32 תווים'),
  grantType: z.enum(['rsu', 'espp', 'option']),
  grantDate: optionalIsoDate,
  totalShares: nonNegativeNumberString,
  vestedShares: nonNegativeNumberString,
  unvestedShares: nonNegativeNumberString,
  soldShares: nonNegativeNumberString,
  grantPrice: z
    .string()
    .trim()
    .refine((val) => {
      if (val === '') return true
      const num = Number(val)
      return Number.isFinite(num) && num >= 0
    }, 'יש להזין מחיר חיובי או להשאיר ריק'),
  grantPriceCurrency: z.string().trim().max(8, 'עד 8 תווים'),
  section102LockupDate: optionalIsoDate,
  trusteeName: z.string().trim().max(120, 'עד 120 תווים'),
  notes: z.string().trim().max(500, 'עד 500 תווים'),
})

interface EquityGrantSheetProps {
  open: boolean
  grant: EditableEquityGrant | null
  onOpenChange: (open: boolean) => void
}

export function EquityGrantSheet({
  open,
  grant,
  onOpenChange,
}: EquityGrantSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-lg">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>
            {grant ? 'עריכת מענק מניות' : 'הוספת מענק מניות'}
          </SheetTitle>
        </SheetHeader>

        {open && (
          <EquityGrantForm
            key={grant?.id ?? 'new-grant'}
            grant={grant}
            onSaved={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

interface EquityGrantFormProps {
  grant: EditableEquityGrant | null
  onSaved: () => void
}

function EquityGrantForm({ grant, onSaved }: EquityGrantFormProps) {
  const upsertEquityGrant = useUpsertEquityGrant()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [tranches, setTranches] = useState<Array<TrancheDraft>>(() =>
    (grant?.tranches ?? []).map((t) => ({
      vestDate: t.vestDate,
      shares: String(t.shares),
      status: t.status,
      fmvAtVest: t.fmvAtVest !== undefined ? String(t.fmvAtVest) : '',
      currency: t.currency ?? 'USD',
      section102ReleaseDate: t.section102ReleaseDate ?? '',
    })),
  )

  const form = useForm({
    defaultValues: {
      provider: grant?.provider ?? 'schwab',
      grantId: grant?.grantId ?? '',
      employerSymbol: grant?.employerSymbol ?? '',
      grantType: grant?.grantType ?? 'rsu',
      grantDate: grant?.grantDate ?? '',
      totalShares: grant ? String(grant.totalShares) : '0',
      vestedShares: grant ? String(grant.vestedShares) : '0',
      unvestedShares: grant ? String(grant.unvestedShares) : '0',
      soldShares: grant ? String(grant.soldShares) : '0',
      grantPrice:
        grant?.grantPrice !== undefined ? String(grant.grantPrice) : '',
      grantPriceCurrency: grant?.grantPriceCurrency ?? 'USD',
      section102LockupDate: grant?.section102LockupDate ?? '',
      trusteeName: grant?.trusteeName ?? '',
      notes: grant?.notes ?? '',
    },
    validators: {
      onSubmit: equityGrantFormSchema,
    },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      try {
        const normalizedGrantId = value.grantId.trim()
        const parsedTranches: Array<{
          grantId: string
          vestDate: string
          shares: number
          status: EquityTrancheStatus
          fmvAtVest?: number
          currency?: string
          section102ReleaseDate?: string
        }> = []

        for (const row of tranches) {
          const vestDate = row.vestDate.trim()
          const sharesNum = Number(row.shares)
          if (!vestDate) {
            setSubmitError('לכל מדרגת הבשלה יש להזין תאריך הבשלה תקין.')
            return
          }
          if (!Number.isFinite(sharesNum) || sharesNum <= 0) {
            setSubmitError('כמות המניות בכל מדרגת הבשלה חייבת להיות גדולה מ-0.')
            return
          }
          const fmvTrimmed = row.fmvAtVest.trim()
          const fmvNum = fmvTrimmed ? Number(fmvTrimmed) : undefined
          if (fmvTrimmed && (!Number.isFinite(fmvNum) || (fmvNum ?? 0) < 0)) {
            setSubmitError('שווי הוגן בהבשלה (FMV) חייב להיות מספר תקין.')
            return
          }
          parsedTranches.push({
            grantId: normalizedGrantId,
            vestDate,
            shares: sharesNum,
            status: row.status,
            fmvAtVest: fmvNum,
            currency: row.currency.trim().toUpperCase() || undefined,
            section102ReleaseDate:
              row.section102ReleaseDate.trim() || undefined,
          })
        }

        await upsertEquityGrant.mutateAsync({
          provider: value.provider,
          grantId: normalizedGrantId,
          employerSymbol: value.employerSymbol.trim().toUpperCase(),
          grantType: value.grantType,
          grantDate: value.grantDate.trim() || undefined,
          totalShares: Number(value.totalShares),
          vestedShares: Number(value.vestedShares),
          unvestedShares: Number(value.unvestedShares),
          soldShares: Number(value.soldShares),
          grantPrice:
            value.grantPrice.trim() === '' ? null : Number(value.grantPrice),
          grantPriceCurrency:
            value.grantPrice.trim() === ''
              ? null
              : value.grantPriceCurrency.trim().toUpperCase() || 'USD',
          section102LockupDate: value.section102LockupDate.trim() || undefined,
          trusteeName: value.trusteeName.trim() || undefined,
          notes: value.notes.trim() || undefined,
          tranches: parsedTranches,
        })
        onSaved()
      } catch (err) {
        setSubmitError(
          err instanceof Error ? err.message : 'שמירת המענק נכשלה. נסו שנית.',
        )
      }
    },
  })

  function addTrancheRow() {
    setTranches((prev) => [
      ...prev,
      {
        vestDate: '',
        shares: '',
        status: 'unvested',
        fmvAtVest: '',
        currency: 'USD',
        section102ReleaseDate: '',
      },
    ])
  }

  function updateTrancheRow(index: number, patch: Partial<TrancheDraft>) {
    setTranches((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    )
  }

  function removeTrancheRow(index: number) {
    setTranches((prev) => prev.filter((_, idx) => idx !== index))
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
        {submitError && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>שגיאה בשמירת המענק</AlertTitle>
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        )}

        <form
          id="equity-grant-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field
                name="provider"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>ספק / נאמן</FieldLabel>
                    <Select
                      items={PROVIDER_ITEMS}
                      value={field.state.value}
                      onValueChange={(val) =>
                        field.handleChange(
                          val === 'trustee' ? 'trustee' : 'schwab',
                        )
                      }
                    >
                      <SelectTrigger id={field.name} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {PROVIDER_ITEMS.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />

              <form.Field
                name="grantType"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>סוג מענק</FieldLabel>
                    <Select
                      items={GRANT_TYPE_ITEMS}
                      value={field.state.value}
                      onValueChange={(val) => {
                        if (
                          val === 'rsu' ||
                          val === 'espp' ||
                          val === 'option'
                        ) {
                          field.handleChange(val)
                        }
                      }}
                    >
                      <SelectTrigger id={field.name} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {GRANT_TYPE_ITEMS.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field
                name="grantId"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>מזהה מענק</FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        placeholder="לדוגמה: RSU-2025-01"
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
                name="employerSymbol"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>סימול מניה</FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        placeholder="לדוגמה: ACME"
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
            </div>

            <form.Field
              name="grantDate"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>תאריך הענקה</FieldLabel>
                    <Input
                      id={field.name}
                      type="date"
                      dir="ltr"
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

            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field
                name="grantPrice"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        מחיר הענקה למניה (סעיף 102)
                      </FieldLabel>
                      <Input
                        id={field.name}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
                        placeholder="ממוצע 30 יום בהענקה"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        aria-invalid={isInvalid || undefined}
                      />
                      <FieldDescription>
                        אופציונלי — לחישוב מס פירותי מול רווח הון (25%).
                      </FieldDescription>
                      {isInvalid && (
                        <FieldError errors={field.state.meta.errors} />
                      )}
                    </Field>
                  )
                }}
              />

              <form.Field
                name="grantPriceCurrency"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>מטבע מחיר הענקה</FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      placeholder="USD"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />
            </div>

            <Separator />

            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field
                name="totalShares"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        סה״כ מניות במענק
                      </FieldLabel>
                      <Input
                        id={field.name}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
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
                name="vestedShares"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        מניות שהבשילו (לפני מס)
                      </FieldLabel>
                      <Input
                        id={field.name}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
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
                name="unvestedShares"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        מניות שטרם הבשילו
                      </FieldLabel>
                      <Input
                        id={field.name}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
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
                name="soldShares"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>מניות שנמכרו</FieldLabel>
                      <Input
                        id={field.name}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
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
            </div>

            <Separator />
            <Disclosure title="נאמן וסעיף 102" keepMounted>
              <div className="grid gap-4 sm:grid-cols-2">
                <form.Field
                  name="section102LockupDate"
                  children={(field) => {
                    const isInvalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    return (
                      <Field data-invalid={isInvalid || undefined}>
                        <FieldLabel htmlFor={field.name}>
                          תאריך שחרור סעיף 102
                        </FieldLabel>
                        <Input
                          id={field.name}
                          type="date"
                          dir="ltr"
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          aria-invalid={isInvalid || undefined}
                        />
                        <FieldDescription>
                          תום תקופת החסימה (שנתיים מהפקדה לנאמן).
                        </FieldDescription>
                        {isInvalid && (
                          <FieldError errors={field.state.meta.errors} />
                        )}
                      </Field>
                    )
                  }}
                />

                <form.Field
                  name="trusteeName"
                  children={(field) => {
                    const isInvalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    return (
                      <Field data-invalid={isInvalid || undefined}>
                        <FieldLabel htmlFor={field.name}>
                          נאמן (סעיף 102)
                        </FieldLabel>
                        <Input
                          id={field.name}
                          placeholder="לדוגמה: ESOP / אלטשולר שחם"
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
              </div>
            </Disclosure>
            <form.Field
              name="notes"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>הערות</FieldLabel>
                    <Textarea
                      id={field.name}
                      rows={2}
                      placeholder="הנחות מס, מסלול רווח הון או תזכורות..."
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

            <Separator />

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground">
                    לוח הבשלה
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addTrancheRow}
                >
                  <Plus data-icon="inline-start" />
                  הוספת מדרגה
                </Button>
              </div>

              {tranches.map((row, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      מדרגה #{index + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`הסרת מדרגה ${index + 1}`}
                      onClick={() => removeTrancheRow(index)}
                    >
                      <Trash2 />
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field>
                      <FieldLabel htmlFor={`tranche-date-${index}`}>
                        תאריך הבשלה
                      </FieldLabel>
                      <Input
                        id={`tranche-date-${index}`}
                        type="date"
                        dir="ltr"
                        value={row.vestDate}
                        onChange={(e) =>
                          updateTrancheRow(index, { vestDate: e.target.value })
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor={`tranche-shares-${index}`}>
                        כמות מניות
                      </FieldLabel>
                      <Input
                        id={`tranche-shares-${index}`}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
                        value={row.shares}
                        onChange={(e) =>
                          updateTrancheRow(index, { shares: e.target.value })
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor={`tranche-status-${index}`}>
                        סטטוס
                      </FieldLabel>
                      <Select
                        items={TRANCHE_STATUS_ITEMS}
                        value={row.status}
                        onValueChange={(val) => {
                          if (
                            val === 'unvested' ||
                            val === 'vested' ||
                            val === 'sellable' ||
                            val === 'sold' ||
                            val === 'forfeited'
                          ) {
                            updateTrancheRow(index, { status: val })
                          }
                        }}
                      >
                        <SelectTrigger
                          id={`tranche-status-${index}`}
                          className="w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {TRANCHE_STATUS_ITEMS.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field>
                      <FieldLabel htmlFor={`tranche-fmv-${index}`}>
                        FMV בהבשלה
                      </FieldLabel>
                      <Input
                        id={`tranche-fmv-${index}`}
                        type="number"
                        step="any"
                        min="0"
                        dir="ltr"
                        className="tabular-nums"
                        placeholder="אופציונלי"
                        value={row.fmvAtVest}
                        onChange={(e) =>
                          updateTrancheRow(index, { fmvAtVest: e.target.value })
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor={`tranche-currency-${index}`}>
                        מטבע
                      </FieldLabel>
                      <Input
                        id={`tranche-currency-${index}`}
                        dir="ltr"
                        placeholder="USD"
                        value={row.currency}
                        onChange={(e) =>
                          updateTrancheRow(index, { currency: e.target.value })
                        }
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor={`tranche-102-${index}`}>
                        שחרור 102
                      </FieldLabel>
                      <Input
                        id={`tranche-102-${index}`}
                        type="date"
                        dir="ltr"
                        value={row.section102ReleaseDate}
                        onChange={(e) =>
                          updateTrancheRow(index, {
                            section102ReleaseDate: e.target.value,
                          })
                        }
                      />
                    </Field>
                  </div>
                </div>
              ))}
            </div>
          </FieldGroup>
        </form>
      </div>

      <SheetFooter className="flex-row justify-start border-t">
        <form.Subscribe
          selector={(state) => state.isSubmitting}
          children={(isSubmitting) => (
            <Button
              type="submit"
              form="equity-grant-form"
              disabled={isSubmitting}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              {grant ? 'שמירת שינויים' : 'שמירת מענק'}
            </Button>
          )}
        />
        <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
      </SheetFooter>
    </>
  )
}
