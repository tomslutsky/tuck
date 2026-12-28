import { useMemo } from 'react'
import { CANONICAL_CATEGORIES } from '@famfin/shared'
import { useForm } from '@tanstack/react-form'
import { cn } from 'cn'
import { z } from 'zod'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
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
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { Textarea } from '~/components/ui/textarea'
import {
  formatProvider,
  formatShortDate,
  formatSignedCurrency,
} from '~/lib/format'
import {
  useCashflowEarmarks,
  useUpdateTransactionHousehold,
} from '~/lib/trpc'
import type { AutoCategorySource } from '@famfin/shared'

export interface LedgerTransaction {
  id: string
  provider: string
  accountNumber: string
  type: 'normal' | 'installments'
  date: string
  processedDate: string
  originalAmount: number
  originalCurrency: string
  chargedAmount: number
  chargedCurrency?: string
  description: string
  memo?: string
  status: 'completed' | 'pending'
  installments?: { number: number; total: number }
  providerCategory?: string
  merchantKey?: string
  autoCategory?: string
  autoCategorySource?: AutoCategorySource
  autoExcluded?: boolean
  household?: {
    category?: string
    notes?: string
    excluded?: boolean
    oneOff?: boolean
    earmarkId?: string
  }
}

const NONE_CATEGORY = '__none__'
const NONE_EARMARK = '__none__'

const AUTO_CATEGORY_SOURCE_LABELS: Record<AutoCategorySource, string> = {
  rule: 'סיווג אוטומטי לפי כלל משק בית',
  heuristic: 'סיווג אוטומטי לפי שם בית העסק',
  provider: 'קטגוריה מהספק',
}

const householdOverlaySchema = z.object({
  category: z.string().max(80, 'עד 80 תווים'),
  notes: z.string().max(500, 'עד 500 תווים'),
  excluded: z.boolean(),
  oneOff: z.boolean(),
  earmarkId: z.string(),
  applyToSimilar: z.boolean(),
})

interface TransactionEditSheetProps {
  transaction: LedgerTransaction | null
  onOpenChange: (open: boolean) => void
}

