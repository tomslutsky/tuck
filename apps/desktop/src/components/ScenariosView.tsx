import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  SUPPORTED_ISRAEL_TAX_YEARS,
  calculateIsraeliIncomeTax,
} from '@famfin/shared'
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { z } from 'zod'
import { Disclosure } from '~/components/Disclosure'
import { IsraeliTaxSimulatorDialog } from '~/components/IsraeliTaxSimulatorDialog'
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
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { formatShortDate, formatWholeCurrency } from '~/lib/format'
import {
  useDeleteScenario,
  usePlanningProfile,
  useScenarioComparison,
  useUpdatePlanningProfile,
  useUpsertScenario,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type {
  PlanningProfileDto,
  ScenarioProjectionResultDto,
} from '@famfin/backend'

const LINE_COLORS = [
  'oklch(0.6 0.118 184.704)', // baseline (teal)
  'oklch(0.546 0.245 262.881)', // option 1 (indigo)
  'oklch(0.666 0.179 58.318)', // option 2 (amber)
  'oklch(0.606 0.25 292.717)', // option 3 (violet)
  'oklch(0.62 0.2 25)', // option 4 (coral)
]

function formatSignedIls(amount: number) {
  if (Math.abs(amount) < 1) return '₪0'
  const sign = amount > 0 ? '+' : '−'
  return `${sign}${formatWholeCurrency(Math.abs(amount))}`
}

function openAssistant() {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'j', metaKey: true, bubbles: true }),
  )
}

