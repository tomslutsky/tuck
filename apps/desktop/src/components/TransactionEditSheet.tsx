import { useMemo } from 'react'
import { CANONICAL_CATEGORIES } from '@tuck/shared'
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
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { Textarea } from '~/components/ui/textarea'
import {
  formatProvider,
  formatShortDate,
  formatSignedCurrency,
} from '~/lib/format'
import { useCashflowEarmarks, useUpdateTransactionHousehold } from '~/lib/trpc'
import type { AutoCategorySource } from '@tuck/shared'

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
    spendingKind?: 'fixed' | 'variable'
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

const expenseKinds = z.enum(['auto', 'fixed', 'variable', 'oneOff'])
const householdOverlaySchema = z.object({
  category: z.string().max(80, 'עד 80 תווים'),
  notes: z.string().max(500, 'עד 500 תווים'),
  excluded: z.boolean(),
  expenseKind: expenseKinds,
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
      { value: NONE_EARMARK, label: 'ללא מעטפה' },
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
      expenseKind: expenseKinds.parse(
        transaction?.household?.oneOff
          ? 'oneOff'
          : (transaction?.household?.spendingKind ?? 'auto'),
      ),
      earmarkId: transaction?.household?.earmarkId ?? NONE_EARMARK,
      applyToSimilar: false,
    },
    validators: {
      onSubmit: householdOverlaySchema,
    },
    onSubmit: async ({ value }) => {
      if (!transaction) return
      const normalizedCategory =
        value.category === NONE_CATEGORY ? '' : value.category.trim()
      await updateHousehold.mutateAsync({
        transactionId: transaction.id,
        category: normalizedCategory,
        notes: value.notes.trim(),
        excluded: value.excluded,
        oneOff: value.expenseKind === 'oneOff',
        spendingKind:
          value.expenseKind === 'fixed' || value.expenseKind === 'variable'
            ? value.expenseKind
            : null,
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
          <SheetTitle>עריכת תנועה</SheetTitle>
        </SheetHeader>

        {transaction && (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
            <section className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
              {(transaction.installments ||
                transaction.status === 'pending') && (
                <div className="flex flex-wrap items-center gap-2">
                  {transaction.installments && (
                    <Badge variant="outline">
                      תשלום {transaction.installments.number}/
                      {transaction.installments.total}
                    </Badge>
                  )}
                  {transaction.status === 'pending' && (
                    <Badge variant="outline">ממתין</Badge>
                  )}
                </div>
              )}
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
                        <FieldLabel htmlFor={field.name}>קטגוריה</FieldLabel>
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
                        <FieldLabel htmlFor={field.name}>הערות</FieldLabel>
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

                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-3.5">
                    <form.Field
                      name="expenseKind"
                      children={(field) => (
                        <Field
                          data-invalid={!field.state.meta.isValid || undefined}
                        >
                          <FieldLabel id="expense-kind-label">
                            סוג ההוצאה
                          </FieldLabel>
                          <ToggleGroup
                            aria-labelledby="expense-kind-label"
                            aria-invalid={
                              !field.state.meta.isValid || undefined
                            }
                            variant="outline"
                            size="sm"
                            className="flex-wrap"
                            value={[field.state.value]}
                            onBlur={field.handleBlur}
                            onValueChange={(values) => {
                              const next = expenseKinds.safeParse(values[0])
                              if (next.success) field.handleChange(next.data)
                            }}
                          >
                            <ToggleGroupItem value="auto">
                              אוטומטי
                            </ToggleGroupItem>
                            <ToggleGroupItem value="fixed">
                              קבועה
                            </ToggleGroupItem>
                            <ToggleGroupItem value="variable">
                              משתנה
                            </ToggleGroupItem>
                            <ToggleGroupItem value="oneOff">
                              חד־פעמית
                            </ToggleGroupItem>
                          </ToggleGroup>
                          <FieldDescription>
                            הבחירה חלה על התנועה הזו בלבד. הוצאה חד־פעמית מוצגת
                            בנפרד מההוצאות השוטפות.
                          </FieldDescription>
                          {!field.state.meta.isValid && (
                            <FieldError errors={field.state.meta.errors} />
                          )}
                        </Field>
                      )}
                    />

                    <Separator />

                    <form.Field
                      name="excluded"
                      children={(field) => (
                        <Field orientation="horizontal">
                          <div className="flex flex-1 flex-col gap-0.5">
                            <FieldLabel htmlFor={field.name}>
                              החרגה מחישובי הוצאות
                            </FieldLabel>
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
                            תשלום ממעטפה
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
                                  <SelectItem
                                    key={item.value}
                                    value={item.value}
                                  >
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

                  <form.Field
                    name="applyToSimilar"
                    children={(field) => (
                      <Field orientation="horizontal">
                        <div className="flex flex-1 flex-col gap-0.5">
                          <FieldLabel htmlFor={field.name}>
                            החלת הקטגוריה וההחרגה על תנועות דומות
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
