import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  Car,
  Home,
  Landmark,
  Package,
  Pencil,
  Plus,
  ReceiptText,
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
} from './ui/alert-dialog'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from './ui/field'
import { Input } from './ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Skeleton } from './ui/skeleton'
import { Spinner } from './ui/spinner'
import { Switch } from './ui/switch'
import { Textarea } from './ui/textarea'
import {
  formatCurrency,
  formatRate,
  formatShortDate,
  formatWholeCurrency,
} from '~/lib/format'
import {
  useDeleteManualAsset,
  useManualAssets,
  useUpsertManualAsset,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { ManualAssetItemDto, ManualAssetKind } from '@famfin/backend'

const KIND_OPTIONS: Array<{
  value: ManualAssetKind
  label: string
  side: 'asset' | 'liability'
  placeholder: string
}> = [
  {
    value: 'real_estate',
    label: 'דירה / נדל״ן',
    side: 'asset',
    placeholder: 'לדוגמה: דירת מגורים',
  },
  {
    value: 'vehicle',
    label: 'רכב',
    side: 'asset',
    placeholder: 'לדוגמה: רכב משפחתי',
  },
  {
    value: 'other_asset',
    label: 'נכס אחר',
    side: 'asset',
    placeholder: 'לדוגמה: פיקדון חיצוני או תכשיטים',
  },
  {
    value: 'mortgage',
    label: 'משכנתא',
    side: 'liability',
    placeholder: 'לדוגמה: משכנתא בנק מזרחי',
  },
  {
    value: 'loan',
    label: 'הלוואה',
    side: 'liability',
    placeholder: 'לדוגמה: הלוואת רכב',
  },
  {
    value: 'other_liability',
    label: 'התחייבות אחרת',
    side: 'liability',
    placeholder: 'לדוגמה: הלוואה משפחתית',
  },
]

const KIND_META = Object.fromEntries(
  KIND_OPTIONS.map((opt) => [opt.value, opt]),
) as Record<ManualAssetKind, (typeof KIND_OPTIONS)[number]>

const CURRENCY_OPTIONS = [
  { value: 'ILS', label: '₪ שקל (ILS)' },
  { value: 'USD', label: '$ דולר (USD)' },
  { value: 'EUR', label: '€ אירו (EUR)' },
] as const

const manualAssetFormSchema = z.object({
  kind: z.enum([
    'real_estate',
    'vehicle',
    'other_asset',
    'mortgage',
    'loan',
    'other_liability',
  ]),
  name: z
    .string()
    .trim()
    .min(1, 'נא להזין שם לנכס או להתחייבות')
    .max(120, 'עד 120 תווים'),
  amount: z
    .string()
    .trim()
    .refine((val) => val.length > 0, 'נא להזין סכום')
    .refine((val) => {
      const parsed = Number(val.replace(/,/g, ''))
      return Number.isFinite(parsed) && parsed > 0
    }, 'הסכום חייב להיות מספר חיובי'),
  currency: z.enum(['ILS', 'USD', 'EUR']),
  notes: z.string().max(500, 'עד 500 תווים'),
  includeInNetWorth: z.boolean(),
})

function KindIcon({
  kind,
  className,
}: {
  kind: ManualAssetKind
  className?: string
}) {
  switch (kind) {
    case 'real_estate':
      return <Home className={className} />
    case 'vehicle':
      return <Car className={className} />
    case 'other_asset':
      return <Package className={className} />
    case 'mortgage':
      return <Landmark className={className} />
    case 'loan':
      return <Wallet className={className} />
    case 'other_liability':
      return <ReceiptText className={className} />
  }
}

function ManualAssetDialogForm({
  editing,
  onDone,
}: {
  editing: ManualAssetItemDto | null
  onDone: () => void
}) {
  const upsert = useUpsertManualAsset()
  const [submitError, setSubmitError] = useState<string | null>(null)

  const initialCurrency =
    editing?.currency === 'USD' || editing?.currency === 'EUR'
      ? editing.currency
      : 'ILS'

  const form = useForm({
    defaultValues: {
      kind: (editing?.kind ?? 'real_estate') as ManualAssetKind,
      name: editing?.name ?? '',
      amount: editing ? String(editing.amount) : '',
      currency: initialCurrency as 'ILS' | 'USD' | 'EUR',
      notes: editing?.notes ?? '',
      includeInNetWorth: editing?.includeInNetWorth ?? true,
    },
    validators: {
      onSubmit: manualAssetFormSchema,
    },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      try {
        const numericAmount = Number(value.amount.replace(/,/g, ''))
        const trimmedNotes = value.notes.trim()
        await upsert.mutateAsync({
          id: editing?.id,
          name: value.name.trim(),
          kind: value.kind,
          amount: numericAmount,
          currency: value.currency,
          notes: trimmedNotes.length > 0 ? trimmedNotes : null,
          includeInNetWorth: value.includeInNetWorth,
        })
        onDone()
      } catch (err) {
        setSubmitError(
          err instanceof Error ? err.message : 'שמירת הרשומה נכשלה',
        )
      }
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void form.handleSubmit()
      }}
      className="flex flex-col gap-4"
      noValidate
    >
      <DialogHeader>
        <DialogTitle>
          {editing ? 'עריכת נכס או התחייבות' : 'הוספת נכס או התחייבות ידניים'}
        </DialogTitle>
        <DialogDescription>
          נכסים והתחייבויות שאינם מחוברים אוטומטית (דירה, רכב, משכנתא, הלוואות)
          נכללים בסך ההון הנקי ואינם משנים את ההון הנזיל.
        </DialogDescription>
      </DialogHeader>

      <FieldGroup className="gap-4">
        <form.Field
          name="kind"
          children={(field) => {
            const isInvalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            const meta = KIND_META[field.state.value]
            return (
              <Field data-invalid={isInvalid}>
                <FieldLabel htmlFor="manual-asset-kind">סוג</FieldLabel>
                <Select
                  value={field.state.value}
                  onValueChange={(val) => {
                    if (val) field.handleChange(val as ManualAssetKind)
                  }}
                >
                  <SelectTrigger
                    id="manual-asset-kind"
                    aria-invalid={isInvalid}
                  >
                    <SelectValue>
                      {meta.label} · {meta.side === 'asset' ? 'נכס' : 'התחייבות'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {KIND_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label} ({opt.side === 'asset' ? 'נכס' : 'התחייבות'})
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />

        <form.Subscribe
          selector={(state) => state.values.kind}
          children={(kind) => (
            <form.Field
              name="name"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid}>
                    <FieldLabel htmlFor="manual-asset-name">שם</FieldLabel>
                    <Input
                      id="manual-asset-name"
                      name={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={KIND_META[kind].placeholder}
                      aria-invalid={isInvalid}
                    />
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />
          )}
        />

        <div className="grid grid-cols-[1fr_auto] gap-3">
          <form.Field
            name="amount"
            children={(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid}>
                  <FieldLabel htmlFor="manual-asset-amount">
                    שווי / יתרה
                  </FieldLabel>
                  <Input
                    id="manual-asset-amount"
                    name={field.name}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    dir="ltr"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="0"
                    aria-invalid={isInvalid}
                  />
                  {isInvalid && <FieldError errors={field.state.meta.errors} />}
                </Field>
              )
            }}
          />

          <form.Field
            name="currency"
            children={(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              const selected = CURRENCY_OPTIONS.find(
                (c) => c.value === field.state.value,
              )
              return (
                <Field data-invalid={isInvalid}>
                  <FieldLabel htmlFor="manual-asset-currency">מטבע</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(val) => {
                      if (val === 'ILS' || val === 'USD' || val === 'EUR') {
                        field.handleChange(val)
                      }
                    }}
                  >
                    <SelectTrigger
                      id="manual-asset-currency"
                      className="w-32"
                      aria-invalid={isInvalid}
                    >
                      <SelectValue>{selected?.label ?? field.state.value}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {CURRENCY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {isInvalid && <FieldError errors={field.state.meta.errors} />}
                </Field>
              )
            }}
          />
        </div>

        <form.Field
          name="notes"
          children={(field) => {
            const isInvalid =
              field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <Field data-invalid={isInvalid}>
                <FieldLabel htmlFor="manual-asset-notes">
                  הערות (אופציונלי)
                </FieldLabel>
                <Textarea
                  id="manual-asset-notes"
                  name={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="פרטים נוספים, מועד הערכה, מסלול ריבית..."
                  rows={2}
                  aria-invalid={isInvalid}
                />
                {isInvalid && <FieldError errors={field.state.meta.errors} />}
              </Field>
            )
          }}
        />

        <form.Field
          name="includeInNetWorth"
          children={(field) => (
            <Field orientation="horizontal" className="items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="manual-asset-include">
                  כלול בחישוב ההון הנקי
                </FieldLabel>
                <FieldDescription>
                  כיבוי האפשרות ישמור את הרשומה למעקב בלבד ללא השפעה על סך ההון.
                </FieldDescription>
              </div>
              <Switch
                id="manual-asset-include"
                checked={field.state.value}
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
            </Field>
          )}
        />
      </FieldGroup>

      {submitError && (
        <p role="alert" className="text-xs text-destructive">
          {submitError}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          ביטול
        </Button>
        <Button type="submit" disabled={upsert.isPending}>
          {upsert.isPending && <Spinner className="size-3.5" />}
          {editing ? 'שמירת שינויים' : 'הוספה'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function ManualAssetsSection() {
  const { data, isError } = useManualAssets()
  const remove = useDeleteManualAsset()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ManualAssetItemDto | null>(null)
  const [deleting, setDeleting] = useState<ManualAssetItemDto | null>(null)

  if (isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        טעינת הנכסים וההתחייבויות הידניים נכשלה
      </p>
    )
  }

  if (!data) {
    return <Skeleton className="h-32" />
  }

  const assets = data.items.filter((item) => item.side === 'asset')
  const liabilities = data.items.filter((item) => item.side === 'liability')
  const hasItems = data.items.length > 0

  function openCreate() {
    setEditing(null)
    setDialogOpen(true)
  }

  function openEdit(item: ManualAssetItemDto) {
    setEditing(item)
    setDialogOpen(true)
  }

  function renderItemRow(item: ManualAssetItemDto) {
    const isLiability = item.side === 'liability'
    const kindMeta = KIND_META[item.kind]
    return (
      <div
        key={item.id}
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 py-3',
          !item.includeInNetWorth && 'opacity-65',
        )}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <KindIcon kind={item.kind} className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{item.name}</span>
              <Badge variant="outline" className="text-[11px] font-normal">
                {kindMeta.label}
              </Badge>
              {!item.includeInNetWorth && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  לא נכלל בהון
                </Badge>
              )}
            </div>
            {item.notes && (
              <p className="text-xs text-muted-foreground">{item.notes}</p>
            )}
            {item.currency !== 'ILS' && (
              <span className="text-xs text-muted-foreground">
                <bdi dir="ltr">{formatCurrency(item.amount, item.currency)}</bdi>
                {item.fxRate ? (
                  <>
                    {' '}
                    · שער {formatRate(item.fxRate)}
                    {item.fxAsOfDate && ` · ${formatShortDate(item.fxAsOfDate)}`}
                  </>
                ) : (
                  ' · חסר שער המרה'
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <bdi
            dir="ltr"
            className={cn(
              'font-medium tabular-nums',
              isLiability && 'text-destructive',
            )}
          >
            {item.amountIls !== null
              ? `${isLiability ? '-' : ''}${formatWholeCurrency(item.amountIls)}`
              : `${isLiability ? '-' : ''}${formatWholeCurrency(item.amount, item.currency)}`}
          </bdi>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`עריכת ${item.name}`}
            onClick={() => openEdit(item)}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`מחיקת ${item.name}`}
            onClick={() => setDeleting(item)}
          >
            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <>
      <section className="rounded-xl border bg-card px-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b py-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-semibold">נכסים והתחייבויות ידניים</h2>
            {hasItems && (
              <span className="text-xs text-muted-foreground">
                נטו בהון הנקי:{' '}
                <bdi
                  dir="ltr"
                  className={cn(
                    'font-medium tabular-nums',
                    data.summary.netManualIls < 0
                      ? 'text-destructive'
                      : 'text-foreground',
                  )}
                >
                  {formatWholeCurrency(data.summary.netManualIls)}
                </bdi>
                {data.summary.missingCurrencies.length > 0 && (
                  <>
                    {' '}
                    · חסר שער המרה ({data.summary.missingCurrencies.join(', ')})
                  </>
                )}
              </span>
            )}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={openCreate}>
            <Plus className="size-3.5" data-icon="inline-start" />
            הוספת נכס או התחייבות
          </Button>
        </div>

        {!hasItems ? (
          <div className="flex flex-col items-start gap-1 py-5 text-sm text-muted-foreground">
            <p>
              הוסיפו נכסים והתחייבויות שאינם מסונכרנים אוטומטית — כמו דירה, רכב,
              משכנתא או הלוואות — כדי לראות תמונת הון נקי מלאה.
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y">
            {assets.length > 0 && (
              <div className="py-3">
                <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>נכסים ({assets.length})</span>
                  <bdi dir="ltr" className="tabular-nums">
                    {formatWholeCurrency(data.summary.totalAssetsIls)}
                  </bdi>
                </div>
                <div className="divide-y">{assets.map(renderItemRow)}</div>
              </div>
            )}

            {liabilities.length > 0 && (
              <div className="py-3">
                <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span>התחייבויות ({liabilities.length})</span>
                  <bdi dir="ltr" className="tabular-nums text-destructive">
                    {data.summary.totalLiabilitiesIls > 0
                      ? `-${formatWholeCurrency(data.summary.totalLiabilitiesIls)}`
                      : formatWholeCurrency(0)}
                  </bdi>
                </div>
                <div className="divide-y">{liabilities.map(renderItemRow)}</div>
              </div>
            )}
          </div>
        )}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          {dialogOpen && (
            <ManualAssetDialogForm
              key={editing?.id ?? 'new'}
              editing={editing}
              onDone={() => setDialogOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>מחיקת רשומה ידנית</AlertDialogTitle>
            <AlertDialogDescription>
              האם למחוק את &ldquo;{deleting?.name}&rdquo;? פעולה זו תסיר את
              הרשומה מחישוב ההון הנקי ולא ניתנת לביטול.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (!deleting) return
                remove.mutate(deleting.id, {
                  onSuccess: () => setDeleting(null),
                })
              }}
            >
              {remove.isPending && <Spinner className="size-3.5" />}
              מחיקה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
