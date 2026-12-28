import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from 'cn'
import { useForm } from '@tanstack/react-form'
import { Link } from '@tanstack/react-router'
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  PiggyBank,
  Play,
  Plus,
  Settings2,
  SlidersHorizontal,
  Target,
  Trash2,
} from 'lucide-react'
import { z } from 'zod'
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import {
  Dialog,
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
import { Progress } from '~/components/ui/progress'
import { Separator } from '~/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { Textarea } from '~/components/ui/textarea'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import {
  formatCurrency,
  formatProvider,
  formatShortDate,
  formatSignedCurrency,
} from '~/lib/format'
import {
  useDeleteCashflowEarmark,
  useMonthlyCashFlow,
  useSetCategoryTarget,
  useSetEarmarkMonthOverride,
  useUpdateCashflowSettings,
  useUpsertCashflowEarmark,
} from '~/lib/trpc'
import type { CashflowEarmarkDto, CashflowSettingsDto } from '@famfin/backend'

function currentMonthKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function shiftMonth(monthKey: string, delta: number) {
  const [yStr, mStr] = monthKey.split('-')
  const total = Number(yStr) * 12 + (Number(mStr) - 1) + delta
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`
}

function parseOptionalNumber(raw: string) {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  return Number.isFinite(num) && num >= 0 ? num : null
}

const settingsFormSchema = z.object({
  emergencyFloor: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום תקין (0 ומעלה)',
    ),
  expectedSalaryDay: z
    .string()
    .refine(
      (v) => {
        const n = Number(v)
        return Number.isInteger(n) && n >= 1 && n <= 31
      },
      'יום בחודש בין 1 ל־31',
    ),
  variableBudget: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום תקין או להשאיר ריק',
    ),
  expectedMonthlyIncome: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום תקין או להשאיר ריק',
    ),
  plannedSavings: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום תקין או להשאיר ריק',
    ),
})

const earmarkFormSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם למטרה').max(80, 'עד 80 תווים'),
  targetAmount: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום יעד תקין',
    ),
  targetDate: z.string().max(32),
  monthlyContribution: z
    .string()
    .refine(
      (v) => v.trim() !== '' && !Number.isNaN(Number(v)) && Number(v) >= 0,
      'יש להזין הפרשה חודשית תקינה',
    ),
  initialBalance: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין יתרת פתיחה תקינה',
    ),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, 'פורמט חודש נדרש: YYYY-MM'),
  notes: z.string().max(500, 'עד 500 תווים'),
})

const categoryTargetSchema = z.object({
  targetAmount: z
    .string()
    .refine(
      (v) => v.trim() === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0),
      'יש להזין סכום תקין או להשאיר ריק להסרת היעד',
    ),
})

// ---------------------------------------------------------------------------
// Settings Sheet
// ---------------------------------------------------------------------------

function CashflowSettingsSheet({
  open,
  onOpenChange,
  settings,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: CashflowSettingsDto
}) {
  const updateSettings = useUpdateCashflowSettings()

  const form = useForm({
    defaultValues: {
      emergencyFloor: String(settings.emergencyFloor || ''),
      expectedSalaryDay: String(settings.expectedSalaryDay),
      variableBudget:
        settings.variableBudget !== null ? String(settings.variableBudget) : '',
      expectedMonthlyIncome:
        settings.expectedMonthlyIncome !== null
          ? String(settings.expectedMonthlyIncome)
          : '',
      plannedSavings:
        settings.plannedSavings !== null ? String(settings.plannedSavings) : '',
    },
    validators: { onSubmit: settingsFormSchema },
    onSubmit: async ({ value }) => {
      await updateSettings.mutateAsync({
        emergencyFloor: parseOptionalNumber(value.emergencyFloor) ?? 0,
        expectedSalaryDay: Number(value.expectedSalaryDay),
        variableBudget: parseOptionalNumber(value.variableBudget),
        expectedMonthlyIncome: parseOptionalNumber(value.expectedMonthlyIncome),
        plannedSavings: parseOptionalNumber(value.plannedSavings),
      })
      onOpenChange(false)
    },
  })

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="pb-4">
          <SheetTitle>הגדרות תזרים ורצפת מזומן</SheetTitle>
          <SheetDescription>
            שדות ריקים מחושבים אוטומטית לפי ממוצע 3 חודשים אחרונים.
          </SheetDescription>
        </SheetHeader>

        <form
          id="cashflow-settings-form"
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field
              name="emergencyFloor"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      רצפת חירום שמורה בעו״ש (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="decimal"
                      placeholder="10000"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={isInvalid || undefined}
                    />
                    <FieldDescription>
                      סכום המינימום שתרצו להשאיר תמיד בעו״ש לפני חישוב פנוי.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="expectedSalaryDay"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      יום משכורת צפוי בחודש (1–31)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="numeric"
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

            <form.Field
              name="variableBudget"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      יעד הוצאות חודשי (₪ · אופציונלי)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="decimal"
                      placeholder="ריק = ממוצע 3 חודשים"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      aria-invalid={isInvalid || undefined}
                    />
                    <FieldDescription>
                      כאשר מוגדר, מד הקצב נמדד מול היעד והממוצע נשאר כייחוס.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="expectedMonthlyIncome"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      הכנסה חודשית צפויה (₪ · אופציונלי)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="decimal"
                      placeholder="ריק = ממוצע 3 חודשים"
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
              name="plannedSavings"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      חיסכון והשקעות מתוכנן בחודש (₪ · אופציונלי)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      dir="ltr"
                      inputMode="decimal"
                      placeholder="ריק = ממוצע 3 חודשים"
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
          </FieldGroup>
        </form>

        <SheetFooter className="border-t pt-4">
          <form.Subscribe
            selector={(s) => s.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="cashflow-settings-form"
                className="w-full"
                disabled={isSubmitting}
              >
                {isSubmitting && <Spinner data-icon="inline-start" />}
                שמירת הגדרות
              </Button>
            )}
          />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Earmark Sheet (Create / Edit Sinking Fund in Checking)
// ---------------------------------------------------------------------------

function EarmarkSheet({
  open,
  onOpenChange,
  earmark,
  defaultStartMonth,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  earmark: CashflowEarmarkDto | null
  defaultStartMonth: string
}) {
  const upsertEarmark = useUpsertCashflowEarmark()
  const deleteEarmark = useDeleteCashflowEarmark()

  const form = useForm({
    defaultValues: {
      name: earmark?.name ?? '',
      targetAmount:
        earmark?.targetAmount !== null && earmark?.targetAmount !== undefined
          ? String(earmark.targetAmount)
          : '',
      targetDate: earmark?.targetDate ?? '',
      monthlyContribution: earmark ? String(earmark.monthlyContribution) : '',
      initialBalance: earmark ? String(earmark.initialBalance) : '0',
      startMonth: earmark?.startMonth ?? defaultStartMonth,
      notes: earmark?.notes ?? '',
    },
    validators: { onSubmit: earmarkFormSchema },
    onSubmit: async ({ value }) => {
      await upsertEarmark.mutateAsync({
        id: earmark?.id,
        name: value.name.trim(),
        targetAmount: parseOptionalNumber(value.targetAmount),
        targetDate: value.targetDate.trim() || null,
        monthlyContribution: Number(value.monthlyContribution),
        initialBalance: parseOptionalNumber(value.initialBalance) ?? 0,
        startMonth: value.startMonth,
        status: earmark?.status ?? 'active',
        notes: value.notes.trim() || null,
      })
      onOpenChange(false)
    },
  })

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="pb-4">
          <SheetTitle>
            {earmark ? 'עריכת ייעוד בעו״ש' : 'ייעוד חדש בעו״ש (מעטפה)'}
          </SheetTitle>
          <SheetDescription>
            ההפרשה החודשית יורדת מהתזרים החודשי בתחילת כל חודש ונשמרת ככסף צבוע
            בעו״ש עד שתשייכו אליה תשלום בפועל.
          </SheetDescription>
        </SheetHeader>

        <form
          id="earmark-form"
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field
              name="name"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>שם המטרה</FieldLabel>
                    <Input
                      id={field.name}
                      placeholder="למשל: חופשה משפחתית, ביטוח רכב שנתי"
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

            <div className="grid grid-cols-2 gap-3">
              <form.Field
                name="targetAmount"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        סכום יעד (₪ · אופציונלי)
                      </FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        inputMode="decimal"
                        placeholder="30000"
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
                name="monthlyContribution"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        הפרשה חודשית (₪)
                      </FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        inputMode="decimal"
                        placeholder="2500"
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

            <div className="grid grid-cols-2 gap-3">
              <form.Field
                name="startMonth"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>חודש התחלה</FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        placeholder="2026-12"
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
                name="initialBalance"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
                  return (
                    <Field data-invalid={isInvalid || undefined}>
                      <FieldLabel htmlFor={field.name}>
                        כבר שמור בצד (₪)
                      </FieldLabel>
                      <Input
                        id={field.name}
                        dir="ltr"
                        inputMode="decimal"
                        placeholder="0"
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
              name="targetDate"
              children={(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>
                    חודש יעד (אופציונלי · YYYY-MM)
                  </FieldLabel>
                  <Input
                    id={field.name}
                    dir="ltr"
                    placeholder="2027-12"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </Field>
              )}
            />

            <form.Field
              name="notes"
              children={(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>הערות</FieldLabel>
                  <Textarea
                    id={field.name}
                    rows={2}
                    placeholder="הקשר נוסף למטרה..."
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </Field>
              )}
            />
          </FieldGroup>
        </form>

        <SheetFooter className="flex flex-col gap-2 border-t pt-4">
          <form.Subscribe
            selector={(s) => s.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="earmark-form"
                className="w-full"
                disabled={isSubmitting}
              >
                {isSubmitting && <Spinner data-icon="inline-start" />}
                {earmark ? 'שמירת שינויים' : 'יצירת ייעוד'}
              </Button>
            )}
          />
          {earmark && (
            <Button
              type="button"
              variant="ghost"
              className="w-full text-destructive hover:text-destructive"
              disabled={deleteEarmark.isPending}
              onClick={async () => {
                await deleteEarmark.mutateAsync(earmark.id)
                onOpenChange(false)
              }}
            >
              <Trash2 data-icon="inline-start" />
              מחיקת ייעוד
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------------------
// Category Target Dialog
// ---------------------------------------------------------------------------

function CategoryTargetDialog({
  category,
  currentTarget,
  avg3m,
  onClose,
}: {
  category: string | null
  currentTarget: number | null
  avg3m: number
  onClose: () => void
}) {
  const setCategoryTarget = useSetCategoryTarget()

  const form = useForm({
    defaultValues: {
      targetAmount: currentTarget !== null ? String(currentTarget) : '',
    },
    validators: { onSubmit: categoryTargetSchema },
    onSubmit: async ({ value }) => {
      if (!category) return
      await setCategoryTarget.mutateAsync({
        category,
        targetAmount: parseOptionalNumber(value.targetAmount),
      })
      onClose()
    },
  })

  return (
    <Dialog open={Boolean(category)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>יעד חודשי · {category}</DialogTitle>
          <DialogDescription>
            {avg3m > 0
              ? `ממוצע 3 חודשים אחרונים: ${formatCurrency(avg3m, 'ILS')}. השאירו ריק כדי להסיר יעד.`
              : 'הגדירו תקציב חודשי לקטגוריה זו, או השאירו ריק להסרה.'}
          </DialogDescription>
        </DialogHeader>

        <form
          id="cat-target-form"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <form.Field
            name="targetAmount"
            children={(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <FieldLabel htmlFor={field.name}>יעד חודשי (₪)</FieldLabel>
                  <Input
                    id={field.name}
                    dir="ltr"
                    inputMode="decimal"
                    placeholder="למשל 3500"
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
        </form>

        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            ביטול
          </Button>
          <form.Subscribe
            selector={(s) => s.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="cat-target-form"
                disabled={isSubmitting}
              >
                {isSubmitting && <Spinner data-icon="inline-start" />}
                שמירה
              </Button>
            )}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function KpiCard({
  label,
  value,
  tone = 'default',
  footer,
}: {
  label: string
  value: string
  tone?: 'default' | 'positive' | 'negative'
  footer: ReactNode
}) {
  return (
    <Card className="gap-3">
      <CardHeader className="gap-1.5">
        <CardDescription className="truncate" title={label}>
          {label}
        </CardDescription>
        <CardTitle
          className={cn(
            'text-2xl font-semibold tracking-tight tabular-nums',
            tone === 'default' && 'text-foreground',
            tone === 'positive' && 'text-chart-4',
            tone === 'negative' && 'text-destructive',
          )}
        >
          <span dir="ltr" className="inline-block">
            {value}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-muted-foreground">
        {footer}
      </CardContent>
    </Card>
  )
}

function KpiAmount({ children }: { children: string }) {
  return (
    <span
      dir="ltr"
      className="inline-block font-medium text-foreground/80 tabular-nums"
    >
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Main CashFlowView
// ---------------------------------------------------------------------------

export function CashFlowView({
  month,
  onMonthChange,
}: {
  month?: string
  onMonthChange?: (nextMonth: string) => void
} = {}) {
  const [localMonthKey, setLocalMonthKey] = useState(currentMonthKey)
  const monthKey = month ?? localMonthKey
  const setMonthKey = (updater: string | ((prev: string) => string)) => {
    const next = typeof updater === 'function' ? updater(monthKey) : updater
    setLocalMonthKey(next)
    onMonthChange?.(next)
  }
  const [splitOneOff, setSplitOneOff] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [earmarkSheetState, setEarmarkSheetState] = useState<{
    open: boolean
    earmark: CashflowEarmarkDto | null
  }>({ open: false, earmark: null })
  const [targetDialogCat, setTargetDialogCat] = useState<{
    category: string
    target: number | null
    avg3m: number
  } | null>(null)
  const [excludedOpen, setExcludedOpen] = useState(false)

  const { data: cf } = useMonthlyCashFlow(monthKey)
  const setEarmarkOverride = useSetEarmarkMonthOverride()

  const paceStats = useMemo(() => {
    if (!cf) return null
    const tracked = splitOneOff ? cf.spending.total : cf.spending.operating
    const target = cf.spending.target
    const pct = target > 0 ? Math.round((tracked / target) * 100) : 0
    const isOverPace =
      target > 0 && cf.isCurrentMonth && pct > cf.monthProgressPct + 8
    const isOverBudget = target > 0 && tracked > target
    return { tracked, target, pct, isOverPace, isOverBudget }
  }, [cf, splitOneOff])

  if (!cf || !paceStats) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-44 w-full" />
      </div>
    )
  }

  const allocSavings = cf.savings.totalCommittedThisMonth
  const allocRemaining = Math.max(0, cf.net.actualRemaining)
  const allocOneOff = splitOneOff ? cf.spending.oneOff : 0
  const allocBase = Math.max(
    cf.income.actual,
    cf.income.expected,
    cf.spending.operating + allocOneOff + allocSavings,
    1,
  )
  const operatingPct = (cf.spending.operating / allocBase) * 100
  const oneOffPct = (allocOneOff / allocBase) * 100
  const savingsPct = (allocSavings / allocBase) * 100
  const remPct = Math.max(
    0,
    Math.min(
      100 - operatingPct - oneOffPct - savingsPct,
      (allocRemaining / allocBase) * 100,
    ),
  )

  return (
    <div className="flex flex-col gap-6">
      {/* Top Month Navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="חודש קודם"
              onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
            >
              <ChevronRight className="size-4" />
            </Button>
            <span className="min-w-28 text-center text-sm font-semibold">
              {cf.monthLabel}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="חודש הבא"
              onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
          </div>

          {cf.isCurrentMonth && (
            <Badge variant="secondary" className="tabular-nums">
              יום {cf.dayOfMonth} מתוך {cf.daysInMonth} · {cf.monthProgressPct}%
            </Badge>
          )}
          {!cf.isCurrentMonth && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMonthKey(currentMonthKey())}
            >
              חזרה לחודש הנוכחי
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setEarmarkSheetState({ open: true, earmark: null })
            }
          >
            <Plus data-icon="inline-start" />
            ייעוד חדש בעו״ש
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 data-icon="inline-start" />
            הגדרות תזרים
          </Button>
        </div>
      </div>

      {/* 4 Top-Level Buckets */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="הכנסות החודש"
          value={formatCurrency(cf.income.actual, 'ILS')}
          footer={
            <>
              <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span>צפי חודשי:</span>
                <KpiAmount>{formatCurrency(cf.income.expected, 'ILS')}</KpiAmount>
              </span>
              {cf.income.source === 'avg3m' && (
                <span className="whitespace-nowrap">(ממוצע 3 חוד׳)</span>
              )}
            </>
          }
        />

        <KpiCard
          label="הוצאות שוטפות"
          value={formatCurrency(cf.spending.operating, 'ILS')}
          footer={
            cf.spending.oneOff > 0 ? (
              <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span>בנוסף לא־תזרימי:</span>
                <KpiAmount>{formatCurrency(cf.spending.oneOff, 'ILS')}</KpiAmount>
              </span>
            ) : (
              <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span>ממוצע 3 חוד׳:</span>
                <KpiAmount>{formatCurrency(cf.spending.avg3m, 'ILS')}</KpiAmount>
              </span>
            )
          }
        />

        <KpiCard
          label="חיסכון, השקעות וייעודים"
          value={formatCurrency(
            cf.savings.actual + cf.savings.earmarkContributionsThisMonth,
            'ILS',
          )}
          footer={
            <>
              <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span>השקעות</span>
                <KpiAmount>{formatCurrency(cf.savings.actual, 'ILS')}</KpiAmount>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span>מעטפות</span>
                <KpiAmount>
                  {formatCurrency(
                    cf.savings.earmarkContributionsThisMonth,
                    'ILS',
                  )}
                </KpiAmount>
              </span>
            </>
          }
        />

        <KpiCard
          label={cf.isCurrentMonth ? 'נשאר להוציא החודש' : 'יתרה חודשית'}
          value={formatSignedCurrency(
            cf.isCurrentMonth
              ? cf.spending.remainingToSpend
              : cf.net.actualRemaining,
            'ILS',
          )}
          tone={
            (cf.isCurrentMonth
              ? cf.spending.remainingToSpend
              : cf.net.actualRemaining) >= 0
              ? 'positive'
              : 'negative'
          }
          footer={
            cf.isCurrentMonth ? (
              cf.daysInMonth - cf.dayOfMonth + 1 <= 7 ? (
                <span className="whitespace-nowrap">
                  נותרו {cf.daysInMonth - cf.dayOfMonth + 1} ימים לסיום החודש
                </span>
              ) : (
                <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                  <span>ממוצע שבועי שנותר:</span>
                  <KpiAmount>
                    {formatCurrency(
                      Math.max(0, cf.spending.remainingPerWeek),
                      'ILS',
                    )}
                  </KpiAmount>
                </span>
              )
            ) : (
              <span className="whitespace-nowrap">
                שיעור חיסכון: {cf.net.savingsRatePct}% מההכנסות
              </span>
            )
          }
        />
      </div>

      {/* Allocation Bar + Variable Pace Card */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base">חלוקת החודש וקצב הוצאות</CardTitle>
            <CardDescription>
              לפי תאריך עסקה · תשלומים פרוסים חודשית · הוצאות ממומנות ממעטפות
              אינן מנפחות את החודש
            </CardDescription>
          </div>
          {cf.spending.oneOff > 0 && (
            <Button
              variant={splitOneOff ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSplitOneOff((v) => !v)}
            >
              <SlidersHorizontal data-icon="inline-start" />
              {splitOneOff ? 'כולל לא־תזרימיות' : 'הצג לא־תזרימיות'} (
              <span dir="ltr" className="tabular-nums">
                {formatCurrency(cf.spending.oneOff, 'ILS')}
              </span>
              )
            </Button>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {/* Stacked Allocation Bar */}
          <div className="flex flex-col gap-2">
            <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
              {operatingPct > 0 && (
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, operatingPct)}%` }}
                />
              )}
              {oneOffPct > 0 && (
                <div
                  className="h-full bg-rose-500 transition-all"
                  style={{ width: `${Math.min(100, oneOffPct)}%` }}
                />
              )}
              {savingsPct > 0 && (
                <div
                  className="h-full bg-violet-500 transition-all"
                  style={{ width: `${Math.min(100, savingsPct)}%` }}
                />
              )}
              {remPct > 0 && (
                <div
                  className="h-full bg-emerald-500/80 transition-all"
                  style={{ width: `${Math.min(100, remPct)}%` }}
                />
              )}
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-sky-500" />
                הוצאות שוטפות{' '}
                <strong dir="ltr" className="text-foreground tabular-nums">
                  {Math.round(operatingPct)}%
                </strong>
                <span dir="ltr" className="tabular-nums">
                  ({formatCurrency(cf.spending.operating, 'ILS')})
                </span>
              </span>
              {splitOneOff && cf.spending.oneOff > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-rose-500" />
                  לא־תזרימי{' '}
                  <strong dir="ltr" className="text-foreground tabular-nums">
                    {Math.round(oneOffPct)}%
                  </strong>
                  <span dir="ltr" className="tabular-nums">
                    ({formatCurrency(cf.spending.oneOff, 'ILS')})
                  </span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-violet-500" />
                חיסכון מתוכנן וייעודים{' '}
                <strong dir="ltr" className="text-foreground tabular-nums">
                  {Math.round(savingsPct)}%
                </strong>
                <span dir="ltr" className="tabular-nums">
                  ({formatCurrency(allocSavings, 'ILS')})
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-emerald-500" />
                יתרה{' '}
                <strong dir="ltr" className="text-foreground tabular-nums">
                  {Math.round(remPct)}%
                </strong>
                <span dir="ltr" className="tabular-nums">
                  ({formatSignedCurrency(cf.net.actualRemaining, 'ILS')})
                </span>
              </span>
            </div>
          </div>

          <Separator />

          {/* Pace Bar vs Month Progress */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                קצב הוצאות שוטפות מול{' '}
                {cf.spending.targetSource === 'budget'
                  ? 'יעד חודשי'
                  : 'ממוצע 3 חודשים'}
              </span>
              <div className="flex items-center gap-2">
                {paceStats.target > 0 ? (
                  <Badge
                    variant={
                      paceStats.isOverBudget
                        ? 'destructive'
                        : paceStats.isOverPace
                          ? 'outline'
                          : 'secondary'
                    }
                    className="tabular-nums"
                  >
                    {paceStats.pct}% מהיעד
                    {cf.isCurrentMonth && ` · מול ${cf.monthProgressPct}% מהחודש`}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">
                    עדיין אין היסטוריה או יעד להוצאות
                  </span>
                )}
              </div>
            </div>

            {paceStats.target > 0 && (
              <div className="relative h-2.5 w-full rounded-full bg-muted">
                <div
                  className={
                    paceStats.isOverBudget
                      ? 'h-full rounded-full bg-destructive transition-all'
                      : paceStats.isOverPace
                        ? 'h-full rounded-full bg-amber-500 transition-all'
                        : 'h-full rounded-full bg-emerald-500 transition-all'
                  }
                  style={{ width: `${Math.min(100, paceStats.pct)}%` }}
                />
                {cf.isCurrentMonth && (
                  <div
                    className="absolute -top-1 h-4.5 w-0.5 rounded-full bg-foreground"
                    style={{ right: `${cf.monthProgressPct}%` }}
                    title={`היום: ${cf.monthProgressPct}% מהחודש`}
                  />
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-2">
                {cf.spending.targetSource === 'budget' ? (
                  <span>
                    יעד חודשי:{' '}
                    <strong dir="ltr" className="ms-0.5 inline-block text-foreground tabular-nums">
                      {formatCurrency(paceStats.target, 'ILS')}
                    </strong>
                  </span>
                ) : (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span className="cursor-help border-b border-dotted border-muted-foreground/50" />
                      }
                    >
                      ממוצע 3 חודשים:{' '}
                      <strong dir="ltr" className="ms-0.5 inline-block text-foreground tabular-nums">
                        {formatCurrency(paceStats.target, 'ILS')}
                      </strong>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs p-2.5">
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="font-semibold">
                          פירוט הוצאות שוטפות ({cf.spending.avg3mBreakdown.length} חודשים, ללא לא־תזרימיות):
                        </span>
                        {cf.spending.avg3mBreakdown.map((m) => (
                          <div
                            key={m.monthKey}
                            className="flex items-center justify-between gap-4"
                          >
                            <span>{m.monthLabel}</span>
                            <span dir="ltr" className="font-mono tabular-nums">
                              {formatCurrency(m.amount, 'ILS')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </TooltipContent>
                  </Tooltip>
                )}
                {cf.spending.targetSource === 'budget' &&
                  cf.spending.avg3m > 0 && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="cursor-help border-b border-dotted border-muted-foreground/50" />
                        }
                      >
                        · ממוצע 3 חוד׳:{' '}
                        <span dir="ltr" className="ms-0.5 inline-block tabular-nums">
                          {formatCurrency(cf.spending.avg3m, 'ILS')}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs p-2.5">
                        <div className="flex flex-col gap-1 text-xs">
                          <span className="font-semibold">
                            פירוט הוצאות שוטפות ({cf.spending.avg3mBreakdown.length} חודשים):
                          </span>
                          {cf.spending.avg3mBreakdown.map((m) => (
                            <div
                              key={m.monthKey}
                              className="flex items-center justify-between gap-4"
                            >
                              <span>{m.monthLabel}</span>
                              <span dir="ltr" className="font-mono tabular-nums">
                                {formatCurrency(m.amount, 'ILS')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </TooltipContent>
                    </Tooltip>
                  )}
              </div>
              {cf.openInstallments.totalRemainingAhead > 0 && (
                <span>
                  יתרת תשלומים פתוחים קדימה:{' '}
                  <strong dir="ltr" className="text-foreground tabular-nums">
                    {formatCurrency(
                      cf.openInstallments.totalRemainingAhead,
                      'ILS',
                    )}
                  </strong>{' '}
                  ({cf.openInstallments.items.length} עסקאות)
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main 2-Column Workspace: Categories + Forward Cash Floor */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Categories Breakdown */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <CardTitle className="text-base">
                פירוט הוצאות לפי קטגוריה
              </CardTitle>
              <CardDescription>
                לחצו על אייקון היעד כדי להגדיר תקציב חודשי לכל קטגוריה
              </CardDescription>
            </div>
            {cf.spending.uncategorizedCount > 0 && (
              <Link
                to="/transactions"
                search={{
                  category: '__uncategorized__',
                  fromCashflow: monthKey,
                }}
              >
                <Badge variant="outline" className="tabular-nums">
                  {cf.spending.uncategorizedCount} לא מסווגות (
                  {formatCurrency(cf.spending.uncategorizedAmount, 'ILS')})
                </Badge>
              </Link>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-3.5">
            {cf.categories.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                אין הוצאות בחודש זה עדיין.
              </p>
            ) : (
              cf.categories.map((cat) => {
                const refAmount =
                  cat.target ?? (cat.avg3m > 0 ? cat.avg3m : null)
                const hasRef = refAmount !== null && refAmount > 0
                const rawPct = hasRef
                  ? Math.round((cat.amount / refAmount) * 100)
                  : cf.spending.total > 0
                    ? Math.round((cat.amount / cf.spending.total) * 100)
                    : 0
                const barPct = Math.min(100, rawPct)
                const status = !hasRef
                  ? 'neutral'
                  : rawPct > 100
                    ? 'over'
                    : rawPct >= 80 ||
                        (cf.isCurrentMonth && rawPct > cf.monthProgressPct + 10)
                      ? 'warn'
                      : 'good'

                const indicatorColorClass =
                  status === 'over'
                    ? 'bg-destructive'
                    : status === 'warn'
                      ? 'bg-amber-500'
                      : status === 'good'
                        ? 'bg-emerald-500'
                        : 'bg-primary'

                const pctTextClass =
                  status === 'over'
                    ? 'text-xs font-semibold text-destructive tabular-nums'
                    : status === 'warn'
                      ? 'text-xs font-semibold text-amber-500 tabular-nums'
                      : status === 'good'
                        ? 'text-xs font-semibold text-emerald-500 tabular-nums'
                        : 'text-xs font-medium text-muted-foreground tabular-nums'

                return (
                  <div key={cat.category} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Link
                          to="/transactions"
                          search={{
                            category:
                              cat.category === 'ללא קטגוריה'
                                ? '__uncategorized__'
                                : cat.category,
                            fromCashflow: monthKey,
                          }}
                          className="truncate font-medium hover:underline"
                          title="לצפייה ועריכת כל התנועות בקטגוריה זו"
                        >
                          {cat.category}
                        </Link>
                        {cat.oneOffAmount > 0 && (
                          <Badge
                            variant="outline"
                            className="h-5 text-[10.5px]"
                          >
                            לא־תזרימי
                          </Badge>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span dir="ltr" className={pctTextClass}>
                          {rawPct}%
                        </span>
                        <span
                          dir="ltr"
                          className={
                            status === 'over'
                              ? 'font-semibold text-destructive tabular-nums'
                              : 'font-semibold text-foreground tabular-nums'
                          }
                        >
                          {formatCurrency(cat.amount, 'ILS')}
                        </span>
                        {cat.target !== null ? (
                          <span
                            dir="ltr"
                            className="text-xs text-muted-foreground tabular-nums"
                          >
                            / {formatCurrency(cat.target, 'ILS')}
                          </span>
                        ) : cat.avg3m > 0 ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span className="cursor-help border-b border-dotted border-muted-foreground/50 text-xs text-muted-foreground" />
                              }
                            >
                              (ממוצע{' '}
                              <span dir="ltr" className="ms-0.5 inline-block tabular-nums">
                                {formatCurrency(cat.avg3m, 'ILS')}
                              </span>
                              )
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-xs p-2.5">
                              <div className="flex flex-col gap-1 text-xs">
                                <span className="font-semibold">
                                  פירוט ממוצע ({cat.avg3mBreakdown.length} חודשים, ללא חד־פעמיות):
                                </span>
                                {cat.avg3mBreakdown.map((m) => (
                                  <div
                                    key={m.monthKey}
                                    className="flex items-center justify-between gap-4"
                                  >
                                    <span>{m.monthLabel}</span>
                                    <span dir="ltr" className="font-mono tabular-nums">
                                      {formatCurrency(m.amount, 'ILS')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-6"
                          title="הגדרת יעד לקטגוריה"
                          onClick={() =>
                            setTargetDialogCat({
                              category: cat.category,
                              target: cat.target,
                              avg3m: cat.avg3m,
                            })
                          }
                        >
                          <Target className="size-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full transition-all ${indicatorColorClass}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                )
              })
            )}
          </CardContent>
        </Card>

        {/* Forward Cash & Cash Floor */}
        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <CardTitle className="text-base">
                עו״ש קדימה ורצפת מזומן
              </CardTitle>
              <CardDescription>
                עד המשכורת הבאה ({formatShortDate(cf.forwardCash.nextSalaryDate)})
              </CardDescription>
            </div>
            <Badge
              variant={
                cf.forwardCash.freeAboveFloor >= 0 ? 'secondary' : 'destructive'
              }
            >
              {cf.forwardCash.freeAboveFloor >= 0 ? 'מעל הרצפה' : 'מתחת לרצפה'}
            </Badge>
          </CardHeader>

          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">יתרת עו״ש בבנק</span>
                <span dir="ltr" className="font-semibold tabular-nums">
                  {formatCurrency(cf.forwardCash.checkingBalance, 'ILS')}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-muted-foreground">
                    חיובי אשראי קרובים ידועים
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {cf.forwardCash.upcomingCardDebitsSource === 'future_debits'
                      ? 'מתוך חיובים עתידיים מהכרטיס'
                      : cf.forwardCash.upcomingCardDebitsSource ===
                          'open_card_balance'
                        ? 'מתוך יתרות כרטיסים פתוחות'
                        : 'אין חיובי אשראי פתוחים'}
                  </span>
                </div>
                <span
                  dir="ltr"
                  className="font-medium text-destructive tabular-nums"
                >
                  -{formatCurrency(cf.forwardCash.upcomingCardDebitsTotal, 'ILS')}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">רצפת חירום שמורה</span>
                <span
                  dir="ltr"
                  className="font-medium text-muted-foreground tabular-nums"
                >
                  -{formatCurrency(cf.forwardCash.emergencyFloor, 'ILS')}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  שמור לייעודים בעו״ש (מעטפות)
                </span>
                <span
                  dir="ltr"
                  className="font-medium text-chart-2 tabular-nums"
                >
                  -{formatCurrency(cf.forwardCash.lockedEarmarks, 'ILS')}
                </span>
              </div>

              <Separator className="my-1" />

              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>פנוי באמת מעל הרצפה</span>
                <span
                  dir="ltr"
                  className={
                    cf.forwardCash.freeAboveFloor >= 0
                      ? 'text-base text-chart-4 tabular-nums'
                      : 'text-base text-destructive tabular-nums'
                  }
                >
                  {formatSignedCurrency(cf.forwardCash.freeAboveFloor, 'ILS')}
                </span>
              </div>
            </div>

            {cf.forwardCash.upcomingDebits.length > 0 && (
              <div className="mt-2 flex flex-col gap-1.5 border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">
                  חיובי אשראי קרובים
                </span>
                {cf.forwardCash.upcomingDebits.map((debit, idx) => (
                  <div
                    key={`${debit.provider}-${debit.chargeDate ?? idx}`}
                    className="flex items-center justify-between rounded-md bg-muted/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-medium">
                      {formatProvider(debit.provider)}
                      {debit.chargeDate && (
                        <span
                          dir="ltr"
                          className="ms-2 font-mono text-muted-foreground"
                        >
                          {formatShortDate(debit.chargeDate)}
                        </span>
                      )}
                    </span>
                    <span
                      dir="ltr"
                      className="font-semibold text-destructive tabular-nums"
                    >
                      -{formatCurrency(debit.amount, debit.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Checking Earmarks (Sinking Funds) */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <PiggyBank className="size-4 text-chart-2" />
              ייעודים בעו״ש (מעטפות)
            </CardTitle>
            <CardDescription>
              כסף שנשאר פיזית בעו״ש אבל יורד מהתזרים החודשי ומיועד למטרות
              והוצאות גדולות (חופשה, ביטוח שנתי)
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setEarmarkSheetState({ open: true, earmark: null })
            }
          >
            <Plus data-icon="inline-start" />
            הוספת ייעוד
          </Button>
        </CardHeader>

        <CardContent>
          {cf.earmarks.items.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              <p>
                עדיין לא הוגדרו ייעודים בעו״ש. לדוגמה: חיסכון של ₪30,000 לחופשה
                בעוד שנה (₪2,500 בחודש) ירד אוטומטית מהפנוי בתזרים ויישמר צבוע
                בעו״ש.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setEarmarkSheetState({ open: true, earmark: null })
                }
              >
                <Plus data-icon="inline-start" />
                יצירת ייעוד ראשון
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {cf.earmarks.items.map((earmark) => {
                const progressPct =
                  earmark.targetAmount && earmark.targetAmount > 0
                    ? Math.min(
                        100,
                        Math.max(
                          0,
                          Math.round(
                            (earmark.accruedBalance / earmark.targetAmount) *
                              100,
                          ),
                        ),
                      )
                    : null
                const isPausedThisMonth = earmark.thisMonthContribution === 0

                return (
                  <div
                    key={earmark.id}
                    className="flex flex-col gap-3 rounded-xl border p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-semibold text-foreground">
                          {earmark.name}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          הפרשה החודש:{' '}
                          <strong dir="ltr" className="tabular-nums">
                            {formatCurrency(
                              earmark.thisMonthContribution,
                              'ILS',
                            )}
                          </strong>
                          {earmark.isOverriddenThisMonth && ' (מותאם לחודש זה)'}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setEarmarkSheetState({ open: true, earmark })
                        }
                      >
                        עריכה
                      </Button>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        dir="ltr"
                        className="text-xl font-semibold text-chart-2 tabular-nums"
                      >
                        {formatCurrency(earmark.accruedBalance, 'ILS')}
                      </span>
                      {earmark.targetAmount !== null && (
                        <span
                          dir="ltr"
                          className="text-xs text-muted-foreground tabular-nums"
                        >
                          מתוך {formatCurrency(earmark.targetAmount, 'ILS')}
                        </span>
                      )}
                    </div>

                    {progressPct !== null && (
                      <Progress value={progressPct} className="h-1.5" />
                    )}

                    <div className="flex items-center justify-between gap-2 border-t pt-2.5 text-xs">
                      <span className="text-muted-foreground">
                        {earmark.spentThisMonth > 0
                          ? `שוחרר החודש: ${formatCurrency(earmark.spentThisMonth, 'ILS')}`
                          : earmark.targetDate
                            ? `יעד: ${earmark.targetDate}`
                            : `החל מ־${earmark.startMonth}`}
                      </span>

                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={setEarmarkOverride.isPending}
                        onClick={() => {
                          void setEarmarkOverride.mutateAsync({
                            earmarkId: earmark.id,
                            monthKey,
                            amount: isPausedThisMonth ? null : 0,
                          })
                        }}
                      >
                        {isPausedThisMonth ? (
                          <>
                            <Play className="size-3" data-icon="inline-start" />
                            חדש החודש
                          </>
                        ) : (
                          <>
                            <Pause className="size-3" data-icon="inline-start" />
                            השהה החודש
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Excluded / Neutral Transparency Strip */}
      {cf.excluded.count > 0 && (
        <Collapsible open={excludedOpen} onOpenChange={setExcludedOpen}>
          <Card className="bg-muted/30">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-foreground">
                    לא נספר בהוצאות (למניעת ספירה כפולה):
                  </span>
                  {cf.excluded.cardSettlementsTotal > 0 && (
                    <span className="text-muted-foreground">
                      סליקת אשראי בעו״ש:{' '}
                      <strong dir="ltr" className="text-foreground tabular-nums">
                        {formatCurrency(cf.excluded.cardSettlementsTotal, 'ILS')}
                      </strong>
                    </span>
                  )}
                  {cf.excluded.internalTransfersTotal > 0 && (
                    <span className="text-muted-foreground">
                      העברות פנימיות:{' '}
                      <strong dir="ltr" className="text-foreground tabular-nums">
                        {formatCurrency(
                          cf.excluded.internalTransfersTotal,
                          'ILS',
                        )}
                      </strong>
                    </span>
                  )}
                  {cf.excluded.otherExcludedTotal > 0 && (
                    <span className="text-muted-foreground">
                      מוחרג אחר:{' '}
                      <strong dir="ltr" className="text-foreground tabular-nums">
                        {formatCurrency(cf.excluded.otherExcludedTotal, 'ILS')}
                      </strong>
                    </span>
                  )}
                </div>

                <CollapsibleTrigger
                  render={<Button variant="ghost" size="sm" className="h-7 text-xs" />}
                >
                  {excludedOpen
                    ? 'הסתר פירוט'
                    : `הצג ${cf.excluded.count} תנועות`}
                </CollapsibleTrigger>
              </div>

              <CollapsibleContent className="mt-3 flex flex-col divide-y border-t pt-2">
                {cf.excluded.items.slice(0, 12).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        dir="ltr"
                        className="shrink-0 font-mono text-muted-foreground tabular-nums"
                      >
                        {formatShortDate(item.date)}
                      </span>
                      <span className="truncate font-medium">
                        {item.description}
                      </span>
                      <Badge variant="outline" className="h-5 text-[10px]">
                        {item.category}
                      </Badge>
                    </div>
                    <span dir="ltr" className="shrink-0 font-mono tabular-nums">
                      {formatSignedCurrency(item.amount, 'ILS')}
                    </span>
                  </div>
                ))}
              </CollapsibleContent>
            </CardContent>
          </Card>
        </Collapsible>
      )}

      {/* Sheets & Dialogs */}
      {settingsOpen && (
        <CashflowSettingsSheet
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          settings={cf.settings}
        />
      )}

      {earmarkSheetState.open && (
        <EarmarkSheet
          open={earmarkSheetState.open}
          onOpenChange={(open) =>
            setEarmarkSheetState((prev) => ({ ...prev, open }))
          }
          earmark={earmarkSheetState.earmark}
          defaultStartMonth={monthKey}
        />
      )}

      {targetDialogCat && (
        <CategoryTargetDialog
          category={targetDialogCat.category}
          currentTarget={targetDialogCat.target}
          avg3m={targetDialogCat.avg3m}
          onClose={() => setTargetDialogCat(null)}
        />
      )}
    </div>
  )
}
