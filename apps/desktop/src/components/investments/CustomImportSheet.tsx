import { useMemo, useRef, useState } from 'react'
import {
  IMPORT_PRESET_SCHEMA_VERSION,
  applyImportPreset,
  importPresetSchema,
  parseDelimitedTable,
  parseFamfinBatch,
} from '@famfin/shared'
import { cn } from 'cn'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  FileUp,
  Upload,
  X,
} from 'lucide-react'
import { ZodError } from 'zod'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Separator } from '~/components/ui/separator'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '~/components/ui/sheet'
import { Spinner } from '~/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { useIngestFamfinBatch, useParseXlsxTable } from '~/lib/trpc'
import { Num } from './shared'
import type {
  FamfinBatch,
  FamfinBatchKind,
  ImportPreset,
  ImportPresetInput,
  ParsedDelimitedTable,
} from '@famfin/shared'
import type { RouterOutputs } from '~/lib/trpc'
import type * as React from 'react'

type ImportMode = 'batch' | 'tabular'
type IngestReceipt = RouterOutputs['sync']['ingestBatch']

interface CustomImportSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const BATCH_KIND_LABELS: Record<FamfinBatchKind, string> = {
  'bank/v1': 'בנקים וכרטיסים',
  'brokerage/v1': 'ברוקראז׳',
  'equity/v1': 'מניות עובדים',
  'pension/v1': 'פנסיה וגמל',
  'market/v1': 'שערי חליפין ומחירים',
}

interface PresetDraft {
  name: string
  provider: string
  target: 'bank/v1' | 'brokerage/v1'
  accountKind: 'bank' | 'card'
  accountNumber: string
  currency: string
  dateFormat: ImportPreset['dateFormat']
  amountMode: ImportPreset['amountMode']
  columns: {
    date: string
    description: string
    amount: string
    debit: string
    credit: string
    currency: string
    balance: string
    category: string
    reference: string
    memo: string
    symbol: string
    quantity: string
    price: string
    action: string
  }
}

const EMPTY_DRAFT: PresetDraft = {
  name: '',
  provider: '',
  target: 'bank/v1',
  accountKind: 'bank',
  accountNumber: 'default',
  currency: 'ILS',
  dateFormat: 'auto',
  amountMode: 'signed',
  columns: {
    date: '',
    description: '',
    amount: '',
    debit: '',
    credit: '',
    currency: '',
    balance: '',
    category: '',
    reference: '',
    memo: '',
    symbol: '',
    quantity: '',
    price: '',
    action: '',
  },
}

