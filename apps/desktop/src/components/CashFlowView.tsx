import { PageToolbar } from '~/components/PageToolbar'
import { CardDiscrepancyAlert } from './CardDiscrepancyAlert'
import { Disclosure } from './Disclosure'
import { MonthlyReviewDialog } from './MonthlyReviewDialog'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from 'cn'
import { useForm } from '@tanstack/react-form'
import { isCardAccount } from '@tuck/shared'
import { Link } from '@tanstack/react-router'
import {
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  Pause,
  Play,
  Plus,
  Settings2,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react'
import { z } from 'zod'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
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
  formatCurrency,
  formatWholeCurrency,
  formatProvider,
  formatShortDate,
  formatSignedCurrency,
} from '~/lib/format'
import {
  useAccounts,
  useDeleteCashflowEarmark,
  useMonthlyCashFlow,
  useSetCategoryTarget,
  useSetEarmarkMonthOverride,
  useUpdateCashflowSettings,
  useUpsertCashflowEarmark,
} from '~/lib/trpc'
import type {
  CashflowCategoryBreakdownDto,
  CashflowEarmarkDto,
  CashflowSettingsDto,
} from '@tuck/backend'

function currentMonthKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .slice(0, 7)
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
  expectedSalaryDay: z.string().refine((v) => {
    const n = Number(v)
    return Number.isInteger(n) && n >= 1 && n <= 31
  }, 'יום בחודש בין 1 ל־31'),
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
          <SheetTitle>הגדרות תזרים</SheetTitle>
          <SheetDescription>
            ללא יעד או צפי הכנסה נשתמש בנתונים מחודשים קודמים.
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
                      סכום חירום בעו״ש (₪)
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
                      placeholder="לפי החודשים הקודמים"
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
                      placeholder="לפי החודשים הקודמים"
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
                      placeholder="ללא הפרשה"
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
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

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
          <SheetTitle>{earmark ? 'עריכת מעטפה' : 'מעטפה חדשה'}</SheetTitle>
          <SheetDescription>
            הכסף נשאר בעו״ש ויופחת מהסכום הפנוי בכל חודש.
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
                {earmark ? 'שמירת שינויים' : 'יצירת מעטפה'}
              </Button>
            )}
          />
          {earmark && (
            <Button
              type="button"
              variant="ghost"
              className="w-full text-destructive hover:text-destructive"
              disabled={deleteEarmark.isPending}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 data-icon="inline-start" />
              מחיקת מעטפה
            </Button>
          )}
        </SheetFooter>
      </SheetContent>

      {earmark && (
        <AlertDialog
          open={confirmDeleteOpen}
          onOpenChange={setConfirmDeleteOpen}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                מחיקת מעטפה ״{earmark.name}״?
              </AlertDialogTitle>
              <AlertDialogDescription>
                המעטפה תימחק והסכום שנצבר בה ישתחרר חזרה לעו״ש הפנוי. תנועות
                ששויכו אליה יישארו ביומן התנועות ללא שיוך.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ביטול</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={deleteEarmark.isPending}
                onClick={async () => {
                  await deleteEarmark.mutateAsync(earmark.id)
                  setConfirmDeleteOpen(false)
                  onOpenChange(false)
                }}
              >
                {deleteEarmark.isPending && <Spinner data-icon="inline-start" />}
                מחיקת מעטפה
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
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

function AmountRow({ label, amount }: { label: ReactNode; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <bdi dir="ltr">{formatCurrency(amount)}</bdi>
    </div>
  )
}

function categorySpendingMinor(cat: CashflowCategoryBreakdownDto) {
  return Math.max(
    0,
    Math.round(cat.amount * 100) - Math.round(cat.oneOffAmount * 100),
  )
}

function categoryGap(delta: number, hasTarget: boolean, reference: number) {
  if (!hasTarget && reference === 0) return 'אין ממוצע להשוואה'
  if (delta === 0) return hasTarget ? 'בדיוק ביעד' : 'כמו הממוצע'
  const difference = (
    <bdi dir="ltr">
      {Math.abs(delta) < 100
        ? formatCurrency(Math.abs(delta) / 100)
        : formatWholeCurrency(Math.abs(delta) / 100)}
    </bdi>
  )
  if (hasTarget) {
    return delta > 0 ? (
      <>חריגה של {difference}</>
    ) : (
      <>נותרו {difference} מהיעד</>
    )
  }
  return (
    <>
      {difference} {delta > 0 ? 'מעל הממוצע' : 'מתחת לממוצע'}
    </>
  )
}

function CategoryComparison({ cat }: { cat: CashflowCategoryBreakdownDto }) {
  const amountMinor = categorySpendingMinor(cat)
  const hasTarget = cat.target !== null
  const reference = cat.target ?? cat.avg3m
  const referenceMinor = Math.round(reference * 100)
  const delta = amountMinor - referenceMinor
  const percent =
    referenceMinor > 0 ? (amountMinor / referenceMinor) * 100 : null
  const comparison = hasTarget ? 'יעד' : 'ממוצע'
  const above = delta > 0 && (hasTarget || reference > 0)
  const label =
    percent === null ? undefined : Math.round(percent) + '% מה' + comparison

  return (
    <>
      {percent !== null && (
        <div
          className="col-span-full row-start-2 grid grid-cols-[2fr_1fr] items-center @2xl/page:col-span-1 @2xl/page:col-start-2 @2xl/page:row-start-1"
          title={label}
        >
          {/* First two thirds show 0–100%. The last third shows up to 50% over. */}
          <div className="relative">
            <Progress
              className="[&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-track]]:rounded-e-none [&_[data-slot=progress-track]]:bg-muted-foreground/20 [&_[data-slot=progress-indicator]]:bg-chart-3"
              aria-label={cat.category + ' · ' + comparison}
              aria-valuetext={label}
              value={Math.min(100, percent)}
            />
            <span
              aria-hidden
              className="absolute -inset-y-1 end-0 z-10 w-px bg-foreground/70"
            />
          </div>
          {above && (
            <div className="relative" aria-hidden>
              <div
                className={cn(
                  'h-2 min-w-0.5 rounded-e-full',
                  hasTarget ? 'bg-destructive' : 'bg-amber-500',
                )}
                style={{ width: Math.min(100, (percent - 100) * 2) + '%' }}
              />
              {percent > 150 && (
                <ChevronLeft className="absolute -end-2.5 top-1/2 size-3 -translate-y-1/2" />
              )}
            </div>
          )}
        </div>
      )}
      <div className="col-start-2 row-start-1 flex flex-col items-end gap-0.5 @2xl/page:col-start-3">
        <bdi className="text-base font-semibold" dir="ltr">
          {formatWholeCurrency(amountMinor / 100)}
        </bdi>
        <span
          className={cn(
            'text-xs text-muted-foreground',
            above &&
              (hasTarget
                ? 'font-medium text-destructive'
                : 'font-medium text-amber-700 dark:text-amber-400'),
          )}
        >
          {categoryGap(delta, hasTarget, reference)}
        </span>
      </div>
    </>
  )
}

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
  const { data: cf, isError: flowError } = useMonthlyCashFlow(monthKey)
  const setEarmarkOverride = useSetEarmarkMonthOverride()
  const [expanded, setExpanded] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const { data: accounts, isError: accountError } = useAccounts()
  if (flowError || accountError) return <p role="alert">טעינת התזרים נכשלה</p>
  const checking = accounts?.filter(
    (a) => !isCardAccount(a) && !a.savingsAccount && a.accountKind !== 'savings',
  )
  const hasChecking = checking?.some((a) => a.balance !== undefined)
  if (!cf || !accounts) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 @2xl/page:grid-cols-2">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-44 w-full" />
      </div>
    )
  }

  if (
    accounts.length === 0 &&
    cf.categories.length === 0 &&
    cf.income.actual === 0 &&
    cf.spending.total === 0
  ) {
    return (
      <Card>
        <CardContent>
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Wallet />
              </EmptyMedia>
              <EmptyTitle>עוד אין נתוני תזרים</EmptyTitle>
              <EmptyDescription>
                חברו חשבון בנק או כרטיס אשראי כדי לעקוב אחרי הכנסות, הוצאות
                ויתרה חופשית.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button nativeButton={false} render={<Link to="/sources" />}>
                להגדרת מקורות נתונים
              </Button>
            </EmptyContent>
          </Empty>
        </CardContent>
      </Card>
    )
  }

  const cash = cf.forwardCash
  const remaining = cf.isPastMonth
    ? cf.net.actualRemaining
    : cf.spending.remainingToSpend
  const pace =
    cf.spending.target > 0
      ? Math.round((cf.spending.operating / cf.spending.target) * 100)
      : null
  const visibleCategories = expanded
    ? cf.categories
    : cf.categories.filter(
        (c, i) =>
          i < 5 ||
          (c.target !== null &&
            categorySpendingMinor(c) > Math.round(c.target * 100)) ||
          c.category === 'ללא קטגוריה',
      )
  const baseline = cf.spending.targetSource === 'budget' ? 'יעד' : 'ממוצע'

  return (
    <div className="flex flex-col gap-6">
      <PageToolbar
        context={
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
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => setReviewOpen(true)}
        >
          <FileBarChart2 data-icon="inline-start" />
          סיכום חודש
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 data-icon="inline-start" />
          הגדרות תזרים
        </Button>
      </PageToolbar>

      {cf.untranslatedCurrencies.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          סכומים חלקיים · חסר שער המרה עבור{' '}
          {cf.untranslatedCurrencies.join(', ')}
        </p>
      )}
      <CardDiscrepancyAlert month={monthKey} />
      {!accounts.length && (
        <Link to="/sources" className="text-sm underline">
          הוסיפו מקור כדי לראות הכנסות והוצאות
        </Link>
      )}
      <div
        className={cn(
          'grid overflow-hidden rounded-xl border bg-card',
          cf.isCurrentMonth && '@2xl/page:grid-cols-2',
        )}
      >
        <section className="flex min-w-0 flex-col gap-2 p-5">
          <h2 className="text-sm text-muted-foreground">
            {cf.isPastMonth
              ? 'יתרה חודשית'
              : cf.isCurrentMonth
                ? 'נותר להוצאות לפי הצפי'
                : 'יתרה צפויה'}
          </h2>
          <bdi
            dir="ltr"
            className={cn(
              'w-fit text-3xl font-semibold tracking-tight',
              remaining < 0 && 'text-destructive',
            )}
          >
            {formatWholeCurrency(accounts.length ? remaining : undefined)}
          </bdi>
          {cf.isCurrentMonth &&
            remaining > 0 &&
            cf.daysInMonth - cf.dayOfMonth >= 7 && (
              <p className="text-sm text-muted-foreground">
                <bdi dir="ltr">
                  {formatWholeCurrency(cf.spending.remainingPerWeek)}
                </bdi>{' '}
                לשבוע
              </p>
            )}
          <Disclosure compact title="חישוב היתרה">
            <AmountRow
              label={cf.isPastMonth ? 'הכנסות בפועל' : 'הכנסות צפויות'}
              amount={cf.isPastMonth ? cf.income.actual : cf.income.expected}
            />
            <AmountRow label="הוצאות שוטפות" amount={cf.spending.operating} />
            <AmountRow
              label="חיסכון מתוכנן ומעטפות"
              amount={cf.savings.totalCommittedThisMonth}
            />
            <AmountRow label="יתרה" amount={remaining} />
            <Separator />
            {!cf.isPastMonth && (
              <AmountRow label="הכנסות בפועל" amount={cf.income.actual} />
            )}
            {!cf.isPastMonth && (
              <p>
                הצפי מבוסס על{' '}
                {cf.income.source === 'override'
                  ? 'הסכום שהגדרתם'
                  : cf.income.source === 'actual'
                    ? 'ההכנסות שנרשמו'
                    : cf.income.possiblePayerChange
                      ? 'ההפקדות מהמקור החדש והכנסות קבועות נוספות. זוהה שינוי אפשרי במקור ההכנסה'
                      : 'ההכנסות שהתקבלו והפקדות חוזרות שצפויות בהמשך החודש'}
                .
              </p>
            )}
            <AmountRow label="חיסכון מתוכנן" amount={cf.savings.planned} />
            <AmountRow
              label="מעטפות"
              amount={cf.savings.earmarkContributionsThisMonth}
            />
            <AmountRow
              label="חיסכון והשקעות בפועל (בנפרד)"
              amount={cf.savings.actual}
            />
            <p className="text-muted-foreground">
              ההוצאות נרשמות לפי תאריך העסקה. תשלומים נפרסים לפי חודש. הוצאות
              ממעטפות אינן מופחתות שוב.
            </p>
          </Disclosure>
        </section>
        {cf.isCurrentMonth && (
          <section className="flex min-w-0 flex-col gap-2 border-t bg-muted/35 p-5 @2xl/page:border-t-0 @2xl/page:border-s">
            <h2 className="text-sm text-muted-foreground">
              יתרה מעל סכום החירום
            </h2>
            <bdi
              dir="ltr"
              className={cn(
                'w-fit text-2xl font-semibold',
                hasChecking && cash.freeAboveFloor < 0 && 'text-destructive',
              )}
            >
              {formatWholeCurrency(
                hasChecking ? cash.freeAboveFloor : undefined,
              )}
            </bdi>
            <p className="text-sm text-muted-foreground">
              {!hasChecking
                ? 'חסרה יתרת עו״ש'
                : checking?.some((a) => a.balance === undefined)
                  ? 'חלק מיתרות העו״ש חסרות'
                  : 'אחרי חיובי אשראי ידועים ומעטפות'}
            </p>
            <Disclosure compact title="פירוט החיובים">
              {hasChecking && (
                <AmountRow label="יתרת עו״ש" amount={cash.checkingBalance} />
              )}
              <AmountRow
                label="חיובי אשראי ידועים"
                amount={-cash.upcomingCardDebitsTotal}
              />
              <AmountRow label="סכום חירום" amount={-cash.emergencyFloor} />
              <AmountRow label="שמור במעטפות" amount={-cash.lockedEarmarks} />
              {cash.upcomingDebits.map((d, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <span>
                    {formatProvider(d.provider)} ·{' '}
                    {d.source === 'open_card_balance'
                      ? 'לפי יתרת הכרטיס'
                      : d.chargeDate
                        ? formatShortDate(d.chargeDate)
                        : 'ללא תאריך'}
                  </span>
                  <bdi dir="ltr">{formatCurrency(-d.amount, d.currency)}</bdi>
                </div>
              ))}
              <span className="text-muted-foreground">
                משכורת צפויה ב־{formatShortDate(cash.nextSalaryDate)}
              </span>
            </Disclosure>
          </section>
        )}
      </div>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">קצב ההוצאות</h2>
          <span className="text-sm text-muted-foreground">
            {pace === null ? (
              'אין עדיין יעד או ממוצע'
            ) : (
              <>
                {pace}% מה{baseline} ·{' '}
                <bdi dir="ltr">{formatWholeCurrency(cf.spending.target)}</bdi>
                {cf.isCurrentMonth && (
                  <> · עברו {cf.monthProgressPct}% מהחודש</>
                )}
              </>
            )}
          </span>
        </div>
        {pace !== null && (
          <div className="relative">
            <Progress
              className="[&_[data-slot=progress-indicator]]:bg-chart-3"
              aria-label="קצב הוצאות שוטפות"
              value={Math.min(100, pace)}
            />
            {cf.isCurrentMonth && (
              <span
                className="absolute -top-1 h-3 w-0.5 bg-foreground"
                style={{ insetInlineStart: cf.monthProgressPct + '%' }}
              />
            )}
          </div>
        )}
        {cf.spending.avg3mBreakdown.length > 0 && (
          <Disclosure compact title="חודשים קודמים">
            {cf.spending.avg3mBreakdown.map((m) => (
              <AmountRow
                key={m.monthKey}
                label={m.monthLabel}
                amount={m.amount}
              />
            ))}
            <AmountRow label="ממוצע" amount={cf.spending.avg3m} />
          </Disclosure>
        )}
        {cf.spending.oneOff > 0 && (
          <Disclosure
            compact
            title={
              <>
                הוצאות חד־פעמיות ·{' '}
                <bdi dir="ltr">{formatWholeCurrency(cf.spending.oneOff)}</bdi>
              </>
            }
          >
            {cf.categories
              .filter((c) => c.oneOffAmount > 0)
              .map((c) => (
                <AmountRow
                  key={c.category}
                  label={c.category}
                  amount={c.oneOffAmount}
                />
              ))}
            <AmountRow label="סה״כ כולל חד־פעמיות" amount={cf.spending.total} />
          </Disclosure>
        )}
        {cf.openInstallments.items.length > 0 && (
          <Disclosure
            compact
            title={
              <>
                תשלומים עתידיים ·{' '}
                <bdi dir="ltr">
                  {formatWholeCurrency(cf.openInstallments.totalRemainingAhead)}
                </bdi>
              </>
            }
          >
            {cf.openInstallments.items.map((i) => (
              <AmountRow
                key={i.id}
                label={i.description}
                amount={i.remainingTotal}
              />
            ))}
          </Disclosure>
        )}
      </section>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">הוצאות לפי קטגוריה</h2>
            {(() => {
              const budgeted = cf.categories.filter(
                (c) => c.target !== null && c.target > 0,
              )
              if (budgeted.length === 0) return null
              const overCount = budgeted.filter(
                (c) => c.amount > c.target!,
              ).length
              return (
                <Badge
                  variant={overCount > 0 ? 'outline' : 'secondary'}
                  className={cn(
                    'gap-1 text-[11px] tabular-nums',
                    overCount > 0 &&
                      'border-destructive/40 bg-destructive/10 text-destructive',
                  )}
                >
                  <Target className="size-3" />
                  <span>
                    {budgeted.length} תקציבים
                    {overCount > 0 ? ` · ${overCount} בחריגה` : ''}
                  </span>
                </Badge>
              )
            })()}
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
                {cf.spending.uncategorizedCount} ללא קטגוריה
              </Badge>
            </Link>
          )}
        </div>
        <div className="divide-y">
          {!cf.categories.length && (
            <p className="text-sm text-muted-foreground">אין הוצאות בחודש זה</p>
          )}
          {visibleCategories.map((cat) => {
            const reference = cat.target ?? cat.avg3m
            return (
              <div
                key={cat.category}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-3 py-3 text-sm @2xl/page:grid-cols-[11rem_minmax(0,1fr)_10rem_auto] @2xl/page:gap-x-4"
              >
                <Link
                  className="min-w-0 wrap-anywhere font-medium hover:underline"
                  to="/transactions"
                  search={{
                    category:
                      cat.category === 'ללא קטגוריה'
                        ? '__uncategorized__'
                        : cat.category,
                    fromCashflow: monthKey,
                  }}
                >
                  {cat.category}
                  {(cat.target !== null || reference > 0) && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground">
                      <span>
                        {cat.target !== null ? 'יעד' : 'ממוצע'}{' '}
                        <bdi dir="ltr">{formatWholeCurrency(reference)}</bdi>
                      </span>
                      {cat.target !== null &&
                        cat.target > 0 &&
                        (() => {
                          const pct = Math.round(
                            (cat.amount / cat.target) * 100,
                          )
                          if (cat.amount > cat.target) {
                            return (
                              <Badge
                                variant="outline"
                                className="h-4 border-destructive/40 bg-destructive/10 px-1.5 text-[10px] text-destructive"
                              >
                                חריגה ({pct}%)
                              </Badge>
                            )
                          }
                          if (
                            cf.isCurrentMonth &&
                            pct >= 50 &&
                            pct >= cf.monthProgressPct + 15
                          ) {
                            return (
                              <Badge
                                variant="outline"
                                className="h-4 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300"
                              >
                                מעל הקצב ({pct}%)
                              </Badge>
                            )
                          }
                          return null
                        })()}
                    </span>
                  )}
                  {cat.oneOffAmount > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      חד־פעמי נוסף ·{' '}
                      <bdi dir="ltr">
                        {formatWholeCurrency(cat.oneOffAmount)}
                      </bdi>
                    </span>
                  )}
                </Link>
                <CategoryComparison cat={cat} />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="col-start-3 row-start-1 text-muted-foreground @2xl/page:col-start-4"
                  aria-label={'יעד חודשי · ' + cat.category}
                  title="הגדרת יעד"
                  onClick={() =>
                    setTargetDialogCat({
                      category: cat.category,
                      target: cat.target,
                      avg3m: cat.avg3m,
                    })
                  }
                >
                  <Target />
                </Button>
              </div>
            )
          })}
        </div>
        {(expanded || visibleCategories.length < cf.categories.length) && (
          <Button
            className="self-start"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? 'הצגה מצומצמת'
              : 'כל הקטגוריות (' + cf.categories.length + ')'}
          </Button>
        )}
      </section>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">מעטפות</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEarmarkSheetState({ open: true, earmark: null })}
          >
            <Plus data-icon="inline-start" />
            הוספת מעטפה
          </Button>
        </div>
        {!cf.earmarks.items.length && (
          <p className="text-sm text-muted-foreground">
            אפשר לשמור כסף בעו״ש להוצאה עתידית.
          </p>
        )}
        <div className="divide-y">
          {cf.earmarks.items.map((earmark) => {
            const progressPct =
              earmark.targetAmount && earmark.targetAmount > 0
                ? Math.min(
                    100,
                    Math.max(
                      0,
                      Math.round(
                        (earmark.accruedBalance / earmark.targetAmount) * 100,
                      ),
                    ),
                  )
                : null
            const isPausedThisMonth =
              earmark.isOverriddenThisMonth &&
              earmark.thisMonthContribution === 0

            return (
              <Disclosure
                key={earmark.id}
                title={
                  <span className="flex flex-col gap-2 py-1">
                    <span className="flex flex-wrap justify-between gap-2">
                      <span>
                        {earmark.name}
                        {isPausedThisMonth && ' · מושהית'}
                      </span>
                      <span>
                        <bdi dir="ltr">
                          {formatWholeCurrency(earmark.accruedBalance)}
                        </bdi>
                        {earmark.targetAmount !== null && (
                          <>
                            {' '}
                            מתוך{' '}
                            <bdi dir="ltr">
                              {formatWholeCurrency(earmark.targetAmount)}
                            </bdi>
                          </>
                        )}
                      </span>
                    </span>
                    {progressPct !== null && (
                      <Progress
                        className="[&_[data-slot=progress-indicator]]:bg-chart-3"
                        value={progressPct}
                        aria-label={earmark.name}
                      />
                    )}
                  </span>
                }
              >
                <AmountRow
                  label="הפרשה החודש"
                  amount={earmark.thisMonthContribution}
                />
                <AmountRow
                  label="שימוש החודש"
                  amount={earmark.spentThisMonth}
                />
                {earmark.targetDate && <span>יעד · {earmark.targetDate}</span>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEarmarkSheetState({ open: true, earmark })
                    }
                  >
                    עריכה
                  </Button>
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
                        חידוש ההפרשה
                      </>
                    ) : (
                      <>
                        <Pause className="size-3" data-icon="inline-start" />
                        השהיה לחודש זה
                      </>
                    )}
                  </Button>
                </div>
              </Disclosure>
            )
          })}
        </div>
      </section>
      {cf.excluded.count > 0 && (
        <Disclosure
          compact
          title={
            'העברות וחיובי אשראי · ' + cf.excluded.count + ' תנועות שלא נספרו'
          }
        >
          <AmountRow
            label="חיובי אשראי בעו״ש"
            amount={cf.excluded.cardSettlementsTotal}
          />
          <AmountRow
            label="העברות פנימיות"
            amount={cf.excluded.internalTransfersTotal}
          />
          <AmountRow
            label="החרגות נוספות"
            amount={cf.excluded.otherExcludedTotal}
          />

          {cf.excluded.items.map((item) => (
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
                <span className="truncate font-medium">{item.description}</span>
                <Badge variant="outline" className="h-5 text-[10px]">
                  {item.category}
                </Badge>
              </div>
              <span dir="ltr" className="shrink-0 font-mono tabular-nums">
                {formatSignedCurrency(item.amount, 'ILS')}
              </span>
            </div>
          ))}
        </Disclosure>
      )}

      {/* Sheets & Dialogs */}
      {reviewOpen && (
        <MonthlyReviewDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          cf={cf}
        />
      )}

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