export function TransactionEditSheet({
  transaction,
  onOpenChange,
}: TransactionEditSheetProps) {
  const updateHousehold = useUpdateTransactionHousehold()
  const { data: earmarks } = useCashflowEarmarks()

  const earmarkItems = useMemo(
    () => [
      { value: NONE_EARMARK, label: 'ללא שיוך לייעוד (תזרים שוטף)' },
      ...(earmarks ?? []).map((e) => ({
        value: e.id,
        label: e.name,
      })),
    ],
    [earmarks],
  )

  const initialCategory =
    transaction?.household?.category ??
    transaction?.autoCategory ??
    NONE_CATEGORY

  const categoryItems = useMemo(() => {
    const items: Array<{ value: string; label: string }> = [
      { value: NONE_CATEGORY, label: 'ללא קטגוריה' },
      ...CANONICAL_CATEGORIES.map((cat) => ({
        value: cat.label,
        label: cat.label,
      })),
    ]

    const existingValues = new Set(items.map((item) => item.value))
    if (
      initialCategory !== NONE_CATEGORY &&
      !existingValues.has(initialCategory)
    ) {
      items.push({ value: initialCategory, label: initialCategory })
    }

    return items
  }, [initialCategory])

  const form = useForm({
    defaultValues: {
      category: initialCategory,
      notes: transaction?.household?.notes ?? '',
      excluded:
        transaction?.household?.excluded ?? transaction?.autoExcluded ?? false,
      oneOff: transaction?.household?.oneOff ?? false,
      earmarkId: transaction?.household?.earmarkId ?? NONE_EARMARK,
      applyToSimilar: false,
    },
    validators: {
      onSubmit: householdOverlaySchema,
    },
    onSubmit: async ({ value }) => {
      if (!transaction) return
      const normalizedCategory =
        value.category === NONE_CATEGORY
          ? undefined
          : value.category.trim() || undefined
      await updateHousehold.mutateAsync({
        transactionId: transaction.id,
        category: normalizedCategory,
        notes: value.notes.trim() || undefined,
        excluded: value.excluded,
        oneOff: value.oneOff,
        earmarkId: value.earmarkId === NONE_EARMARK ? null : value.earmarkId,
        applyToSimilar: value.applyToSimilar,
      })
      onOpenChange(false)
    },
  })

  const isInflow = (transaction?.chargedAmount ?? 0) > 0

  return (
    <Sheet open={Boolean(transaction)} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="pb-4">
          <SheetTitle>עריכת סיווג משק הבית</SheetTitle>
          <SheetDescription>
            השינויים נשמרים בשכבת משק הבית בלבד ואינם נדרסים בסנכרונים עתידיים.
          </SheetDescription>
        </SheetHeader>

        {transaction && (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
            <section className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  פרטי תנועה מהספק
                </span>
                <div className="flex items-center gap-1.5">
                  {transaction.installments && (
                    <Badge variant="outline" className="tabular-nums">
                      תשלום {transaction.installments.number}/
                      {transaction.installments.total}
                    </Badge>
                  )}
                  <Badge
                    variant={
                      transaction.status === 'completed'
                        ? 'secondary'
                        : 'outline'
                    }
                  >
                    {transaction.status === 'completed' ? 'הושלם' : 'ממתין'}
                  </Badge>
                </div>
              </div>

              <div className="flex items-start justify-between gap-3">
                <span className="text-sm font-semibold text-foreground">
                  {transaction.description}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    'shrink-0 font-mono text-base font-semibold tabular-nums',
                    isInflow ? 'text-chart-4' : 'text-foreground',
                  )}
                >
                  {formatSignedCurrency(
                    transaction.chargedAmount,
                    transaction.chargedCurrency ?? transaction.originalCurrency,
                  )}
                </span>
              </div>

              <Separator />

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">תאריך</span>
                  <span dir="ltr" className="text-end font-medium tabular-nums">
                    {formatShortDate(transaction.date)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">חשבון</span>
                  <span className="truncate font-medium">
                    {formatProvider(transaction.provider)}{' '}
                    <span dir="ltr" className="font-mono tabular-nums">
                      {transaction.accountNumber}
                    </span>
                  </span>
                </div>
              </div>

              {(transaction.memo || transaction.providerCategory) && (
                <div className="flex flex-col gap-1 border-t pt-2 text-xs text-muted-foreground">
                  {transaction.memo && (
                    <p>
                      <span className="font-medium text-foreground">
                        הערת בנק:{' '}
                      </span>
                      {transaction.memo}
                    </p>
                  )}
                  {transaction.providerCategory && (
                    <p>
                      <span className="font-medium text-foreground">
                        קטגוריית ספק:{' '}
                      </span>
                      {transaction.providerCategory}
                    </p>
                  )}
                </div>
              )}
            </section>

            <form
              id="household-overlay-form"
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                void form.handleSubmit()
              }}
            >
              <FieldGroup>
                <form.Field
                  name="category"
                  children={(field) => {
                    const isInvalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    return (
                      <Field data-invalid={isInvalid || undefined}>
                        <FieldLabel htmlFor={field.name}>
                          קטגוריית משק בית
                        </FieldLabel>
                        <Select
                          items={categoryItems}
                          value={field.state.value}
                          onValueChange={(val) =>
                            field.handleChange(val ?? NONE_CATEGORY)
                          }
                        >
                          <SelectTrigger
                            id={field.name}
                            className="w-full"
                            onBlur={field.handleBlur}
                            aria-invalid={isInvalid || undefined}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {categoryItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        {transaction.autoCategory && (
                          <FieldDescription>
                            {transaction.autoCategorySource
                              ? AUTO_CATEGORY_SOURCE_LABELS[
                                  transaction.autoCategorySource
                                ]
                              : 'סיווג אוטומטי'}
                          </FieldDescription>
                        )}
                        {isInvalid && (
                          <FieldError errors={field.state.meta.errors} />
                        )}
                      </Field>
                    )
                  }}
                />

                <form.Field
                  name="notes"
                  children={(field) => {
                    const isInvalid =
                      field.state.meta.isTouched && !field.state.meta.isValid
                    return (
                      <Field data-invalid={isInvalid || undefined}>
                        <FieldLabel htmlFor={field.name}>
                          הערות משק בית
                        </FieldLabel>
                        <Textarea
                          id={field.name}
                          name={field.name}
                          rows={3}
                          placeholder="הקשר אישי לתנועה זו..."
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

                <div className="flex flex-col gap-3 rounded-xl border p-3.5">
                  <form.Field
                    name="excluded"
                    children={(field) => (
                      <Field orientation="horizontal">
                        <div className="flex flex-1 flex-col gap-0.5">
                          <FieldLabel htmlFor={field.name}>
                            החרגה מחישובי הוצאות
                          </FieldLabel>
                          <FieldDescription>
                            שימושי להעברות בין חשבונות בבעלותכם או החזרים.
                          </FieldDescription>
                        </div>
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

                  <Separator />

                  <form.Field
                    name="oneOff"
                    children={(field) => (
                      <Field orientation="horizontal">
                        <div className="flex flex-1 flex-col gap-0.5">
                          <FieldLabel htmlFor={field.name}>
                            הוצאה חד־פעמית / לא תזרימית
                          </FieldLabel>
                          <FieldDescription>
                            מוציאה מהתזרים החודשי השוטף ומממוצע 3 החודשים (למשל
                            חופשה או רכישה גדולה מחסכונות), ונשארת מוצגת בנפרד.
                          </FieldDescription>
                        </div>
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

                  <Separator />

                  <form.Field
                    name="earmarkId"
                    children={(field) => (
                      <Field>
                        <FieldLabel htmlFor={field.name}>
                          ממומן מתוך ייעוד בעו״ש (מעטפה)
                        </FieldLabel>
                        <Select
                          items={earmarkItems}
                          value={field.state.value}
                          onValueChange={(val) =>
                            field.handleChange(val ?? NONE_EARMARK)
                          }
                        >
                          <SelectTrigger id={field.name} className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {earmarkItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FieldDescription>
                          משחרר כסף מהמעטפה שנצברה בלי לפוצץ את התזרים החודשי.
                        </FieldDescription>
                      </Field>
                    )}
                  />

                  <Separator />

                  <form.Field
                    name="applyToSimilar"
                    children={(field) => (
                      <Field orientation="horizontal">
                        <div className="flex flex-1 flex-col gap-0.5">
                          <FieldLabel htmlFor={field.name}>
                            החל על כל התנועות הדומות
                          </FieldLabel>
                          <FieldDescription>
                            שומר כלל אוטומטי לבית עסק זה עבור תנועות קודמות
                            ועתידיות.
                          </FieldDescription>
                        </div>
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
                </div>
              </FieldGroup>
            </form>
          </div>
        )}

        <SheetFooter className="border-t pt-4">
          <form.Subscribe
            selector={(state) => state.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="household-overlay-form"
                className="w-full"
                disabled={isSubmitting}
              >
                {isSubmitting && <Spinner data-icon="inline-start" />}
                שמירת שינויים
              </Button>
            )}
          />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