function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  const kb = Math.max(1, Math.round(bytes / 1024))
  return `${kb.toLocaleString('he-IL')} KB`
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function formatValidationError(err: unknown, fallback: string) {
  if (err instanceof ZodError) {
    const first = err.issues[0]
    if (first) {
      const path = first.path.length > 0 ? `${first.path.join('.')}: ` : ''
      return `${path}${first.message}`
    }
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return fallback
}

function summarizeBatch(batch: FamfinBatch) {
  switch (batch.kind) {
    case 'bank/v1': {
      const txCount = batch.payload.accounts.reduce(
        (sum, acc) => sum + acc.txns.length,
        0,
      )
      return {
        provider: batch.payload.source.provider,
        recordCount: txCount,
        recordLabel: `${txCount.toLocaleString('he-IL')} תנועות ב־${batch.payload.accounts.length.toLocaleString('he-IL')} חשבונות`,
      }
    }
    case 'brokerage/v1': {
      const posCount = batch.payload.accounts.reduce(
        (sum, acc) => sum + acc.positions.length,
        0,
      )
      const actCount = batch.payload.accounts.reduce(
        (sum, acc) => sum + acc.activities.length,
        0,
      )
      return {
        provider: batch.payload.provider,
        recordCount: posCount + actCount,
        recordLabel: `${actCount.toLocaleString('he-IL')} פעולות · ${posCount.toLocaleString('he-IL')} פוזיציות`,
      }
    }
    case 'equity/v1': {
      const count = batch.payload.grants.length
      return {
        provider: batch.payload.provider,
        recordCount: count,
        recordLabel: `${count.toLocaleString('he-IL')} מענקים`,
      }
    }
    case 'pension/v1': {
      const count = batch.payload.accounts.length
      return {
        provider: batch.payload.provider,
        recordCount: count,
        recordLabel: `${count.toLocaleString('he-IL')} תוכניות פנסיה וגמל`,
      }
    }
    case 'market/v1': {
      const fxCount = batch.payload.fxRates.length
      const priceCount = batch.payload.symbolPrices.length
      return {
        provider: batch.payload.provider,
        recordCount: fxCount + priceCount,
        recordLabel: `${fxCount.toLocaleString('he-IL')} שערי מט״ח · ${priceCount.toLocaleString('he-IL')} מחירי ני״ע`,
      }
    }
  }
}

function guessColumn(
  headers: ReadonlyArray<string>,
  patterns: ReadonlyArray<RegExp>,
) {
  for (const pattern of patterns) {
    const match = headers.find((h) => pattern.test(h.trim()))
    if (match) return match
  }
  return ''
}

function guessInitialColumns(
  headers: ReadonlyArray<string>,
) {
  const date = guessColumn(headers, [
    /^date$/i,
    /transaction\s*date/i,
    /completed\s*date/i,
    /תאריך/,
  ])
  const description = guessColumn(headers, [
    /^description$/i,
    /merchant/i,
    /details/i,
    /תיאור/,
    /שם\s*בית\s*עסק/,
    /פעולה/,
  ])
  const debit = guessColumn(headers, [/^debit$/i, /חובה/, /outflow/i])
  const credit = guessColumn(headers, [/^credit$/i, /זכות/, /inflow/i])
  const amount = guessColumn(headers, [
    /^amount$/i,
    /סכום/,
    /total/i,
    /value/i,
  ])
  const currency = guessColumn(headers, [/^currency$/i, /מטבע/])
  const balance = guessColumn(headers, [/^balance$/i, /יתרה/])
  const category = guessColumn(headers, [/^category$/i, /קטגוריה/])
  const reference = guessColumn(headers, [
    /^reference$/i,
    /^ref$/i,
    /^id$/i,
    /אסמכתא/,
  ])
  const memo = guessColumn(headers, [/^memo$/i, /^notes?$/i, /הערה/])
  const symbol = guessColumn(headers, [/^symbol$/i, /^ticker$/i, /נייר/])
  const quantity = guessColumn(headers, [
    /^quantity$/i,
    /^qty$/i,
    /^shares$/i,
    /כמות/,
  ])
  const price = guessColumn(headers, [/^price$/i, /שער/, /מחיר/])
  const action = guessColumn(headers, [/^action$/i, /^type$/i, /^side$/i])

  const useDebitCredit = !amount && Boolean(debit || credit)

  return {
    date,
    description,
    amount,
    debit,
    credit,
    currency,
    balance,
    category,
    reference,
    memo,
    symbol,
    quantity,
    price,
    action,
    ...(useDebitCredit ? { amountMode: 'debit_credit' as const } : {}),
  }
}

function buildPresetInput(draft: PresetDraft) {
  const slug = draft.provider.trim().toLowerCase()
  const cols: ImportPresetInput['columns'] = {
    date: draft.columns.date,
    description: draft.columns.description,
    ...(draft.amountMode === 'debit_credit'
      ? {
          ...(draft.columns.debit ? { debit: draft.columns.debit } : {}),
          ...(draft.columns.credit ? { credit: draft.columns.credit } : {}),
        }
      : draft.columns.amount
        ? { amount: draft.columns.amount }
        : {}),
    ...(draft.columns.currency ? { currency: draft.columns.currency } : {}),
    ...(draft.columns.balance ? { balance: draft.columns.balance } : {}),
    ...(draft.columns.category ? { category: draft.columns.category } : {}),
    ...(draft.columns.reference ? { reference: draft.columns.reference } : {}),
    ...(draft.columns.memo ? { memo: draft.columns.memo } : {}),
    ...(draft.target === 'brokerage/v1'
      ? {
          ...(draft.columns.symbol ? { symbol: draft.columns.symbol } : {}),
          ...(draft.columns.quantity
            ? { quantity: draft.columns.quantity }
            : {}),
          ...(draft.columns.price ? { price: draft.columns.price } : {}),
          ...(draft.columns.action ? { action: draft.columns.action } : {}),
        }
      : {}),
  }

  return {
    schema: IMPORT_PRESET_SCHEMA_VERSION,
    name: draft.name.trim() || `${slug || 'custom'} (${draft.target})`,
    target: draft.target,
    provider: slug,
    accountKind: draft.accountKind,
    accountNumber: draft.accountNumber.trim() || 'default',
    currency: draft.currency.trim().toUpperCase() || 'ILS',
    dedupStrategy: 'movement',
    skipRows: 0,
    dateFormat: draft.dateFormat,
    amountMode: draft.amountMode,
    columns: cols,
  }
}

function NativeSelect({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30',
        className,
      )}
      {...props}
    />
  )
}

