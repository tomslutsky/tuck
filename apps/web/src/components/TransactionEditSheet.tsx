import { useForm } from '@tanstack/react-form'
import { useMutation } from 'convex/react'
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
import { Input } from '~/components/ui/input'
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
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'

export interface LedgerTransaction {
  _id: Id<'normalizedTransactions'>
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
  household?: {
    category?: string
    notes?: string
    excluded?: boolean
  }
}

const householdOverlaySchema = z.object({
  category: z.string().max(80, 'עד 80 תווים'),
  notes: z.string().max(500, 'עד 500 תווים'),
  excluded: z.boolean(),
})

function formatAmount(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

interface TransactionEditSheetProps {
  transaction: LedgerTransaction | null
  onOpenChange: (open: boolean) => void
}

export function TransactionEditSheet({
  transaction,
  onOpenChange,
}: TransactionEditSheetProps) {
  const updateHousehold = useMutation(api.ledger.updateTransactionHousehold)

  const form = useForm({
    defaultValues: {
      category: transaction?.household?.category ?? '',
      notes: transaction?.household?.notes ?? '',
      excluded: Boolean(transaction?.household?.excluded),
    },
    validators: {
      onSubmit: householdOverlaySchema,
    },
    onSubmit: async ({ value }) => {
      if (!transaction) return
      await updateHousehold({
        transactionId: transaction._id,
        category: value.category.trim() || undefined,
        notes: value.notes.trim() || undefined,
        excluded: value.excluded,
      })
      onOpenChange(false)
    },
  })

  return (
    <Sheet open={Boolean(transaction)} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-4 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>עריכת סיווג משק הבית</SheetTitle>
          <SheetDescription>
            השינויים נשמרים בשכבת משק הבית בלבד ואינם נדרסים בסנכרונים עתידיים.
          </SheetDescription>
        </SheetHeader>

        {transaction && (
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4">
            <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-foreground">
                  {transaction.description}
                </span>
                <span
                  dir="ltr"
                  className="shrink-0 font-mono font-semibold text-foreground"
                >
                  {formatAmount(
                    transaction.chargedAmount,
                    transaction.chargedCurrency ?? transaction.originalCurrency,
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>תאריך: {transaction.date.slice(0, 10)}</span>
                <span>חשבון: {transaction.accountNumber}</span>
                <Badge
                  variant={
                    transaction.status === 'completed' ? 'secondary' : 'outline'
                  }
                >
                  {transaction.status === 'completed' ? 'הושלם' : 'ממתין'}
                </Badge>
              </div>
              {transaction.memo && (
                <p className="text-xs text-muted-foreground">
                  הערת בנק: {transaction.memo}
                </p>
              )}
              {transaction.providerCategory && (
                <p className="text-xs text-muted-foreground">
                  קטגוריית ספק: {transaction.providerCategory}
                </p>
              )}
            </div>

            <Separator />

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
                        <Input
                          id={field.name}
                          name={field.name}
                          placeholder="למשל: מזון, דיור, תחבורה"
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
              </FieldGroup>
            </form>
          </div>
        )}

        <SheetFooter>
          <form.Subscribe
            selector={(state) => state.isSubmitting}
            children={(isSubmitting) => (
              <Button
                type="submit"
                form="household-overlay-form"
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
