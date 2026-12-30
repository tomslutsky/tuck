import { useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  SUPPORTED_ISRAEL_TAX_YEARS,
  simulateMarginalTaxEvent,
} from '@famfin/shared'
import {
  Award,
  Calculator,
  FileUp,
  MoreHorizontal,
  Pencil,
  Plus,
  Radar,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { z } from 'zod'
import { CreditPointsCalculatorDialog } from '~/components/CreditPointsCalculatorDialog'
import { Disclosure } from '~/components/Disclosure'
import { JobOfferCompareCard } from '~/components/JobOfferCompareCard'
import { PageToolbar } from '~/components/PageToolbar'
import { PayslipImportDialog } from '~/components/PayslipImportDialog'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '~/components/ui/chart'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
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
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from '~/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
import { Switch } from '~/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { formatWholeCurrency } from '~/lib/format'
import {
  useDeleteTaxEarner,
  useNetWealthBreakdown,
  useTaxEarners,
  useUpsertTaxEarner,
} from '~/lib/trpc'
import type { EquityGrantTaxDto, TaxEarnerDto } from '@famfin/backend'
import type { NormalizedCreditPointsProfile } from '@famfin/shared'
import type { PayslipImportApplyPayload } from '~/components/PayslipImportDialog'
import type { ChartConfig } from '~/components/ui/chart'

const earnerFormSchema = z.object({
  label: z.string().trim().min(1, 'יש להזין שם לפרופיל'),
  isPrimary: z.boolean(),
  monthlyGrossIls: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0
  }, 'יש להזין שכר חודשי תקין'),
  taxCreditPoints: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 30
  }, 'ערך בין 0 ל-30'),
  pensionEmployeePct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 25
  }, 'ערך בין 0 ל-25'),
  pensionEmployerPct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 25
  }, 'ערך בין 0 ל-25'),
  hishtalmutEmployeePct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 15
  }, 'ערך בין 0 ל-15'),
  hishtalmutEmployerPct: z.string().refine((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 15
  }, 'ערך בין 0 ל-15'),
  taxYear: z.string(),
})

const packageChartConfig = {
  netTakeHome: { label: 'נטו לבנק', color: 'var(--chart-1)' },
  incomeTax: { label: 'מס הכנסה + יסף', color: 'var(--chart-5)' },
  niHealth: { label: 'ביטוח לאומי ובריאות', color: 'var(--chart-4)' },
  employeeSocial: { label: 'פנסיה וקה״ש (עובד)', color: 'var(--chart-2)' },
  employerSocial: { label: 'פנסיה וקה״ש (מעסיק)', color: 'var(--chart-3)' },
} satisfies ChartConfig

function estimateGrantTaxSplit(grant: EquityGrantTaxDto) {
  const gross = grant.grossIls ?? 0
  if (gross <= 0) return { ordinaryIls: 0, capitalGainsIls: 0 }
  if (!grant.isReleased102) {
    return { ordinaryIls: gross, capitalGainsIls: 0 }
  }
  // If grantPrice and quotePrice exist, estimate exact 102 ordinary vs capital gain split
  if (
    grant.grantPrice !== undefined &&
    grant.quotePrice !== undefined &&
    grant.quotePrice > 0 &&
    grant.grantPrice > 0
  ) {
    const ordinaryRatio = Math.min(1, grant.grantPrice / grant.quotePrice)
    const ordinaryIls = Math.round(gross * ordinaryRatio)
    return {
      ordinaryIls,
      capitalGainsIls: Math.max(0, Math.round(gross - ordinaryIls)),
    }
  }
  // Default 50/50 split when grant price is unavailable
  const half = Math.round(gross / 2)
  return { ordinaryIls: half, capitalGainsIls: Math.max(0, Math.round(gross - half)) }
}