function ReceiptAlert({ receipt }: { receipt: IngestReceipt }) {
  return (
    <Alert>
      <CheckCircle2 />
      <AlertTitle>
        {receipt.status === 'ingested'
          ? 'הנתונים נקלטו בהצלחה'
          : receipt.status === 'duplicate'
            ? 'הקובץ הזה כבר נקלט בעבר'
            : 'קובץ אחר כבר נקלט עם אותו מזהה'}
      </AlertTitle>
      <AlertDescription>
        {receipt.status === 'ingested' ? (
          <span>
            ספק:{' '}
            <span dir="ltr" className="font-mono text-xs">
              {receipt.provider}
            </span>{' '}
            · נוספו: <Num>{receipt.inserted.toLocaleString('he-IL')}</Num> ·
            עודכנו: <Num>{receipt.updated.toLocaleString('he-IL')}</Num> · ללא
            שינוי: <Num>{receipt.unchanged.toLocaleString('he-IL')}</Num>
          </span>
        ) : (
          'לא בוצעו שינויים בנתונים.'
        )}
      </AlertDescription>
    </Alert>
  )
}

export function CustomImportSheet({
  open,
  onOpenChange,
}: CustomImportSheetProps) {
  const [mode, setMode] = useState<ImportMode>('batch')

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-lg">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>ייבוא מקור מותאם</SheetTitle>
          <SheetDescription>
            קליטת קובצי{' '}
            <span dir="ltr" className="font-mono text-xs">
              famfin-batch.json
            </span>{' '}
            או מיפוי עמודות מ־CSV ו־Excel עם תבניות JSON הניתנות לשיתוף.
          </SheetDescription>
          <div className="pt-2">
            <ToggleGroup
              variant="outline"
              size="sm"
              aria-label="מצב ייבוא"
              value={[mode]}
              onValueChange={(vals) => {
                const next = vals[0]
                if (next === 'batch' || next === 'tabular') {
                  setMode(next)
                }
              }}
            >
              <ToggleGroupItem value="batch">
                <FileJson className="size-3.5" />
                <span dir="ltr">famfin-batch.json</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="tabular">
                <FileSpreadsheet className="size-3.5" />
                <span>CSV / Excel</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </SheetHeader>

        {open &&
          (mode === 'batch' ? (
            <BatchJsonPanel onDone={() => onOpenChange(false)} />
          ) : (
            <TabularPresetPanel onDone={() => onOpenChange(false)} />
          ))}
      </SheetContent>
    </Sheet>
  )
}