export function ScenariosView() {
  const [usdShock, setUsdShock] = useState(false)
  const [stockShock, setStockShock] = useState(false)
  const [includeFutureRsu, setIncludeFutureRsu] = useState(false)
  const [targetAmountText, setTargetAmountText] = useState('')
  const [showStressBar, setShowStressBar] = useState(false)
  const [profileSheetOpen, setProfileSheetOpen] = useState(false)
  const [taxSimulatorOpen, setTaxSimulatorOpen] = useState(false)
  const [scenarioSheetOpen, setScenarioSheetOpen] = useState(false)
  const [editingScenario, setEditingScenario] =
    useState<ScenarioProjectionResultDto | null>(null)

  const parsedTargetAmount = useMemo(() => {
    const trimmed = targetAmountText.trim().replace(/,/g, '')
    if (!trimmed) return undefined
    const num = Number(trimmed)
    return Number.isFinite(num) && num > 0 ? num : undefined
  }, [targetAmountText])

  const comparison = useScenarioComparison({
    usdIlsShockPct: usdShock ? -10 : 0,
    employerStockShockPct: stockShock ? -30 : 0,
    includeFutureRsuVesting: includeFutureRsu,
    targetAmountIls: parsedTargetAmount,
  })
  const { data: profile } = usePlanningProfile()
  const deleteScenario = useDeleteScenario()

  const chartData = useMemo(() => {
    const data = comparison.data
    if (!data) return []
    const all = [data.baseline, ...data.scenarios.slice(0, 4)]
    const len = data.baseline.series.length
    const rows: Array<Record<string, string | number>> = []
    for (let i = 0; i < len; i += 3) {
      const point = data.baseline.series[i]!
      const row: Record<string, string | number> = {
        month: point.month,
        label:
          i === 0
            ? 'היום'
            : i % 12 === 0
              ? `שנה ${i / 12}`
              : `${i} ח׳`,
      }
      for (const s of all) {
        row[s.id] = Math.round(s.series[i]?.spendableLiquidNetIls ?? 0)
      }
      rows.push(row)
    }
    return rows
  }, [comparison.data])

  if (comparison.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>לא ניתן לטעון את ההשוואות</AlertTitle>
        <AlertDescription>
          בדקו את חיבורי המקורות או נסו לרענן את המסך.
        </AlertDescription>
      </Alert>
    )
  }

  if (!comparison.data) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    )
  }

  const data = comparison.data
  const hasAlternatives = data.scenarios.length > 0
  const allColumns = [data.baseline, ...data.scenarios]
  const totalMonthlyOutflow =
    data.assumptions.baselineOperatingSpendingIls +
    data.assumptions.baselineEarmarksMonthlyIls
  const activeStressCount =
    Number(usdShock) +
    Number(stockShock) +
    Number(includeFutureRsu) +
    Number(parsedTargetAmount !== undefined)

  return (
    <div className="flex flex-col gap-6">
      {/* ================================================================= */}
      {/* STATE 1: No saved alternatives yet — clear baseline + invitation   */}
      {/* ================================================================= */}
      {!hasAlternatives ? (
        <>
          {/* Baseline starting point — full-width calm editorial strip */}
          <section className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5 @lg/page:px-7">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-medium">
                  נקודת המוצא שלכם היום (להישאר במצב הקיים)
                </h2>
                <p className="text-xs text-muted-foreground">
                  כל תרחיש שתיצרו יושווה אוטומטית מול המספרים האמיתיים האלה.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTaxSimulatorOpen(true)}
                >
                  <Calculator data-icon="inline-start" />
                  סימולטור מס ישראלי
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setProfileSheetOpen(true)}
                >
                  <SlidersHorizontal data-icon="inline-start" />
                  הנחות מס ותכנון
                </Button>
              </div>
            </div>

            <div className="grid divide-y @xl/page:grid-cols-3 @xl/page:divide-x @xl/page:divide-y-0">
              <div className="flex flex-col gap-1 px-5 py-5 @lg/page:px-7">
                <span className="text-xs text-muted-foreground">
                  הון נזיל פנוי (אחרי מס וכרית חירום)
                </span>
                <bdi
                  dir="ltr"
                  className="w-fit text-2xl font-semibold tracking-tight tabular-nums"
                >
                  {formatWholeCurrency(
                    data.assumptions.startingSpendableNetIls,
                  )}
                </bdi>
                <span className="text-xs text-muted-foreground">
                  בעוד 5 שנים (ללא שינוי):{' '}
                  <bdi dir="ltr" className="font-medium text-foreground">
                    {formatWholeCurrency(data.baseline.year5LiquidNetIls)}
                  </bdi>
                </span>
              </div>

              <div className="flex flex-col gap-1 px-5 py-5 @lg/page:px-7">
                <span className="text-xs text-muted-foreground">
                  יתרת שפל צפויה בעו״ש (90 יום)
                </span>
                <div className="flex items-center gap-2">
                  <bdi
                    dir="ltr"
                    className={cn(
                      'w-fit text-2xl font-semibold tracking-tight tabular-nums',
                      data.baseline.cashFloor90d.breachesFloor &&
                        'text-destructive',
                    )}
                  >
                    {formatWholeCurrency(
                      data.baseline.cashFloor90d.lowestBalanceIls,
                    )}
                  </bdi>
                  <Badge
                    variant={
                      data.baseline.cashFloor90d.breachesFloor
                        ? 'destructive'
                        : 'secondary'
                    }
                    className="text-[11px]"
                  >
                    {data.baseline.cashFloor90d.breachesFloor
                      ? 'מתחת לרצפה'
                      : 'מעל הרצפה'}
                  </Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  בתאריך{' '}
                  {formatShortDate(data.baseline.cashFloor90d.lowestBalanceDate)}
                  {data.assumptions.emergencyFloorIls > 0
                    ? ` · רצפת חירום ${formatWholeCurrency(data.assumptions.emergencyFloorIls)}`
                    : ' · טרם הוגדרה רצפת חירום'}
                </span>
              </div>

              <div className="flex flex-col gap-1 px-5 py-5 @lg/page:px-7">
                <span className="text-xs text-muted-foreground">
                  קצב צבירה חודשי להון
                </span>
                <bdi
                  dir="ltr"
                  className={cn(
                    'w-fit text-2xl font-semibold tracking-tight tabular-nums',
                    data.baseline.steadyStateMonthlySurplusIls < 0 &&
                      'text-destructive',
                  )}
                >
                  {formatSignedIls(data.baseline.steadyStateMonthlySurplusIls)}
                </bdi>
                <span className="text-xs text-muted-foreground">
                  הכנסה{' '}
                  <bdi dir="ltr">
                    {formatWholeCurrency(
                      data.assumptions.baselineMonthlyIncomeIls,
                    )}
                  </bdi>{' '}
                  פחות הוצאות{' '}
                  <bdi dir="ltr">
                    {formatWholeCurrency(totalMonthlyOutflow)}
                  </bdi>
                  {data.baseline.steadyStateMonthlySurplusIls < 0 && (
                    <>
                      {' · '}
                      <Link
                        to="/cashflow"
                        className="text-foreground underline underline-offset-2"
                      >
                        עדכון בתזרים
                      </Link>
                    </>
                  )}
                </span>
              </div>
            </div>
          </section>

          {/* Clean invitation to create the first comparison */}
          <section className="rounded-xl border bg-card px-5 py-8 @lg/page:px-7">
            <div className="mx-auto flex max-w-xl flex-col items-center gap-4 text-center">
              <div className="flex flex-col gap-1.5">
                <h2 className="text-lg font-semibold tracking-tight">
                  רוצים לבדוק החלטה מול המצב הקיים?
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  אין צורך למלא טפסים. פתחו את העוזר ותארו את האפשרות במילים
                  שלכם — למשל דירה עם שכר דירה גבוה יותר, חצי שנה הפסקה מעבודה
                  או הוצאה חד־פעמית. העוזר יחשב את המס, יבדוק את כרית הביטחון
                  וישמור את ההשוואה כאן.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Button onClick={openAssistant}>
                  <Sparkles data-icon="inline-start" />
                  בנה השוואה עם העוזר (⌘J)
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setEditingScenario(null)
                    setScenarioSheetOpen(true)
                  }}
                >
                  <Plus data-icon="inline-start" />
                  הזנה ידנית
                </Button>
              </div>

              <p className="pt-2 text-xs text-muted-foreground">
                דוגמה ל־⌘J: &quot;תשווה דירה ב־8,500 ₪, ארנונה 600 ₪, מעבר
                ביולי ועלות מעבר 6,000 ₪ מול להישאר&quot;
              </p>
            </div>
          </section>
        </>
      ) : (
        /* ================================================================= */
        /* STATE 2: Active Comparison Matrix + 5-Year Trajectory             */
        /* ================================================================= */
        <>
          {/* Single clean toolbar — zero duplicate buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={openAssistant}>
                <Sparkles data-icon="inline-start" />
                הוסף או עדכן עם העוזר (⌘J)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingScenario(null)
                  setScenarioSheetOpen(true)
                }}
              >
                <Plus data-icon="inline-start" />
                הוספה ידנית
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={
                  showStressBar || activeStressCount > 0 ? 'secondary' : 'ghost'
                }
                onClick={() => setShowStressBar((v) => !v)}
              >
                רגישות ויעד
                {activeStressCount > 0 && (
                  <Badge variant="default" className="ms-1.5 px-1.5 text-[10px]">
                    {activeStressCount}
                  </Badge>
                )}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setTaxSimulatorOpen(true)}
              >
                <Calculator data-icon="inline-start" />
                סימולטור מס ישראלי
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setProfileSheetOpen(true)}
              >
                <SlidersHorizontal data-icon="inline-start" />
                הנחות מס
              </Button>
            </div>
          </div>

          {/* On-demand stress & ad-hoc target bar */}
          {(showStressBar || activeStressCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  מבחני רגישות:
                </span>
                <Button
                  size="xs"
                  variant={usdShock ? 'default' : 'outline'}
                  onClick={() => setUsdShock((v) => !v)}
                >
                  דולר −10%
                </Button>
                <Button
                  size="xs"
                  variant={stockShock ? 'default' : 'outline'}
                  onClick={() => setStockShock((v) => !v)}
                >
                  מניית מעסיק −30%
                </Button>
                <Button
                  size="xs"
                  variant={includeFutureRsu ? 'default' : 'outline'}
                  onClick={() => setIncludeFutureRsu((v) => !v)}
                >
                  כולל RSU עתידי
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="adhoc-target-input"
                  className="text-xs text-muted-foreground"
                >
                  בדיקת יעד נזילות (₪):
                </label>
                <Input
                  id="adhoc-target-input"
                  type="number"
                  min="0"
                  step="10000"
                  dir="ltr"
                  placeholder="לדוגמה 600000"
                  className="h-7 w-32 text-xs tabular-nums"
                  value={targetAmountText}
                  onChange={(e) => setTargetAmountText(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Side-by-side Comparison Matrix */}
          <section className="overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-48 ps-5">מדד להשוואה</TableHead>
                  {allColumns.map((col, idx) => (
                    <TableHead key={col.id} className="min-w-48 align-top py-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-0.5">
                          <span className="flex items-center gap-2 font-semibold text-foreground">
                            <span
                              aria-hidden
                              className="size-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  LINE_COLORS[idx % LINE_COLORS.length],
                              }}
                            />
                            {col.name}
                          </span>
                          {col.notes && (
                            <span className="text-[11px] font-normal text-muted-foreground">
                              {col.notes}
                            </span>
                          )}
                        </div>
                        {col.kind !== 'baseline' && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label="עריכת תרחיש"
                              onClick={() => {
                                setEditingScenario(col)
                                setScenarioSheetOpen(true)
                              }}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label="מחיקת תרחיש"
                              onClick={() =>
                                void deleteScenario.mutateAsync({ id: col.id })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        )}
                      </div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Row 1: 90-day cash floor */}
                <TableRow>
                  <TableCell className="ps-5 text-xs font-medium text-muted-foreground">
                    יתרת שפל בעו״ש (90 יום)
                  </TableCell>
                  {allColumns.map((col) => {
                    const f = col.cashFloor90d
                    return (
                      <TableCell key={col.id} className="py-3.5">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <bdi
                              dir="ltr"
                              className={cn(
                                'font-semibold tabular-nums',
                                f.breachesFloor && 'text-destructive',
                              )}
                            >
                              {formatWholeCurrency(f.lowestBalanceIls)}
                            </bdi>
                            {f.breachesFloor ? (
                              <Badge
                                variant="destructive"
                                className="gap-1 text-[10px]"
                              >
                                <AlertTriangle className="size-3" />
                                חריגה
                              </Badge>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="gap-1 text-[10px]"
                              >
                                <CheckCircle2 className="size-3" />
                                תקין
                              </Badge>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {formatShortDate(f.lowestBalanceDate)} · מרווח{' '}
                            <bdi dir="ltr">
                              {formatSignedIls(f.minMarginAboveFloorIls)}
                            </bdi>
                          </span>
                        </div>
                      </TableCell>
                    )
                  })}
                </TableRow>

                {/* Row 2: Monthly housing delta */}
                <TableRow>
                  <TableCell className="ps-5 text-xs font-medium text-muted-foreground">
                    שינוי חודשי בדיור
                  </TableCell>
                  {allColumns.map((col) => (
                    <TableCell key={col.id} className="py-3">
                      {col.kind === 'baseline' ? (
                        <span className="text-xs text-muted-foreground">
                          ללא שינוי
                        </span>
                      ) : (
                        <bdi
                          dir="ltr"
                          className={cn(
                            'font-medium tabular-nums',
                            col.monthlyHousingDeltaIls > 0
                              ? 'text-destructive'
                              : col.monthlyHousingDeltaIls < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : undefined,
                          )}
                        >
                          {formatSignedIls(-col.monthlyHousingDeltaIls)} / חודש
                        </bdi>
                      )}
                    </TableCell>
                  ))}
                </TableRow>

                {/* Row 3: Monthly wealth surplus */}
                <TableRow>
                  <TableCell className="ps-5 text-xs font-medium text-muted-foreground">
                    קצב צבירה חודשי להון
                  </TableCell>
                  {allColumns.map((col) => (
                    <TableCell key={col.id} className="py-3">
                      <bdi
                        dir="ltr"
                        className={cn(
                          'font-semibold tabular-nums',
                          col.steadyStateMonthlySurplusIls < 0 &&
                            'text-destructive',
                        )}
                      >
                        {formatSignedIls(col.steadyStateMonthlySurplusIls)}
                      </bdi>
                    </TableCell>
                  ))}
                </TableRow>

                {/* Rows 4–6: 1y, 3y, 5y net-of-tax liquid wealth */}
                {(
                  [
                    {
                      label: 'הון נזיל בעוד שנה',
                      val: (c: ScenarioProjectionResultDto) =>
                        c.year1LiquidNetIls,
                      diff: (c: ScenarioProjectionResultDto) =>
                        c.year1DiffVsBaselineIls,
                    },
                    {
                      label: 'הון נזיל בעוד 3 שנים',
                      val: (c: ScenarioProjectionResultDto) =>
                        c.year3LiquidNetIls,
                      diff: (c: ScenarioProjectionResultDto) =>
                        c.year3DiffVsBaselineIls,
                    },
                    {
                      label: 'הון נזיל בעוד 5 שנים',
                      val: (c: ScenarioProjectionResultDto) =>
                        c.year5LiquidNetIls,
                      diff: (c: ScenarioProjectionResultDto) =>
                        c.year5DiffVsBaselineIls,
                    },
                  ] as const
                ).map((row) => (
                  <TableRow key={row.label}>
                    <TableCell className="ps-5 text-xs font-medium text-muted-foreground">
                      {row.label}
                    </TableCell>
                    {allColumns.map((col) => {
                      const d = row.diff(col)
                      return (
                        <TableCell key={col.id} className="py-3">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <bdi dir="ltr" className="font-medium tabular-nums">
                              {formatWholeCurrency(row.val(col))}
                            </bdi>
                            {col.kind !== 'baseline' && Math.abs(d) >= 1 && (
                              <bdi
                                dir="ltr"
                                className={cn(
                                  'text-xs tabular-nums',
                                  d < 0
                                    ? 'text-destructive'
                                    : 'text-emerald-600 dark:text-emerald-400',
                                )}
                              >
                                ({formatSignedIls(d)})
                              </bdi>
                            )}
                          </div>
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}

                {/* Optional milestone row when ad-hoc target is entered */}
                {parsedTargetAmount !== undefined && (
                  <TableRow>
                    <TableCell className="ps-5 text-xs font-medium text-muted-foreground">
                      הגעה ל־
                      <bdi dir="ltr">
                        {formatWholeCurrency(parsedTargetAmount)}
                      </bdi>
                    </TableCell>
                    {allColumns.map((col) => (
                      <TableCell key={col.id} className="py-3 font-medium">
                        {col.milestone?.monthsToTarget !== null &&
                        col.milestone?.monthsToTarget !== undefined
                          ? col.milestone.monthsToTarget === 0
                            ? 'הושג היום'
                            : `${col.milestone.monthsToTarget} חודשים (${col.milestone.projectedTargetMonth})`
                          : `פער של ${formatWholeCurrency(col.milestone?.gapAtHorizonIls ?? 0)}`}
                      </TableCell>
                    ))}
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </section>

          {/* 5-year trajectory chart */}
          {chartData.length > 1 && (
            <section className="rounded-xl border bg-card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">
                  מסלול הון נזיל פנוי (אחרי מס, 5 שנים)
                </h3>
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  {allColumns.slice(0, 5).map((col, idx) => (
                    <span key={col.id} className="flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className="size-2 rounded-full"
                        style={{
                          backgroundColor:
                            LINE_COLORS[idx % LINE_COLORS.length],
                        }}
                      />
                      {col.name}
                    </span>
                  ))}
                </div>
              </div>
              <div className="h-60 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 16, left: 16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v: number) =>
                        `₪${Math.round(v / 1000).toLocaleString('he-IL')}k`
                      }
                    />
                    <RechartsTooltip
                      formatter={(value: unknown, name: unknown) => {
                        const col = allColumns.find(
                          (c) => c.id === String(name),
                        )
                        return [
                          formatWholeCurrency(Number(value ?? 0)),
                          col?.name ?? String(name),
                        ]
                      }}
                    />
                    {allColumns.slice(0, 5).map((col, idx) => (
                      <Line
                        key={col.id}
                        type="monotone"
                        dataKey={col.id}
                        name={col.id}
                        stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                        strokeWidth={col.kind === 'baseline' ? 2.5 : 2}
                        strokeDasharray={
                          col.kind === 'baseline' ? undefined : '5 3'
                        }
                        dot={false}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </>
      )}

      {/* Collapsible assumptions & caveats (quiet, out of the way) */}
      <div className="rounded-xl border bg-card px-5 py-1.5">
        <Disclosure
          title={
            <span className="text-xs font-medium text-muted-foreground">
              הנחות הבסיס והסתייגויות ({data.caveats.length})
            </span>
          }
        >
          <div className="flex flex-col gap-2 pb-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>
                הכנסה חודשית בבסיס:{' '}
                <bdi dir="ltr" className="font-medium text-foreground">
                  {formatWholeCurrency(
                    data.assumptions.baselineMonthlyIncomeIls,
                  )}
                </bdi>
              </span>
              <span>
                הוצאות שוטפות + מעטפות:{' '}
                <bdi dir="ltr" className="font-medium text-foreground">
                  {formatWholeCurrency(totalMonthlyOutflow)}
                </bdi>
              </span>
              <span>
                רצפת חירום:{' '}
                <bdi dir="ltr" className="font-medium text-foreground">
                  {formatWholeCurrency(data.assumptions.emergencyFloorIls)}
                </bdi>
              </span>
              <Link
                to="/cashflow"
                className="text-foreground underline underline-offset-2"
              >
                עריכת נתוני תזרים
              </Link>
            </div>
            {data.caveats.length > 0 && (
              <ul className="list-disc space-y-0.5 ps-4">
                {data.caveats.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        </Disclosure>
      </div>

      <PlanningProfileSheet
        open={profileSheetOpen}
        profile={profile ?? null}
        onOpenChange={setProfileSheetOpen}
      />

      <IsraeliTaxSimulatorDialog
        open={taxSimulatorOpen}
        profile={profile ?? null}
        onOpenChange={setTaxSimulatorOpen}
      />

      <ScenarioEditSheet
        open={scenarioSheetOpen}
        scenario={editingScenario}
        defaultCurrentRent={profile?.currentMonthlyRent ?? null}
        onOpenChange={setScenarioSheetOpen}
      />
    </div>
  )
}

const profileSchema = z.object({
  annualGrossSalaryInput: z.string().refine((v) => {
    if (v.trim() === '') return true
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'סכום חיובי או ריק'),
  taxCreditPoints: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 30
  }, 'ערך בין 0 ל-30'),
  taxYear: z.string(),
  marginalTaxRatePct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 70
  }, 'שיעור בין 0 ל-70'),
  includeSurtax: z.boolean(),
  capitalGainsTaxRatePct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 60
  }, 'שיעור בין 0 ל-60'),
  gemelEffectiveTaxRatePct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 50
  }, 'שיעור בין 0 ל-50'),
  currentMonthlyRent: z.string().refine((v) => {
    if (v.trim() === '') return true
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'סכום חיובי או ריק'),
})

function PlanningProfileSheet({
  open,
  profile,
  onOpenChange,
}: {
  open: boolean
  profile: PlanningProfileDto | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>הנחות מס ותכנון</SheetTitle>
        </SheetHeader>
        {open && (
          <PlanningProfileForm
            key={profile?.updatedAt ?? 'default'}
            profile={profile}
            onSaved={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PlanningProfileForm({
  profile,
  onSaved,
}: {
  profile: PlanningProfileDto | null
  onSaved: () => void
}) {
  const updateProfile = useUpdatePlanningProfile()
  const [salaryCadence, setSalaryCadence] = useState<'annual' | 'monthly'>(
    'annual',
  )

  const form = useForm({
    defaultValues: {
      annualGrossSalaryInput:
        profile?.annualGrossSalaryIls !== null &&
        profile?.annualGrossSalaryIls !== undefined
          ? String(profile.annualGrossSalaryIls)
          : '',
      taxCreditPoints: String(profile?.taxCreditPoints ?? 2.25),
      taxYear: String(profile?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR),
      marginalTaxRatePct: String(profile?.marginalTaxRatePct ?? 47),
      includeSurtax: profile?.includeSurtax ?? false,
      capitalGainsTaxRatePct: String(profile?.capitalGainsTaxRatePct ?? 25),
      gemelEffectiveTaxRatePct: String(profile?.gemelEffectiveTaxRatePct ?? 10),
      currentMonthlyRent:
        profile?.currentMonthlyRent !== null &&
        profile?.currentMonthlyRent !== undefined
          ? String(profile.currentMonthlyRent)
          : '',
    },
    validators: { onSubmit: profileSchema },
    onSubmit: async ({ value }) => {
      const rawSalary = value.annualGrossSalaryInput.trim()
      const annualGrossSalaryIls =
        rawSalary === ''
          ? null
          : salaryCadence === 'monthly'
            ? Math.round(Number(rawSalary) * 12)
            : Number(rawSalary)
      await updateProfile.mutateAsync({
        annualGrossSalaryIls,
        taxCreditPoints: Number(value.taxCreditPoints),
        taxYear: Number(value.taxYear) || DEFAULT_ISRAEL_TAX_YEAR,
        marginalTaxRatePct: Number(value.marginalTaxRatePct),
        includeSurtax: value.includeSurtax,
        capitalGainsTaxRatePct: Number(value.capitalGainsTaxRatePct),
        gemelEffectiveTaxRatePct: Number(value.gemelEffectiveTaxRatePct),
        currentMonthlyRent:
          value.currentMonthlyRent.trim() === ''
            ? null
            : Number(value.currentMonthlyRent),
      })
      onSaved()
    },
  })

  const switchSalaryCadence = (next: 'annual' | 'monthly') => {
    if (next === salaryCadence) return
    const current = form.getFieldValue('annualGrossSalaryInput').trim()
    if (current !== '') {
      const num = Number(current)
      if (Number.isFinite(num) && num >= 0) {
        const converted =
          next === 'monthly' ? Math.round(num / 12) : Math.round(num * 12)
        form.setFieldValue('annualGrossSalaryInput', String(converted))
      }
    }
    setSalaryCadence(next)
  }

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <form
          id="planning-profile-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <FieldGroup>
            <form.Field
              name="annualGrossSalaryInput"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor={field.name}>
                        שכר ברוטו ({salaryCadence === 'annual' ? 'שנתי' : 'חודשי'}
                        , ₪)
                      </FieldLabel>
                      <ToggleGroup
                        value={[salaryCadence]}
                        variant="outline"
                        size="sm"
                        spacing={0}
                        onValueChange={(vals) => {
                          const next = vals[0] as
                            | 'annual'
                            | 'monthly'
                            | undefined
                          if (next) switchSalaryCadence(next)
                        }}
                      >
                        <ToggleGroupItem value="annual">שנתי</ToggleGroupItem>
                        <ToggleGroupItem value="monthly">חודשי</ToggleGroupItem>
                      </ToggleGroup>
                    </div>
                    <Input
                      id={field.name}
                      type="number"
                      step={salaryCadence === 'annual' ? '10000' : '1000'}
                      dir="ltr"
                      placeholder={
                        salaryCadence === 'annual'
                          ? 'לדוגמה 480000'
                          : 'לדוגמה 40000'
                      }
                      aria-invalid={isInvalid || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      כאשר מוזן שכר ברוטו, מנוע המס הישראלי מחשב אוטומטית מדרגות
                      ומס יסף מדויקים להון הנקי. השאירו ריק לשימוש באחוזים
                      ידניים.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <form.Field
                name="taxCreditPoints"
                children={(field) => {
                  const isInvalid =
                    field.state.meta.isTouched && !field.state.meta.isValid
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
                      <FieldDescription>
                        ברירת מחדל 2.25 לתושב ישראל.
                      </FieldDescription>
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

            <form.Subscribe
              selector={(state) => ({
                salaryInput: state.values.annualGrossSalaryInput,
                creditPoints: state.values.taxCreditPoints,
                taxYear: state.values.taxYear,
              })}
              children={({ salaryInput, creditPoints, taxYear }) => {
                const raw = salaryInput.trim()
                const parsed = Number(raw)
                if (raw === '' || !Number.isFinite(parsed) || parsed <= 0) {
                  return null
                }
                const annualGrossIls =
                  salaryCadence === 'monthly' ? parsed * 12 : parsed
                const pts = Number(creditPoints)
                const summary = calculateIsraeliIncomeTax({
                  taxYear: Number(taxYear) || DEFAULT_ISRAEL_TAX_YEAR,
                  annualGrossIls,
                  creditPoints: Number.isFinite(pts) && pts >= 0 ? pts : 2.25,
                })

                return (
                  <Card size="sm">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2 text-sm">
                        <span>תצוגה מקדימה — מנוע מס ישראלי</span>
                        <Badge variant="secondary" className="tabular-nums">
                          מדרגה {summary.marginalIncomeTaxRatePct}%
                        </Badge>
                      </CardTitle>
                      <CardDescription>
                        נטו חודשי משוער:{' '}
                        <bdi dir="ltr" className="font-medium text-foreground">
                          {formatWholeCurrency(summary.netMonthlyIls)}
                        </bdi>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          מס אפקטיבי כולל (מס הכנסה + ב״ל + בריאות)
                        </span>
                        <span className="font-medium tabular-nums">
                          {summary.effectiveTaxRatePct}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          מס שולי משולב על השקל הבא
                        </span>
                        <span className="font-medium tabular-nums">
                          {summary.marginalCombinedRatePct}%
                        </span>
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          {summary.aboveSurtaxThresholdIls > 0
                            ? 'מעל תקרת מס יסף'
                            : 'מרחק מתקרת מס יסף (₪721,560)'}
                        </span>
                        <Badge
                          variant={
                            summary.aboveSurtaxThresholdIls > 0
                              ? 'destructive'
                              : 'outline'
                          }
                          className="tabular-nums"
                        >
                          <bdi dir="ltr">
                            {formatWholeCurrency(
                              summary.aboveSurtaxThresholdIls > 0
                                ? summary.aboveSurtaxThresholdIls
                                : summary.distanceToSurtaxThresholdIls,
                            )}
                          </bdi>
                        </Badge>
                      </div>
                    </CardContent>
                  </Card>
                )
              }}
            />

            <Separator />

            <form.Field
              name="marginalTaxRatePct"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      מס שולי לחלק הפירותי ב-RSU (%)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="1"
                      dir="ltr"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      ברירת מחדל 47% (ביטוח לאומי 0% מעל תקרת ~49K ₪/חודש).
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="includeSurtax"
              children={(field) => (
                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      כלול מס יסף (תיקון 277)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      מוסיף 3% על הכנסה פירותית ו־5% על רווחי הון מעל התקרה.
                    </span>
                  </div>
                  <Switch
                    checked={field.state.value}
                    onCheckedChange={(checked) => field.handleChange(checked)}
                  />
                </div>
              )}
            />

            <form.Field
              name="capitalGainsTaxRatePct"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      מס רווחי הון ריאלי (IBKR ו-102) (%)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="1"
                      dir="ltr"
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
              name="gemelEffectiveTaxRatePct"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      מס אפקטיבי מוערך בגמל להשקעה (%)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="1"
                      dir="ltr"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      מכיוון שקבצי המסלקה אינם כוללים את סכום ההפקדה המקורי.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />

            <form.Field
              name="currentMonthlyRent"
              children={(field) => {
                const isInvalid =
                  field.state.meta.isTouched && !field.state.meta.isValid
                return (
                  <Field data-invalid={isInvalid || undefined}>
                    <FieldLabel htmlFor={field.name}>
                      שכר דירה חודשי נוכחי (₪, אופציונלי)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="100"
                      dir="ltr"
                      placeholder="לדוגמה 6700"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                    <FieldDescription>
                      מאפשר להזין שכר דירה מוחלט במודעה במקום הפרש.
                    </FieldDescription>
                    {isInvalid && (
                      <FieldError errors={field.state.meta.errors} />
                    )}
                  </Field>
                )
              }}
            />
          </FieldGroup>
        </form>
      </div>
      <SheetFooter className="border-t">
        <SheetClose render={<Button variant="outline">ביטול</Button>} />
        <Button
          type="submit"
          form="planning-profile-form"
          disabled={updateProfile.isPending}
        >
          {updateProfile.isPending && <Spinner data-icon="inline-start" />}
          שמירה
        </Button>
      </SheetFooter>
    </>
  )
}

const scenarioFormSchema = z.object({
  name: z.string().trim().min(1, 'יש להזין שם לתרחיש').max(100),
  monthlyRentDeltaIls: z.string(),
  monthlyArnonaDeltaIls: z.string(),
  moveDate: z.string(),
  oneOffMoveCostIls: z.string(),
  newDepositIls: z.string(),
  oldDepositRefundIls: z.string(),
  notes: z.string().max(500),
})

function ScenarioEditSheet({
  open,
  scenario,
  defaultCurrentRent,
  onOpenChange,
}: {
  open: boolean
  scenario: ScenarioProjectionResultDto | null
  defaultCurrentRent: number | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b pe-12">
          <SheetTitle>
            {scenario ? 'עריכת תרחיש' : 'הוספת תרחיש חדש'}
          </SheetTitle>
        </SheetHeader>
        {open && (
          <ScenarioEditForm
            key={scenario?.id ?? 'new'}
            scenario={scenario}
            defaultCurrentRent={defaultCurrentRent}
            onSaved={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ScenarioEditForm({
  scenario,
  defaultCurrentRent,
  onSaved,
}: {
  scenario: ScenarioProjectionResultDto | null
  defaultCurrentRent: number | null
  onSaved: () => void
}) {
  const upsertScenario = useUpsertScenario()
  const p = scenario?.params
  const form = useForm({
    defaultValues: {
      name: scenario?.name ?? '',
      monthlyRentDeltaIls:
        p?.monthlyRentDeltaIls !== undefined
          ? String(p.monthlyRentDeltaIls)
          : p?.targetRentIls !== undefined && defaultCurrentRent !== null
            ? String(p.targetRentIls - defaultCurrentRent)
            : '1500',
      monthlyArnonaDeltaIls:
        p?.monthlyArnonaDeltaIls !== undefined
          ? String(p.monthlyArnonaDeltaIls)
          : '0',
      moveDate: p?.moveDate ?? '',
      oneOffMoveCostIls: String(p?.oneOffMoveCostIls ?? 0),
      newDepositIls: String(p?.newDepositIls ?? 0),
      oldDepositRefundIls: String(p?.oldDepositRefundIls ?? 0),
      notes: scenario?.notes ?? '',
    },
    validators: { onSubmit: scenarioFormSchema },
    onSubmit: async ({ value }) => {
      await upsertScenario.mutateAsync({
        id: scenario?.id,
        name: value.name.trim(),
        kind: 'rental',
        notes: value.notes.trim() || null,
        createdBy: 'user',
        params: {
          version: 1,
          monthlyRentDeltaIls: Number(value.monthlyRentDeltaIls) || 0,
          monthlyArnonaDeltaIls: Number(value.monthlyArnonaDeltaIls) || 0,
          moveDate: value.moveDate.trim() || undefined,
          oneOffMoveCostIls: Math.max(0, Number(value.oneOffMoveCostIls) || 0),
          newDepositIls: Math.max(0, Number(value.newDepositIls) || 0),
          oldDepositRefundIls: Math.max(
            0,
            Number(value.oldDepositRefundIls) || 0,
          ),
          monthlyAdjustments: p?.monthlyAdjustments ?? [],
          oneOffEvents: p?.oneOffEvents ?? [],
        },
      })
      onSaved()
    },
  })

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        <form
          id="scenario-edit-form"
          className="flex flex-col gap-4"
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
                    <FieldLabel htmlFor={field.name}>שם התרחיש</FieldLabel>
                    <Input
                      id={field.name}
                      placeholder="לדוגמה: דירה ברמת גן — 8,500 ₪"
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

            <div className="grid gap-3 sm:grid-cols-2">
              <form.Field
                name="monthlyRentDeltaIls"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>
                      תוספת שכ״ד חודשית (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="100"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />

              <form.Field
                name="monthlyArnonaDeltaIls"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>
                      הפרש ארנונה חודשי (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="50"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <form.Field
                name="moveDate"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>תאריך מעבר</FieldLabel>
                    <Input
                      id={field.name}
                      type="date"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />

              <form.Field
                name="oneOffMoveCostIls"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>
                      עלות מעבר חד־פעמית (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="500"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <form.Field
                name="newDepositIls"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>
                      פיקדון חדש (מוחזר, ₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="500"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />

              <form.Field
                name="oldDepositRefundIls"
                children={(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>
                      החזר פיקדון קיים (₪)
                    </FieldLabel>
                    <Input
                      id={field.name}
                      type="number"
                      step="500"
                      dir="ltr"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              />
            </div>

            <form.Field
              name="notes"
              children={(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>הערות (אופציונלי)</FieldLabel>
                  <Input
                    id={field.name}
                    placeholder="שכונה, מרחק מהגן, יתרונות..."
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                </Field>
              )}
            />
          </FieldGroup>
        </form>
      </div>
      <SheetFooter className="border-t">
        <SheetClose render={<Button variant="outline">ביטול</Button>} />
        <Button
          type="submit"
          form="scenario-edit-form"
          disabled={upsertScenario.isPending}
        >
          {upsertScenario.isPending && <Spinner data-icon="inline-start" />}
          שמירה
        </Button>
      </SheetFooter>
    </>
  )
}