export function TaxWorkspaceView() {
  const { data: earners = [], isLoading } = useTaxEarners()
  const { data: netWealth } = useNetWealthBreakdown()
  const upsertMutation = useUpsertTaxEarner()
  const deleteMutation = useDeleteTaxEarner()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [payslipOpen, setPayslipOpen] = useState(false)
  const [creditCalcOpen, setCreditCalcOpen] = useState(false)
  const [simulatorOpen, setSimulatorOpen] = useState(false)
  const [editDialogState, setEditDialogState] = useState<{
    open: boolean
    earner: TaxEarnerDto | null
  }>({ open: false, earner: null })
  const [deleteTarget, setDeleteTarget] = useState<TaxEarnerDto | null>(null)

  const activeEarner = useMemo(() => {
    if (earners.length === 0) return null
    if (selectedId) {
      const match = earners.find((e) => e.id === selectedId)
      if (match) return match
    }
    return earners[0] ?? null
  }, [earners, selectedId])

  const vestedGrants = useMemo(() => {
    const grants = netWealth?.equity.grants ?? []
    return grants.filter(
      (g) => g.heldVestedShares > 0 && (g.grossIls ?? 0) > 0,
    )
  }, [netWealth])

  const handleApplyPayslip = async (payload: PayslipImportApplyPayload) => {
    const target = activeEarner
    const saved = await upsertMutation.mutateAsync({
      id: target?.id,
      label: target?.label ?? 'אני',
      isPrimary: target ? target.isPrimary : true,
      annualGrossSalaryIls: payload.annualGrossSalaryIls,
      taxCreditPoints:
        payload.creditPoints ?? target?.taxCreditPoints ?? 2.25,
      pensionEmployeePct:
        payload.pensionEmployeePct ?? target?.pensionEmployeePct ?? 6,
      pensionEmployerPct:
        payload.pensionEmployerPct ?? target?.pensionEmployerPct ?? 6.5,
      hishtalmutEmployeePct:
        payload.hishtalmutEmployeePct ?? target?.hishtalmutEmployeePct ?? 2.5,
      hishtalmutEmployerPct:
        payload.hishtalmutEmployerPct ?? target?.hishtalmutEmployerPct ?? 7.5,
      ytdGrossIls: payload.ytdGrossIls,
      lastPayslipMonth: payload.payMonth,
      taxYear: target?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR,
    })
    setSelectedId(saved.id)
  }

  const handleApplyCreditPoints = async (res: {
    totalPoints: number
    profile: NormalizedCreditPointsProfile
  }) => {
    if (activeEarner) {
      await upsertMutation.mutateAsync({
        id: activeEarner.id,
        label: activeEarner.label,
        isPrimary: activeEarner.isPrimary,
        annualGrossSalaryIls: activeEarner.annualGrossSalaryIls,
        taxCreditPoints: res.totalPoints,
        creditProfile: res.profile,
        pensionEmployeePct: activeEarner.pensionEmployeePct,
        pensionEmployerPct: activeEarner.pensionEmployerPct,
        hishtalmutEmployeePct: activeEarner.hishtalmutEmployeePct,
        hishtalmutEmployerPct: activeEarner.hishtalmutEmployerPct,
        ytdGrossIls: activeEarner.ytdGrossIls,
        lastPayslipMonth: activeEarner.lastPayslipMonth,
        taxYear: activeEarner.taxYear,
      })
    } else {
      const saved = await upsertMutation.mutateAsync({
        label: 'אני',
        isPrimary: true,
        annualGrossSalaryIls: 0,
        taxCreditPoints: res.totalPoints,
        creditProfile: res.profile,
        taxYear: DEFAULT_ISRAEL_TAX_YEAR,
      })
      setSelectedId(saved.id)
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-72" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageToolbar
        context={
          activeEarner ? (
            <div className="flex flex-wrap items-center gap-2">
              {earners.length > 1 ? (
                <ToggleGroup
                  value={[activeEarner.id]}
                  variant="outline"
                  size="sm"
                  spacing={0}
                  onValueChange={(vals) => {
                    const next = vals[0]
                    if (next) setSelectedId(next)
                  }}
                >
                  {earners.map((earner) => (
                    <ToggleGroupItem key={earner.id} value={earner.id}>
                      {earner.isPrimary ? (
                        <UserCheck data-icon="inline-start" />
                      ) : (
                        <Users data-icon="inline-start" />
                      )}
                      <span>{earner.label}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ) : (
                <span className="text-sm font-medium">{activeEarner.label}</span>
              )}
              {activeEarner.lastPayslipMonth && (
                <Badge variant="outline" className="text-[11px] tabular-nums">
                  תלוש {activeEarner.lastPayslipMonth}
                </Badge>
              )}
            </div>
          ) : undefined
        }
      >
        <Button
          variant="default"
          size="sm"
          onClick={() => setPayslipOpen(true)}
        >
          <FileUp data-icon="inline-start" />
          ייבוא תלוש PDF
        </Button>
        {activeEarner && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSimulatorOpen(true)}
          >
            <Calculator data-icon="inline-start" />
            סימולטור
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="פעולות נוספות"
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setCreditCalcOpen(true)}>
                <Calculator aria-hidden />
                מחשבון נקודות זיכוי
              </DropdownMenuItem>
              {activeEarner && (
                <DropdownMenuItem
                  onClick={() =>
                    setEditDialogState({ open: true, earner: activeEarner })
                  }
                >
                  <Pencil aria-hidden />
                  עריכת פרופיל
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => setEditDialogState({ open: true, earner: null })}
              >
                <Plus aria-hidden />
                {earners.length === 0 ? 'הוספת פרופיל' : 'הוספת בן/בת זוג'}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {activeEarner && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setDeleteTarget(activeEarner)}
                  >
                    <Trash2 aria-hidden />
                    מחיקת פרופיל
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </PageToolbar>

      {earners.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Calculator />
            </EmptyMedia>
            <EmptyTitle>עדיין לא הוגדר פרופיל שכר ומס</EmptyTitle>
            <EmptyDescription>
              ייבאו תלוש שכר PDF (חילן, מלם, סינאל או מיכפל — פענוח מקומי בלבד
              ללא שמירת הקובץ) או הזינו שכר חודשי כדי לראות פירוק נטו, תקרות מס
              והמלצות RSU 102.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => setPayslipOpen(true)}>
              <FileUp data-icon="inline-start" />
              ייבוא תלוש PDF
            </Button>
            <Button
              variant="outline"
              onClick={() => setEditDialogState({ open: true, earner: null })}
            >
              <Plus data-icon="inline-start" />
              הגדרת פרופיל ידנית
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        activeEarner && (
          <>
            {/* Section 1: Facts — Salary & Tax Breakdown */}
            <SalaryBreakdownSection earner={activeEarner} />

            {/* Section 2: Recommendations & Thresholds */}
            <SmartTaxRadarSection
              earner={activeEarner}
              vestedGrants={vestedGrants}
            />

            {/* Simulator Dialog (opened on demand) */}
            <Dialog open={simulatorOpen} onOpenChange={setSimulatorOpen}>
              <DialogContent className="flex max-h-[88vh] flex-col gap-4 overflow-hidden sm:max-w-3xl">
                <DialogHeader className="pe-8">
                  <DialogTitle className="flex items-center gap-2">
                    <Calculator />
                    סימולטור מס והשוואת הצעות
                  </DialogTitle>
                  <DialogDescription>
                    הדמיית בונוס, העלאה, מכירת RSU 102 או השוואת שתי הצעות שכר
                    על בסיס פרופיל המס של {activeEarner.label}.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-1 flex-col gap-4 overflow-y-auto pe-1">
                  <Tabs defaultValue="event-sim">
                    <TabsList>
                      <TabsTrigger value="event-sim">
                        בונוס / העלאה / RSU 102
                      </TabsTrigger>
                      <TabsTrigger value="offer-compare">
                        השוואת 2 הצעות שכר
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="event-sim" className="pt-2">
                      <TaxEventSimulatorCard
                        earner={activeEarner}
                        vestedGrants={vestedGrants}
                      />
                    </TabsContent>

                    <TabsContent value="offer-compare" className="pt-2">
                      <JobOfferCompareCard
                        key={activeEarner.id}
                        defaultMonthlyGross={
                          activeEarner.summary.monthlyGrossIls
                        }
                        defaultPensionEmployeePct={
                          activeEarner.pensionEmployeePct
                        }
                        defaultPensionEmployerPct={
                          activeEarner.pensionEmployerPct
                        }
                        defaultHishtalmutEmployeePct={
                          activeEarner.hishtalmutEmployeePct
                        }
                        defaultHishtalmutEmployerPct={
                          activeEarner.hishtalmutEmployerPct
                        }
                        creditPoints={activeEarner.taxCreditPoints}
                        taxYear={activeEarner.taxYear}
                      />
                    </TabsContent>
                  </Tabs>
                </div>
                <DialogFooter>
                  <DialogClose
                    render={<Button variant="outline">סגירה</Button>}
                  />
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )
      )}

      {/* Dialogs */}
      <PayslipImportDialog
        open={payslipOpen}
        onOpenChange={setPayslipOpen}
        onApply={(payload) => void handleApplyPayslip(payload)}
      />

      <CreditPointsCalculatorDialog
        open={creditCalcOpen}
        taxYear={activeEarner?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR}
        initialProfile={activeEarner?.creditProfile ?? null}
        onOpenChange={setCreditCalcOpen}
        onApply={(res) => void handleApplyCreditPoints(res)}
      />

      <TaxEarnerEditDialog
        open={editDialogState.open}
        earner={editDialogState.earner}
        isFirst={earners.length === 0}
        onOpenChange={(open) =>
          setEditDialogState((prev) => ({ ...prev, open }))
        }
        onSaved={(savedId) => setSelectedId(savedId)}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              למחוק את פרופיל ״{deleteTarget?.label}״?
            </AlertDialogTitle>
            <AlertDialogDescription>
              הפרופיל יימחק מהמחשב. אם מדובר במפרנס הראשי ויש מפרנס נוסף,
              המפרנס הנוסף יהפוך לראשי ויסתנכרן עם חישובי ההון הנקי.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!deleteTarget) return
                void deleteMutation.mutateAsync(deleteTarget.id).then(() => {
                  if (selectedId === deleteTarget.id) setSelectedId(null)
                  setDeleteTarget(null)
                })
              }}
            >
              מחיקה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function SalaryBreakdownSection({ earner }: { earner: TaxEarnerDto }) {
  const { summary } = earner
  const { tax } = summary

  const monthlyIncomeTax = Math.round(
    (tax.incomeTaxAfterCreditsIls + tax.surtaxIls) / 12,
  )
  const monthlyNiHealth = Math.round(
    (tax.bituachLeumiIls + tax.healthTaxIls) / 12,
  )
  const monthlyEmpSocial = Math.round(
    summary.pensionEmployeeMonthlyIls + summary.hishtalmutEmployeeMonthlyIls,
  )
  const monthlyErSocial = Math.round(
    summary.pensionEmployerMonthlyIls + summary.hishtalmutEmployerMonthlyIls,
  )

  const chartData = [
    {
      row: 'חבילה חודשית',
      netTakeHome: Math.round(summary.estimatedNetTakeHomeMonthlyIls),
      incomeTax: monthlyIncomeTax,
      niHealth: monthlyNiHealth,
      employeeSocial: monthlyEmpSocial,
      employerSocial: monthlyErSocial,
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      {/* Top 3 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardDescription>נטו חודשי משוער לבנק</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatWholeCurrency(summary.estimatedNetTakeHomeMonthlyIls)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            מתוך ברוטו {formatWholeCurrency(summary.monthlyGrossIls)}/חודש ·{' '}
            {earner.taxCreditPoints.toFixed(2)} נק׳ זיכוי
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>מס אפקטיבי (כולל ב״ל ובריאות)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {tax.effectiveTaxRatePct.toFixed(1)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline" className="tabular-nums">
              שולי {tax.marginalIncomeTaxRatePct}%
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              משולב {tax.marginalCombinedRatePct.toFixed(0)}%
            </Badge>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardDescription>שווי חבילת שכר כוללת</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatWholeCurrency(summary.totalCompensationMonthlyIls)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            כולל {formatWholeCurrency(summary.monthlySocialSavingsIls)}/חודש
            פנסיה וקה״ש ({formatWholeCurrency(summary.totalCompensationAnnualIls)}
            /שנה)
          </CardContent>
        </Card>
      </div>

      {/* Single calm breakdown card + collapsible brackets */}
      <Card>
        <CardHeader>
          <CardTitle>לאן הולך כל שקל (חודשי)</CardTitle>
          <CardDescription>
            נטו לבנק, מס הכנסה ({formatWholeCurrency(monthlyIncomeTax)}), ביטוח
            לאומי ובריאות ({formatWholeCurrency(monthlyNiHealth)}) והפרשות
            פנסיה וקה״ש ({formatWholeCurrency(summary.monthlySocialSavingsIls)})
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ChartContainer config={packageChartConfig} className="h-32 w-full">
            <BarChart
              data={chartData}
              layout="vertical"
              margin={{ top: 8, right: 12, left: 12, bottom: 0 }}
            >
              <CartesianGrid horizontal={false} />
              <XAxis
                type="number"
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `₪${Math.round(v / 1000)}k`}
              />
              <YAxis type="category" dataKey="row" hide />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="netTakeHome"
                stackId="a"
                fill="var(--color-netTakeHome)"
                radius={[0, 4, 4, 0]}
              />
              <Bar
                dataKey="incomeTax"
                stackId="a"
                fill="var(--color-incomeTax)"
              />
              <Bar
                dataKey="niHealth"
                stackId="a"
                fill="var(--color-niHealth)"
              />
              <Bar
                dataKey="employeeSocial"
                stackId="a"
                fill="var(--color-employeeSocial)"
              />
              <Bar
                dataKey="employerSocial"
                stackId="a"
                fill="var(--color-employerSocial)"
                radius={[4, 0, 0, 4]}
              />
            </BarChart>
          </ChartContainer>

          <Disclosure
            compact
            title={`פירוט מדרגות מס הכנסה (${tax.taxYear}) · הטבת נק׳ זיכוי ${formatWholeCurrency(tax.creditPointsDeductionIls / 12)}/חודש`}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>מדרגה</TableHead>
                  <TableHead className="text-end">סכום חייב</TableHead>
                  <TableHead className="text-end">מס שנתי</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tax.brackets
                  .filter((b) => b.taxableInBracketIls > 0)
                  .map((b, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="tabular-nums">
                        <Badge variant="outline">{b.ratePct}%</Badge>
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {formatWholeCurrency(b.taxableInBracketIls)}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {formatWholeCurrency(b.taxIls)}
                      </TableCell>
                    </TableRow>
                  ))}
                <TableRow>
                  <TableCell className="text-muted-foreground">
                    ניכוי נקודות זיכוי ({tax.creditPoints.toFixed(2)})
                  </TableCell>
                  <TableCell />
                  <TableCell className="text-end text-primary tabular-nums">
                    -{formatWholeCurrency(tax.creditPointsDeductionIls)}
                  </TableCell>
                </TableRow>
                {tax.surtaxIls > 0 && (
                  <TableRow>
                    <TableCell className="font-medium">
                      מס יסף (+3% מעל {formatWholeCurrency(tax.surtaxThresholdIls)})
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatWholeCurrency(tax.aboveSurtaxThresholdIls)}
                    </TableCell>
                    <TableCell className="text-end font-medium tabular-nums">
                      {formatWholeCurrency(tax.surtaxIls)}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Disclosure>
        </CardContent>
      </Card>
    </div>
  )
}

function SmartTaxRadarSection({
  earner,
  vestedGrants,
}: {
  earner: TaxEarnerDto
  vestedGrants: Array<EquityGrantTaxDto>
}) {
  const { summary } = earner
  const { tax } = summary

  const surtaxPct = Math.min(
    100,
    tax.surtaxThresholdIls > 0
      ? (tax.annualGrossIls / tax.surtaxThresholdIls) * 100
      : 0,
  )
  const niMonthlyCap = Math.round(tax.bituachLeumiAnnualCapIls / 12)
  const niPct = Math.min(
    100,
    niMonthlyCap > 0 ? (summary.monthlyGrossIls / niMonthlyCap) * 100 : 0,
  )

  // Live Section 102 RSU Tax Split calculation connected to real vested grants
  const rsuSplitSummary = useMemo(() => {
    if (vestedGrants.length === 0) return null
    let totalGross = 0
    let totalOrdinary = 0
    let totalCapGain = 0
    for (const grant of vestedGrants) {
      totalGross += grant.grossIls ?? 0
      const split = estimateGrantTaxSplit(grant)
      totalOrdinary += split.ordinaryIls
      totalCapGain += split.capitalGainsIls
    }
    const sim = simulateMarginalTaxEvent({
      taxYear: earner.taxYear,
      baseAnnualGrossIls: earner.annualGrossSalaryIls,
      creditPoints: earner.taxCreditPoints,
      ordinaryIncomeDeltaIls: totalOrdinary,
      capitalGainsDeltaIls: totalCapGain,
    })
    return {
      grantsCount: vestedGrants.length,
      totalGross: Math.round(totalGross),
      singleYearTax: sim.twoYearSplitComparison.singleYearTaxIls,
      twoYearTax: sim.twoYearSplitComparison.totalTwoYearTaxIls,
      taxSaved: sim.twoYearSplitComparison.taxSavedIls,
    }
  }, [vestedGrants, earner])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Radar />
          רדאר מס חכם (מחובר לנתוני משק הבית)
        </CardTitle>
        <CardDescription>
          מעקב חי אחרי תקרות מס ישראליות (מס יסף, ביטוח לאומי, קרן השתלמות)
          והזדמנויות חיסכון במס במענקי RSU בשלים.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 rounded-lg border p-3.5">
            <Progress value={surtaxPct}>
              <ProgressLabel>
                סף מס יסף ({formatWholeCurrency(tax.surtaxThresholdIls)}/שנה)
              </ProgressLabel>
              <ProgressValue>
                {() => `${Math.round(surtaxPct)}%`}
              </ProgressValue>
            </Progress>
            <p className="text-xs text-muted-foreground tabular-nums">
              {tax.aboveSurtaxThresholdIls > 0
                ? `עברת את סף מס היסף ב־${formatWholeCurrency(tax.aboveSurtaxThresholdIls)} (+3% על הכנסה פירותית, +5% על רווח הון מעל הסף).`
                : `נותרו ${formatWholeCurrency(tax.distanceToSurtaxThresholdIls)} לפני כניסה למס יסף (תיקון 277).`}
            </p>
          </div>

          <div className="flex flex-col gap-1.5 rounded-lg border p-3.5">
            <Progress value={niPct}>
              <ProgressLabel>
                תקרת ביטוח לאומי ({formatWholeCurrency(niMonthlyCap)}/חודש)
              </ProgressLabel>
              <ProgressValue>{() => `${Math.round(niPct)}%`}</ProgressValue>
            </Progress>
            <p className="text-xs text-muted-foreground tabular-nums">
              {tax.aboveBituachLeumiCap
                ? 'מעל תקרת הביטוח הלאומי — 0% ביטוח לאומי ובריאות על כל שקל נוסף או בונוס!'
                : `נותרו ${formatWholeCurrency(Math.max(0, niMonthlyCap - summary.monthlyGrossIls))}/חודש עד תקרת הביטוח הלאומי.`}
            </p>
          </div>

          <div className="flex flex-col gap-1.5 rounded-lg border p-3.5">
            <Progress value={summary.hishtalmutCapUtilizationPct}>
              <ProgressLabel>
                תקרת קרן השתלמות פטורה (
                {formatWholeCurrency(summary.hishtalmutCapMonthlyIls)}/חודש)
              </ProgressLabel>
              <ProgressValue>
                {() => `${Math.round(summary.hishtalmutCapUtilizationPct)}%`}
              </ProgressValue>
            </Progress>
            <p className="text-xs text-muted-foreground tabular-nums">
              {summary.aboveHishtalmutCap
                ? `ניצול מלא של התקרה הפטורה ממס רווחי הון (${formatWholeCurrency(summary.hishtalmutEmployerMonthlyIls + summary.hishtalmutEmployeeMonthlyIls)}/חודש).`
                : `שכר מוכר נוכחי: ${formatWholeCurrency(summary.hishtalmutRecognizedBaseMonthlyIls)} מתוך ${formatWholeCurrency(summary.hishtalmutCapMonthlyIls)}.`}
            </p>
          </div>
        </div>

        {/* Live Section 102 RSU Split Radar Card */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border p-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <Award className="size-4 text-primary" />
                פיצול מכירת RSU (סעיף 102) בין שנות מס
              </div>
              {rsuSplitSummary && (
                <Badge variant="secondary">
                  {rsuSplitSummary.grantsCount} מענקים בשלים
                </Badge>
              )}
            </div>

            {rsuSplitSummary ? (
              <>
                <p className="text-xs text-muted-foreground">
                  מחובר לנתוני מניות העובדים האמיתיים שלך (שווי בשל כולל:{' '}
                  <strong className="text-foreground tabular-nums">
                    {formatWholeCurrency(rsuSplitSummary.totalGross)}
                  </strong>
                  ). בדיקת פיצול מכירה 50/50 בין שתי שנות מס:
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="rounded-md bg-muted/50 p-3">
                    <div className="text-xs text-muted-foreground">
                      מכירה בשנה אחת
                    </div>
                    <div className="text-lg font-semibold tabular-nums">
                      {formatWholeCurrency(rsuSplitSummary.singleYearTax)} מס
                    </div>
                  </div>
                  <div className="rounded-md bg-muted/50 p-3">
                    <div className="text-xs text-muted-foreground">
                      פיצול 50/50 (שנתיים)
                    </div>
                    <div className="text-lg font-semibold tabular-nums">
                      {formatWholeCurrency(rsuSplitSummary.twoYearTax)} מס
                    </div>
                  </div>
                </div>

                {rsuSplitSummary.taxSaved > 100 ? (
                  <Alert>
                    <Sparkles />
                    <AlertTitle>
                      חיסכון משוער של{' '}
                      {formatWholeCurrency(rsuSplitSummary.taxSaved)} במס!
                    </AlertTitle>
                    <AlertDescription>
                      פיצול המימוש על פני דצמבר וינואר מפחית חשיפה למדרגות
                      הגבוהות ולמס יסף.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert>
                    <ShieldCheck />
                    <AlertTitle>אין פער מס מהותי בפיצול כרגע</AlertTitle>
                    <AlertDescription>
                      לפי השכר והמענקים הנוכחיים, מכירה בשנה אחת או פיצול לשנתיים
                      מניבים חבות מס דומה.
                    </AlertDescription>
                  </Alert>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                לא נמצאו מענקי RSU בשלים בתיק כרגע. ברגע שייובאו מענקי Schwab או
                נאמן במסך ״מניות עובדים״, הרדאר יחשב אוטומטית את חיסכון המס
                מפיצול מכירה 50/50 בין שנות מס.
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function TaxEventSimulatorCard({
  earner,
  vestedGrants,
}: {
  earner: TaxEarnerDto
  vestedGrants: Array<EquityGrantTaxDto>
}) {
  const [preset, setPreset] = useState<'rsu102' | 'bonus' | 'raise'>('rsu102')
  const [selectedGrantId, setSelectedGrantId] = useState<string>('custom')
  const [ordinaryStr, setOrdinaryStr] = useState('100000')
  const [capGainStr, setCapGainStr] = useState('150000')

  const ordinaryDelta = Math.max(0, Number(ordinaryStr) || 0)
  const capGainDelta = Math.max(0, Number(capGainStr) || 0)

  const sim = useMemo(
    () =>
      simulateMarginalTaxEvent({
        taxYear: earner.taxYear,
        baseAnnualGrossIls: earner.annualGrossSalaryIls,
        creditPoints: earner.taxCreditPoints,
        ordinaryIncomeDeltaIls: ordinaryDelta,
        capitalGainsDeltaIls: capGainDelta,
      }),
    [earner, ordinaryDelta, capGainDelta],
  )

  const applyPreset = (next: 'rsu102' | 'bonus' | 'raise') => {
    setPreset(next)
    setSelectedGrantId('custom')
    if (next === 'bonus') {
      setOrdinaryStr('60000')
      setCapGainStr('0')
    } else if (next === 'raise') {
      setOrdinaryStr('48000')
      setCapGainStr('0')
    } else {
      setOrdinaryStr('100000')
      setCapGainStr('150000')
    }
  }

  const applyGrantPrefill = (grantId: string) => {
    setSelectedGrantId(grantId)
    if (grantId === 'custom') return
    if (grantId === 'all') {
      let ord = 0
      let cg = 0
      for (const g of vestedGrants) {
        const s = estimateGrantTaxSplit(g)
        ord += s.ordinaryIls
        cg += s.capitalGainsIls
      }
      setPreset('rsu102')
      setOrdinaryStr(String(ord))
      setCapGainStr(String(cg))
      return
    }
    const grant = vestedGrants.find((g) => g.id === grantId)
    if (!grant) return
    const split = estimateGrantTaxSplit(grant)
    setPreset('rsu102')
    setOrdinaryStr(String(split.ordinaryIls))
    setCapGainStr(String(split.capitalGainsIls))
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <CardTitle>סימולטור אירוע מס (בונוס, העלאה או RSU 102)</CardTitle>
            <CardDescription>
              מבוסס על שכר הבסיס של {earner.label} (
              {formatWholeCurrency(earner.annualGrossSalaryIls)}/שנה,{' '}
              {earner.taxCreditPoints.toFixed(2)} נק׳ זיכוי)
            </CardDescription>
          </div>
          <ToggleGroup
            value={[preset]}
            variant="outline"
            size="sm"
            spacing={0}
            onValueChange={(vals) => {
              const next = vals[0] as 'rsu102' | 'bonus' | 'raise' | undefined
              if (next) applyPreset(next)
            }}
          >
            <ToggleGroupItem value="rsu102">מכירת RSU (102)</ToggleGroupItem>
            <ToggleGroupItem value="bonus">בונוס</ToggleGroupItem>
            <ToggleGroupItem value="raise">העלאת שכר</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {vestedGrants.length > 0 && (
            <Field>
              <FieldLabel htmlFor="sim-grant-prefill">
                מילוי אוטומטי ממענק RSU בשל
              </FieldLabel>
              <Select
                value={selectedGrantId}
                onValueChange={(val) => {
                  if (val) applyGrantPrefill(val)
                }}
              >
                <SelectTrigger id="sim-grant-prefill">
                  <SelectValue>
                    {(val) =>
                      val === 'custom'
                        ? 'הזנה ידנית'
                        : val === 'all'
                          ? `כל המענקים הבשלים (${vestedGrants.length})`
                          : (() => {
                              const g = vestedGrants.find((x) => x.id === val)
                              return g
                                ? `${g.employerSymbol} · ${g.grantId}`
                                : 'הזנה ידנית'
                            })()
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="custom">הזנה ידנית</SelectItem>
                    <SelectItem value="all">
                      כל המענקים הבשלים ({vestedGrants.length})
                    </SelectItem>
                    {vestedGrants.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.employerSymbol} · {g.grantId} (
                        {formatWholeCurrency(g.grossIls ?? 0)})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="sim-ord">
              הכנסה פירותית נוספת (₪)
            </FieldLabel>
            <Input
              id="sim-ord"
              type="number"
              min="0"
              value={ordinaryStr}
              onChange={(e) => {
                setSelectedGrantId('custom')
                setOrdinaryStr(e.target.value)
              }}
            />
            <FieldDescription>
              בונוס, העלאה שנתית או מרכיב שכר ב־RSU
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="sim-cg">
              רווח הון 102 / ני״ע (₪)
            </FieldLabel>
            <Input
              id="sim-cg"
              type="number"
              min="0"
              value={capGainStr}
              onChange={(e) => {
                setSelectedGrantId('custom')
                setCapGainStr(e.target.value)
              }}
            />
            <FieldDescription>ממוסה ב־25% + מס יסף מעל הסף</FieldDescription>
          </Field>
        </FieldGroup>

        <Separator />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border p-3">
            <div className="text-xs text-muted-foreground">ברוטו אירוע</div>
            <div className="text-xl font-semibold tabular-nums">
              {formatWholeCurrency(sim.totalEventGrossIls)}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-muted-foreground">תוספת מס כוללת</div>
            <div className="text-xl font-semibold tabular-nums">
              {formatWholeCurrency(sim.totalIncrementalTaxIls)}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              מס אפקטיבי {sim.effectiveEventTaxRatePct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-muted-foreground">נטו ביד</div>
            <div className="text-xl font-semibold text-primary tabular-nums">
              {formatWholeCurrency(sim.netProceedsIls)}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-muted-foreground">
              חיסכון בפיצול 50/50 לשנתיים
            </div>
            <div className="text-xl font-semibold tabular-nums">
              {formatWholeCurrency(sim.twoYearSplitComparison.taxSavedIls)}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              נטו מפוצל:{' '}
              {formatWholeCurrency(
                sim.twoYearSplitComparison.twoYearNetProceedsIls,
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function TaxEarnerEditDialog({
  open,
  earner,
  isFirst,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  earner: TaxEarnerDto | null
  isFirst: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (id: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 overflow-hidden sm:max-w-lg">
        <DialogHeader className="pe-8">
          <DialogTitle>
            {earner ? `עריכת פרופיל: ${earner.label}` : 'הוספת מפרנס'}
          </DialogTitle>
          <DialogDescription>
            שכר המפרנס הראשי מסתנכרן אוטומטית עם מנוע ההון הנקי וסימולטור המס.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <TaxEarnerEditForm
            key={earner?.id ?? 'new'}
            earner={earner}
            isFirst={isFirst}
            onClose={() => onOpenChange(false)}
            onSaved={(id) => {
              onSaved(id)
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function TaxEarnerEditForm({
  earner,
  isFirst,
  onClose,
  onSaved,
}: {
  earner: TaxEarnerDto | null
  isFirst: boolean
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const upsertMutation = useUpsertTaxEarner()

  const form = useForm({
    defaultValues: {
      label: earner?.label ?? (isFirst ? 'אני' : 'בן/בת זוג'),
      isPrimary: earner?.isPrimary ?? isFirst,
      monthlyGrossIls: earner
        ? String(Math.round(earner.annualGrossSalaryIls / 12))
        : '35000',
      taxCreditPoints: String(earner?.taxCreditPoints ?? 2.25),
      pensionEmployeePct: String(earner?.pensionEmployeePct ?? 6),
      pensionEmployerPct: String(earner?.pensionEmployerPct ?? 6.5),
      hishtalmutEmployeePct: String(earner?.hishtalmutEmployeePct ?? 2.5),
      hishtalmutEmployerPct: String(earner?.hishtalmutEmployerPct ?? 7.5),
      taxYear: String(earner?.taxYear ?? DEFAULT_ISRAEL_TAX_YEAR),
    },
    validators: { onChange: earnerFormSchema },
    onSubmit: async ({ value }) => {
      const monthly = Number(value.monthlyGrossIls)
      const saved = await upsertMutation.mutateAsync({
        id: earner?.id,
        label: value.label.trim(),
        isPrimary: value.isPrimary,
        annualGrossSalaryIls: Math.round(monthly * 12),
        taxCreditPoints: Number(value.taxCreditPoints),
        pensionEmployeePct: Number(value.pensionEmployeePct),
        pensionEmployerPct: Number(value.pensionEmployerPct),
        hishtalmutEmployeePct: Number(value.hishtalmutEmployeePct),
        hishtalmutEmployerPct: Number(value.hishtalmutEmployerPct),
        taxYear: Number(value.taxYear),
      })
      onSaved(saved.id)
    },
  })

  return (
    <form
      className="flex flex-1 flex-col gap-4 overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto pe-1">
        <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <form.Field name="label">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <FieldLabel htmlFor="te-label">כינוי מפרנס</FieldLabel>
                  <Input
                    id="te-label"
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
          </form.Field>

          <form.Field name="taxYear">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="te-year">שנת מס</FieldLabel>
                <Select
                  value={field.state.value}
                  onValueChange={(val) => {
                    if (val) field.handleChange(val)
                  }}
                >
                  <SelectTrigger id="te-year">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {SUPPORTED_ISRAEL_TAX_YEARS.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
          </form.Field>

          <form.Field name="monthlyGrossIls">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <FieldLabel htmlFor="te-gross">שכר ברוטו חודשי (₪)</FieldLabel>
                  <Input
                    id="te-gross"
                    type="number"
                    min="0"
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
          </form.Field>

          <form.Field name="taxCreditPoints">
            {(field) => {
              const isInvalid =
                field.state.meta.isTouched && !field.state.meta.isValid
              return (
                <Field data-invalid={isInvalid || undefined}>
                  <FieldLabel htmlFor="te-points">נקודות זיכוי</FieldLabel>
                  <Input
                    id="te-points"
                    type="number"
                    step="0.25"
                    min="0"
                    max="30"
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
          </form.Field>

          <form.Field name="pensionEmployeePct">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="te-pen-emp">פנסיה עובד (%)</FieldLabel>
                <Input
                  id="te-pen-emp"
                  type="number"
                  step="0.5"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>

          <form.Field name="pensionEmployerPct">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="te-pen-er">פנסיה מעסיק (%)</FieldLabel>
                <Input
                  id="te-pen-er"
                  type="number"
                  step="0.5"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>

          <form.Field name="hishtalmutEmployeePct">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="te-kh-emp">קה״ש עובד (%)</FieldLabel>
                <Input
                  id="te-kh-emp"
                  type="number"
                  step="0.5"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>

          <form.Field name="hishtalmutEmployerPct">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="te-kh-er">קה״ש מעסיק (%)</FieldLabel>
                <Input
                  id="te-kh-er"
                  type="number"
                  step="0.5"
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>
        </FieldGroup>

        <form.Field name="isPrimary">
          {(field) => (
            <Field orientation="horizontal">
              <div className="flex flex-1 flex-col gap-0.5">
                <FieldLabel htmlFor="te-primary">פרופיל ראשי לחישובי הון נקי</FieldLabel>
                <FieldDescription>
                  מסתנכרן עם חישובי מס הון נקי (סעיף 102) וסימולטור ה־MCP
                </FieldDescription>
              </div>
              <Switch
                id="te-primary"
                checked={field.state.value}
                onCheckedChange={field.handleChange}
              />
            </Field>
          )}
        </form.Field>
      </div>

      <DialogFooter>
        <DialogClose
          render={
            <Button type="button" variant="outline" onClick={onClose}>
              ביטול
            </Button>
          }
        />
        <Button type="submit" disabled={upsertMutation.isPending}>
          שמירה
        </Button>
      </DialogFooter>
    </form>
  )
}