function BatchJsonPanel({ onDone }: { onDone: () => void }) {
  const ingestBatch = useIngestFamfinBatch()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [fileMeta, setFileMeta] = useState<{
    name: string
    sizeLabel: string
  } | null>(null)
  const [parsedBatch, setParsedBatch] = useState<FamfinBatch | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<IngestReceipt | null>(null)

  const summary = useMemo(
    () => (parsedBatch ? summarizeBatch(parsedBatch) : null),
    [parsedBatch],
  )

  function clearFile() {
    setFileMeta(null)
    setParsedBatch(null)
    setError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  async function handleFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setReceipt(null)

    if (!file.name.toLowerCase().endsWith('.json')) {
      clearFile()
      setError('יש לבחור קובץ JSON תקין בסכימת famfin.batch/v1.')
      return
    }

    try {
      const text = await file.text()
      const raw: unknown = JSON.parse(text)
      const batch = parseFamfinBatch(raw)
      setFileMeta({ name: file.name, sizeLabel: formatFileSize(file.size) })
      setParsedBatch(batch)
    } catch (err) {
      clearFile()
      setError(
        formatValidationError(
          err,
          'הקובץ אינו תואם לסכימת famfin.batch/v1. בדקו את מבנה ה־JSON ונסו שוב.',
        ),
      )
    }
  }

  async function handleImport() {
    if (!parsedBatch) return
    setError(null)
    setReceipt(null)
    try {
      const result = await ingestBatch.mutateAsync(parsedBatch)
      setReceipt(result)
      clearFile()
    } catch (err) {
      setError(
        formatValidationError(err, 'אירעה שגיאה בעת קליטת הקובץ ל־FamFin.'),
      )
    }
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>הייבוא לא הושלם</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {receipt && <ReceiptAlert receipt={receipt} />}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />

        <div
          role="button"
          tabIndex={0}
          aria-label="בחירת קובץ famfin-batch.json"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDragEnter={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragOver={(e) => {
            e.preventDefault()
            if (!isDragging) setIsDragging(true)
          }}
          onDragLeave={(e) => {
            e.preventDefault()
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDragging(false)
            }
          }}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            void handleFile(e.dataTransfer.files?.[0])
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isDragging
              ? 'border-primary bg-primary/5'
              : fileMeta
                ? 'border-border bg-muted/40 hover:bg-muted/60'
                : 'border-border/80 bg-muted/20 hover:border-muted-foreground/50 hover:bg-muted/40',
          )}
        >
          {fileMeta ? (
            <>
              <div className="flex size-10 items-center justify-center rounded-lg bg-background shadow-xs ring-1 ring-border">
                <FileJson className="size-5 text-foreground" />
              </div>
              <div className="flex max-w-full flex-col items-center gap-0.5">
                <span
                  dir="ltr"
                  className="max-w-full truncate text-sm font-medium text-foreground"
                >
                  {fileMeta.name}
                </span>
                <span
                  dir="ltr"
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {fileMeta.sizeLabel}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="mt-1"
                onClick={(e) => {
                  e.stopPropagation()
                  clearFile()
                }}
              >
                <X data-icon="inline-start" />
                החלפת קובץ
              </Button>
            </>
          ) : (
            <>
              <div className="flex size-10 items-center justify-center rounded-lg bg-background shadow-xs ring-1 ring-border">
                <FileUp className="size-5 text-muted-foreground" />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">
                  גררו קובץ <span dir="ltr">famfin-batch.json</span> או לחצו
                  לבחירה
                </span>
                <span className="text-xs text-muted-foreground">
                  תומך בכל הסוגים:{' '}
                  <span dir="ltr" className="font-mono">
                    bank/v1 · brokerage/v1 · equity/v1 · pension/v1 · market/v1
                  </span>
                </span>
              </div>
            </>
          )}
        </div>

        {parsedBatch && summary && (
          <div className="flex flex-col gap-2.5 rounded-xl border bg-muted/20 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                תצוגה מקדימה (אומת מול הסכימה)
              </span>
              <Badge variant="secondary">
                {BATCH_KIND_LABELS[parsedBatch.kind]}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">סוג</span>
                <span dir="ltr" className="self-start font-mono text-xs">
                  {parsedBatch.kind}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">ספק</span>
                <span
                  dir="ltr"
                  className="self-start font-mono text-xs font-medium"
                >
                  {summary.provider}
                </span>
              </div>
            </div>
            <div className="border-t pt-2 text-xs text-muted-foreground">
              היקף:{' '}
              <span className="font-medium text-foreground">
                {summary.recordLabel}
              </span>
            </div>
          </div>
        )}
      </div>

      <SheetFooter className="flex-row justify-start border-t">
        <Button
          type="button"
          disabled={!parsedBatch || ingestBatch.isPending}
          onClick={() => void handleImport()}
        >
          {ingestBatch.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <FileUp data-icon="inline-start" />
          )}
          ייבוא ל־FamFin
        </Button>
        {receipt ? (
          <Button variant="ghost" onClick={onDone}>
            סיום
          </Button>
        ) : (
          <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
        )}
      </SheetFooter>
    </>
  )
}

function TabularPresetPanel({ onDone }: { onDone: () => void }) {
  const ingestBatch = useIngestFamfinBatch()
  const parseXlsx = useParseXlsxTable()

  const dataFileInputRef = useRef<HTMLInputElement | null>(null)
  const presetFileInputRef = useRef<HTMLInputElement | null>(null)

  const [isDragging, setIsDragging] = useState(false)
  const [fileMeta, setFileMeta] = useState<{
    name: string
    sizeLabel: string
  } | null>(null)
  const [table, setTable] = useState<ParsedDelimitedTable | null>(null)
  const [draft, setDraft] = useState<PresetDraft>(EMPTY_DRAFT)
  const [presetNotice, setPresetNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<IngestReceipt | null>(null)

  const headers = useMemo(
    () => (table ? table.headers.filter((h) => h.trim().length > 0) : []),
    [table],
  )

  function updateField<K extends keyof PresetDraft>(
    key: K,
    value: PresetDraft[K],
  ) {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  function updateColumn<K extends keyof PresetDraft['columns']>(
    key: K,
    value: string,
  ) {
    setDraft((prev) => ({
      ...prev,
      columns: { ...prev.columns, [key]: value },
    }))
  }

  function clearDataFile() {
    setFileMeta(null)
    setTable(null)
    setError(null)
    if (dataFileInputRef.current) dataFileInputRef.current.value = ''
  }

  async function handleDataFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setReceipt(null)
    setPresetNotice(null)

    const lower = file.name.toLowerCase()
    const isCsvOrTsv = lower.endsWith('.csv') || lower.endsWith('.tsv')
    const isXlsx = lower.endsWith('.xlsx')
    if (!isCsvOrTsv && !isXlsx) {
      setError('יש לבחור קובץ CSV, TSV או Excel (.xlsx).')
      return
    }

    try {
      let parsed: ParsedDelimitedTable
      if (isXlsx) {
        const buffer = await file.arrayBuffer()
        const base64 = arrayBufferToBase64(buffer)
        parsed = await parseXlsx.mutateAsync({ base64 })
      } else {
        const text = await file.text()
        parsed = parseDelimitedTable(text)
      }

      const validHeaders = parsed.headers.filter((h) => h.trim().length > 0)
      if (validHeaders.length === 0 || parsed.rows.length === 0) {
        setError('הקובץ ריק או שלא נמצאו בו כותרות עמודות ושורות נתונים.')
        return
      }

      setFileMeta({ name: file.name, sizeLabel: formatFileSize(file.size) })
      setTable(parsed)

      // Auto-guess columns only for currently empty mappings
      const guessed = guessInitialColumns(validHeaders)
      setDraft((prev) => {
        const nextCols = { ...prev.columns }
        for (const key of Object.keys(nextCols) as Array<
          keyof PresetDraft['columns']
        >) {
          const currentVal = nextCols[key]
          if (!currentVal || !validHeaders.includes(currentVal)) {
            nextCols[key] = guessed[key] ?? ''
          }
        }
        return {
          ...prev,
          amountMode:
            !prev.columns.amount &&
            !prev.columns.debit &&
            !prev.columns.credit &&
            guessed.amountMode
              ? guessed.amountMode
              : prev.amountMode,
          columns: nextCols,
        }
      })
    } catch (err) {
      clearDataFile()
      setError(
        formatValidationError(err, 'לא הצלחנו לקרוא את הקובץ. נסו לבחור שוב.'),
      )
    }
  }

  async function handleLoadPresetFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setPresetNotice(null)
    try {
      const text = await file.text()
      const raw: unknown = JSON.parse(text)
      const preset = importPresetSchema.parse(raw)
      setDraft({
        name: preset.name,
        provider: preset.provider,
        target: preset.target,
        accountKind: preset.accountKind,
        accountNumber: preset.accountNumber,
        currency: preset.currency,
        dateFormat: preset.dateFormat,
        amountMode: preset.amountMode,
        columns: {
          date: preset.columns.date,
          description: preset.columns.description,
          amount: preset.columns.amount ?? '',
          debit: preset.columns.debit ?? '',
          credit: preset.columns.credit ?? '',
          currency: preset.columns.currency ?? '',
          balance: preset.columns.balance ?? '',
          category: preset.columns.category ?? '',
          reference: preset.columns.reference ?? '',
          memo: preset.columns.memo ?? '',
          symbol: preset.columns.symbol ?? '',
          quantity: preset.columns.quantity ?? '',
          price: preset.columns.price ?? '',
          action: preset.columns.action ?? '',
        },
      })
      setPresetNotice(`נטענה תבנית: ${preset.name}`)
    } catch (err) {
      setError(
        formatValidationError(
          err,
          'קובץ התבנית אינו תואם לסכימת famfin.preset/v1.',
        ),
      )
    } finally {
      if (presetFileInputRef.current) presetFileInputRef.current.value = ''
    }
  }

  function handleSavePresetFile() {
    setError(null)
    try {
      const validated = importPresetSchema.parse(buildPresetInput(draft))
      const json = JSON.stringify(validated, null, 2)
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${validated.provider}.preset.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      setPresetNotice(`נשמרה תבנית ${validated.provider}.preset.json`)
    } catch (err) {
      setError(
        formatValidationError(
          err,
          'כדי לשמור תבנית, יש להזין מזהה ספק (למשל revolut) ולמפות לפחות עמודות תאריך ותיאור.',
        ),
      )
    }
  }

  const previewResult = useMemo(() => {
    if (!table) return null
    const candidate = buildPresetInput(draft)
    const parsedPreset = importPresetSchema.safeParse(candidate)
    if (!parsedPreset.success) {
      return {
        ok: false as const,
        reason: formatValidationError(parsedPreset.error, 'מיפוי חלקי'),
      }
    }
    const hasAmountMapping =
      draft.amountMode === 'debit_credit'
        ? Boolean(draft.columns.debit || draft.columns.credit)
        : Boolean(draft.columns.amount)
    if (!hasAmountMapping) {
      return {
        ok: false as const,
        reason:
          draft.amountMode === 'debit_credit'
            ? 'בחרו לפחות עמודת חובה או זכות'
            : 'בחרו עמודת סכום',
      }
    }

    try {
      const batch = applyImportPreset(table.rows, parsedPreset.data)
      if (batch.kind === 'bank/v1') {
        const txns = batch.payload.accounts[0]?.txns ?? []
        return {
          ok: true as const,
          totalCount: txns.length,
          rows: txns.slice(0, 3).map((t) => ({
            date: t.date,
            label: t.description || '—',
            amount: t.chargedAmount,
            currency: t.chargedCurrency,
          })),
        }
      }
      if (batch.kind === 'brokerage/v1') {
        const activities = batch.payload.accounts[0]?.activities ?? []
        return {
          ok: true as const,
          totalCount: activities.length,
          rows: activities.slice(0, 3).map((a) => ({
            date: a.date,
            label: a.symbol
              ? `${a.symbol} · ${a.activityType}`
              : a.description || a.activityType,
            amount: a.amount,
            currency: a.currency,
          })),
        }
      }
      return { ok: false as const, reason: 'סוג יעד לא נתמך' }
    } catch (err) {
      return {
        ok: false as const,
        reason: formatValidationError(err, 'שגיאה במיפוי השורות'),
      }
    }
  }, [table, draft])

  const canImport = Boolean(
    table && previewResult?.ok && previewResult.totalCount > 0,
  )

  async function handleImport() {
    if (!table) return
    setError(null)
    setReceipt(null)
    try {
      const preset = importPresetSchema.parse(buildPresetInput(draft))
      const batch = applyImportPreset(table.rows, preset)
      const result = await ingestBatch.mutateAsync(batch)
      setReceipt(result)
    } catch (err) {
      setError(
        formatValidationError(err, 'לא הצלחנו לייבא את הנתונים ל־FamFin.'),
      )
    }
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>שגיאה</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {receipt && <ReceiptAlert receipt={receipt} />}

        {presetNotice && !error && (
          <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs text-foreground">
            <span>{presetNotice}</span>
            <button
              type="button"
              aria-label="סגירת הודעה"
              onClick={() => setPresetNotice(null)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* Data file dropzone */}
        <input
          ref={dataFileInputRef}
          type="file"
          accept=".csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          onChange={(e) => void handleDataFile(e.target.files?.[0])}
        />
        <input
          ref={presetFileInputRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          onChange={(e) => void handleLoadPresetFile(e.target.files?.[0])}
        />

        {!table ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="בחירת קובץ CSV או Excel"
            onClick={() => dataFileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                dataFileInputRef.current?.click()
              }
            }}
            onDragEnter={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragOver={(e) => {
              e.preventDefault()
              if (!isDragging) setIsDragging(true)
            }}
            onDragLeave={(e) => {
              e.preventDefault()
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragging(false)
              }
            }}
            onDrop={(e) => {
              e.preventDefault()
              setIsDragging(false)
              void handleDataFile(e.dataTransfer.files?.[0])
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-border/80 bg-muted/20 hover:border-muted-foreground/50 hover:bg-muted/40',
            )}
          >
            <div className="flex size-10 items-center justify-center rounded-lg bg-background shadow-xs ring-1 ring-border">
              {parseXlsx.isPending ? (
                <Spinner className="size-5" />
              ) : (
                <FileSpreadsheet className="size-5 text-muted-foreground" />
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">
                {parseXlsx.isPending
                  ? 'קורא את קובץ ה־Excel…'
                  : 'גררו קובץ CSV, TSV או Excel (.xlsx) או לחצו לבחירה'}
              </span>
              <span className="text-xs text-muted-foreground">
                לאחר הטעינה תוכלו למפות עמודות או לטעון תבנית JSON מוכנה
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* Loaded file summary bar */}
            <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-col">
                  <span
                    dir="ltr"
                    className="truncate text-xs font-medium text-foreground"
                  >
                    {fileMeta?.name}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {table.rows.length.toLocaleString('he-IL')} שורות ·{' '}
                    {headers.length.toLocaleString('he-IL')} עמודות
                    {fileMeta ? ` · ${fileMeta.sizeLabel}` : ''}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearDataFile}
              >
                <X data-icon="inline-start" />
                החלפה
              </Button>
            </div>

            {/* Shareable JSON Preset toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
              <span className="text-xs font-medium text-muted-foreground">
                תבנית מיפוי (
                <span dir="ltr" className="font-mono">
                  famfin.preset/v1
                </span>
                )
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => presetFileInputRef.current?.click()}
                >
                  <Upload data-icon="inline-start" />
                  טעינת תבנית JSON
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={handleSavePresetFile}
                >
                  <Download data-icon="inline-start" />
                  שמירת תבנית JSON
                </Button>
              </div>
            </div>

            {/* Source & format metadata */}
            <FieldGroup className="gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="preset-provider">מזהה ספק</FieldLabel>
                  <Input
                    id="preset-provider"
                    dir="ltr"
                    placeholder="revolut, wise, leumi-csv"
                    value={draft.provider}
                    onChange={(e) => updateField('provider', e.target.value)}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="preset-target">יעד קליטה</FieldLabel>
                  <NativeSelect
                    id="preset-target"
                    value={draft.target}
                    onChange={(e) =>
                      updateField(
                        'target',
                        e.target.value as 'bank/v1' | 'brokerage/v1',
                      )
                    }
                  >
                    <option value="bank/v1">בנק / כרטיס (bank/v1)</option>
                    <option value="brokerage/v1">
                      ברוקראז׳ (brokerage/v1)
                    </option>
                  </NativeSelect>
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {draft.target === 'bank/v1' && (
                  <Field>
                    <FieldLabel htmlFor="preset-account-kind">
                      סוג חשבון
                    </FieldLabel>
                    <NativeSelect
                      id="preset-account-kind"
                      value={draft.accountKind}
                      onChange={(e) =>
                        updateField(
                          'accountKind',
                          e.target.value as 'bank' | 'card',
                        )
                      }
                    >
                      <option value="bank">בנק</option>
                      <option value="card">כרטיס אשראי</option>
                    </NativeSelect>
                  </Field>
                )}

                <Field
                  className={
                    draft.target === 'brokerage/v1' ? 'col-span-2' : undefined
                  }
                >
                  <FieldLabel htmlFor="preset-account-number">
                    מספר חשבון
                  </FieldLabel>
                  <Input
                    id="preset-account-number"
                    dir="ltr"
                    placeholder="default"
                    value={draft.accountNumber}
                    onChange={(e) =>
                      updateField('accountNumber', e.target.value)
                    }
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="preset-currency">מטבע ברירת מחדל</FieldLabel>
                  <NativeSelect
                    id="preset-currency"
                    dir="ltr"
                    value={draft.currency}
                    onChange={(e) => updateField('currency', e.target.value)}
                  >
                    <option value="ILS">ILS (₪)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </NativeSelect>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="preset-date-format">
                    פורמט תאריך
                  </FieldLabel>
                  <NativeSelect
                    id="preset-date-format"
                    dir="ltr"
                    value={draft.dateFormat}
                    onChange={(e) =>
                      updateField(
                        'dateFormat',
                        e.target.value as ImportPreset['dateFormat'],
                      )
                    }
                  >
                    <option value="auto">auto</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                    <option value="DD.MM.YYYY">DD.MM.YYYY</option>
                    <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                  </NativeSelect>
                </Field>

                <Field>
                  <FieldLabel htmlFor="preset-amount-mode">
                    שיטת סכום
                  </FieldLabel>
                  <NativeSelect
                    id="preset-amount-mode"
                    value={draft.amountMode}
                    onChange={(e) =>
                      updateField(
                        'amountMode',
                        e.target.value as ImportPreset['amountMode'],
                      )
                    }
                  >
                    <option value="signed">עמודה עם סימן (+/-)</option>
                    <option value="invert_sign">היפוך סימן</option>
                    <option value="debit_credit">
                      עמודות חובה / זכות נפרדות
                    </option>
                  </NativeSelect>
                </Field>
              </div>
            </FieldGroup>

            <Separator />

            {/* Required column mappings */}
            <div className="flex flex-col gap-3">
              <span className="text-xs font-medium text-muted-foreground">
                מיפוי עמודות חובה
              </span>
              <div className="grid grid-cols-2 gap-3">
                <ColumnSelectField
                  id="col-date"
                  label="תאריך *"
                  value={draft.columns.date}
                  headers={headers}
                  onChange={(v) => updateColumn('date', v)}
                />
                <ColumnSelectField
                  id="col-description"
                  label="תיאור *"
                  value={draft.columns.description}
                  headers={headers}
                  onChange={(v) => updateColumn('description', v)}
                />

                {draft.amountMode === 'debit_credit' ? (
                  <>
                    <ColumnSelectField
                      id="col-debit"
                      label="חובה (הוצאה)"
                      value={draft.columns.debit}
                      headers={headers}
                      onChange={(v) => updateColumn('debit', v)}
                    />
                    <ColumnSelectField
                      id="col-credit"
                      label="זכות (הכנסה)"
                      value={draft.columns.credit}
                      headers={headers}
                      onChange={(v) => updateColumn('credit', v)}
                    />
                  </>
                ) : (
                  <ColumnSelectField
                    id="col-amount"
                    label="סכום *"
                    value={draft.columns.amount}
                    headers={headers}
                    onChange={(v) => updateColumn('amount', v)}
                  />
                )}
              </div>
            </div>

            {draft.target === 'brokerage/v1' && (
              <>
                <Separator />
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    עמודות ברוקראז׳
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <ColumnSelectField
                      id="col-symbol"
                      label="סימול (Symbol)"
                      value={draft.columns.symbol}
                      headers={headers}
                      onChange={(v) => updateColumn('symbol', v)}
                    />
                    <ColumnSelectField
                      id="col-action"
                      label="סוג פעולה (Action)"
                      value={draft.columns.action}
                      headers={headers}
                      onChange={(v) => updateColumn('action', v)}
                    />
                    <ColumnSelectField
                      id="col-quantity"
                      label="כמות (Quantity)"
                      value={draft.columns.quantity}
                      headers={headers}
                      onChange={(v) => updateColumn('quantity', v)}
                    />
                    <ColumnSelectField
                      id="col-price"
                      label="מחיר (Price)"
                      value={draft.columns.price}
                      headers={headers}
                      onChange={(v) => updateColumn('price', v)}
                    />
                  </div>
                </div>
              </>
            )}

            <Separator />

            {/* Optional column mappings */}
            <div className="flex flex-col gap-3">
              <span className="text-xs font-medium text-muted-foreground">
                עמודות אופציונליות
              </span>
              <div className="grid grid-cols-2 gap-3">
                <ColumnSelectField
                  id="col-currency"
                  label="מטבע"
                  value={draft.columns.currency}
                  headers={headers}
                  onChange={(v) => updateColumn('currency', v)}
                />
                <ColumnSelectField
                  id="col-balance"
                  label="יתרה"
                  value={draft.columns.balance}
                  headers={headers}
                  onChange={(v) => updateColumn('balance', v)}
                />
                <ColumnSelectField
                  id="col-category"
                  label="קטגוריה"
                  value={draft.columns.category}
                  headers={headers}
                  onChange={(v) => updateColumn('category', v)}
                />
                <ColumnSelectField
                  id="col-reference"
                  label="אסמכתא"
                  value={draft.columns.reference}
                  headers={headers}
                  onChange={(v) => updateColumn('reference', v)}
                />
                <ColumnSelectField
                  id="col-memo"
                  label="הערה"
                  value={draft.columns.memo}
                  headers={headers}
                  onChange={(v) => updateColumn('memo', v)}
                />
              </div>
            </div>

            <Separator />

            {/* Live preview of first 3 mapped records */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  תצוגה מקדימה (3 רשומות ראשונות)
                </span>
                {previewResult?.ok && (
                  <Badge variant="secondary" className="tabular-nums">
                    {previewResult.totalCount.toLocaleString('he-IL')} רשומות
                    תקינות
                  </Badge>
                )}
              </div>

              {previewResult?.ok ? (
                previewResult.rows.length > 0 ? (
                  <div className="overflow-hidden rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="h-8 text-xs">תאריך</TableHead>
                          <TableHead className="h-8 text-xs">תיאור</TableHead>
                          <TableHead className="h-8 text-end text-xs">
                            סכום
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {previewResult.rows.map((row, idx) => (
                          <TableRow key={`${row.date}-${idx}`}>
                            <TableCell className="py-1.5 text-xs text-muted-foreground">
                              <Num>{row.date}</Num>
                            </TableCell>
                            <TableCell className="max-w-44 truncate py-1.5 text-xs">
                              {row.label}
                            </TableCell>
                            <TableCell className="py-1.5 text-end text-xs font-medium">
                              <Num>
                                {row.amount.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                {row.currency}
                              </Num>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="rounded-lg border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                    לא נמצאו שורות תקינות עם פורמט התאריך והסכום שנבחרו. בדקו את
                    מיפוי העמודות.
                  </div>
                )
              ) : (
                <div className="rounded-lg border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                  {previewResult?.reason ??
                    'הזינו מזהה ספק ובחרו עמודות תאריך, תיאור וסכום לתצוגה מקדימה.'}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <SheetFooter className="flex-row justify-start border-t">
        <Button
          type="button"
          disabled={!canImport || ingestBatch.isPending}
          onClick={() => void handleImport()}
        >
          {ingestBatch.isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <FileUp data-icon="inline-start" />
          )}
          ייבוא ל־FamFin
        </Button>
        {receipt ? (
          <Button variant="ghost" onClick={onDone}>
            סיום
          </Button>
        ) : (
          <SheetClose render={<Button variant="ghost" />}>ביטול</SheetClose>
        )}
      </SheetFooter>
    </>
  )
}

function ColumnSelectField({
  id,
  label,
  value,
  headers,
  onChange,
}: {
  id: string
  label: string
  value: string
  headers: ReadonlyArray<string>
  onChange: (value: string) => void
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">— ללא —</option>
        {headers.map((header) => (
          <option key={header} value={header}>
            {header}
          </option>
        ))}
      </NativeSelect>
    </Field>
  )
}
