import { useMemo } from 'react'
import { useForm } from '@tanstack/react-form'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  calculateIsraeliIncomeTax,
  getIsraelTaxTable,
  simulateMarginalTaxEvent,
} from '@famfin/shared'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { z } from 'zod'
import { Badge } from '~/components/ui/badge'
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
import { Field, FieldGroup, FieldLabel } from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Separator } from '~/components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { formatWholeCurrency } from '~/lib/format'
import type { ChartConfig } from '~/components/ui/chart'

const nonNegNum = z.string().refine((v) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0
}, 'מספר חיובי בלבד')

const offerCompareSchema = z.object({
  offerAMonthlyGross: nonNegNum,
  offerAAnnualBonus: nonNegNum,
  offerAAnnualRsu: nonNegNum,
  offerAPensionEmployerPct: nonNegNum,
  offerAHishtalmutEmployerPct: nonNegNum,
  offerBMonthlyGross: nonNegNum,
  offerBAnnualBonus: nonNegNum,
  offerBAnnualRsu: nonNegNum,
  offerBPensionEmployerPct: nonNegNum,
  offerBHishtalmutEmployerPct: nonNegNum,
})

function num(v: string) {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function evaluateOffer(params: {
  monthlyGross: number
  annualBonus: number
  annualRsu: number
  pensionEmployeePct: number
  pensionEmployerPct: number
  hishtalmutEmployeePct: number
  hishtalmutEmployerPct: number
  creditPoints: number
  taxYear: number
}) {
  const table = getIsraelTaxTable(params.taxYear)
  const annualGross = params.monthlyGross * 12
  const baseTax = calculateIsraeliIncomeTax({
    taxYear: params.taxYear,
    annualGrossIls: annualGross,
    creditPoints: params.creditPoints,
  })

  const pensionEmpMonthly =
    params.monthlyGross * (params.pensionEmployeePct / 100)
  const pensionErMonthly =
    params.monthlyGross * (params.pensionEmployerPct / 100)
  const hishtalmutBase = Math.min(
    params.monthlyGross,
    table.recognizedCaps.kerenHishtalmutMonthlyCapIls,
  )
  const hishtalmutEmpMonthly =
    hishtalmutBase * (params.hishtalmutEmployeePct / 100)
  const hishtalmutErMonthly =
    hishtalmutBase * (params.hishtalmutEmployerPct / 100)

  const netMonthlyTakeHome = Math.max(
    0,
    baseTax.netMonthlyIls - pensionEmpMonthly - hishtalmutEmpMonthly,
  )
  const annualSocialSavings =
    (pensionEmpMonthly +
      pensionErMonthly +
      hishtalmutEmpMonthly +
      hishtalmutErMonthly) *
    12

  // Evaluate bonus (ordinary income) + RSU (modeled as 50% ordinary / 50% 102 capital gain)
  const rsuOrdinary = params.annualRsu * 0.5
  const rsuCapGain = params.annualRsu * 0.5
  const extraEvent = simulateMarginalTaxEvent({
    taxYear: params.taxYear,
    baseAnnualGrossIls: annualGross,
    creditPoints: params.creditPoints,
    ordinaryIncomeDeltaIls: params.annualBonus + rsuOrdinary,
    capitalGainsDeltaIls: rsuCapGain,
  })

  const totalAnnualNetValue =
    netMonthlyTakeHome * 12 + annualSocialSavings + extraEvent.netProceedsIls

  return {
    netMonthlyTakeHome: Math.round(netMonthlyTakeHome),
    monthlySocialSavings: Math.round(annualSocialSavings / 12),
    annualSocialSavings: Math.round(annualSocialSavings),
    annualBonusAndRsuNet: Math.round(extraEvent.netProceedsIls),
    totalAnnualNetValue: Math.round(totalAnnualNetValue),
    totalMonthlyNetEquivalent: Math.round(totalAnnualNetValue / 12),
    effectiveTaxRatePct: baseTax.effectiveTaxRatePct,
  }
}

const compareChartConfig = {
  offerA: { label: 'הצעה א׳ (בסיס)', color: 'var(--chart-1)' },
  offerB: { label: 'הצעה ב׳ (חדשה)', color: 'var(--chart-2)' },
} satisfies ChartConfig

export function JobOfferCompareCard({
  defaultMonthlyGross,
  defaultPensionEmployeePct = 6,
  defaultPensionEmployerPct = 6.5,
  defaultHishtalmutEmployeePct = 2.5,
  defaultHishtalmutEmployerPct = 7.5,
  creditPoints = 2.25,
  taxYear = DEFAULT_ISRAEL_TAX_YEAR,
}: {
  defaultMonthlyGross: number
  defaultPensionEmployeePct?: number
  defaultPensionEmployerPct?: number
  defaultHishtalmutEmployeePct?: number
  defaultHishtalmutEmployerPct?: number
  creditPoints?: number
  taxYear?: number
}) {
  const baseMonthly = defaultMonthlyGross > 0 ? Math.round(defaultMonthlyGross) : 35000

  const form = useForm({
    defaultValues: {
      offerAMonthlyGross: String(baseMonthly),
      offerAAnnualBonus: '0',
      offerAAnnualRsu: '60000',
      offerAPensionEmployerPct: String(defaultPensionEmployerPct),
      offerAHishtalmutEmployerPct: String(defaultHishtalmutEmployerPct),
      offerBMonthlyGross: String(Math.round(baseMonthly * 1.15)),
      offerBAnnualBonus: '30000',
      offerBAnnualRsu: '100000',
      offerBPensionEmployerPct: '6.5',
      offerBHishtalmutEmployerPct: '7.5',
    },
    validators: { onChange: offerCompareSchema },
    onSubmit: () => {},
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>השוואת 2 הצעות שכר (נטו + סוציאליות + RSU)</CardTitle>
        <CardDescription>
          השוואה מלאה של שכר חודשי נטו, הפקדות פנסיה וקה״ש, בונוס שנתי ו־RSU
          אחרי מס ישראלי ({taxYear}).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">הצעה א׳ (נוכחי / בסיס)</span>
              <Badge variant="outline">בסיס</Badge>
            </div>
            <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <form.Field name="offerAMonthlyGross">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="oa-gross">ברוטו חודשי (₪)</FieldLabel>
                    <Input
                      id="oa-gross"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerAAnnualBonus">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="oa-bonus">בונוס שנתי (₪)</FieldLabel>
                    <Input
                      id="oa-bonus"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerAAnnualRsu">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="oa-rsu">הבשלת RSU שנתית (₪)</FieldLabel>
                    <Input
                      id="oa-rsu"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerAHishtalmutEmployerPct">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="oa-kh">קה״ש מעסיק (%)</FieldLabel>
                    <Input
                      id="oa-kh"
                      type="number"
                      step="0.5"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
            </FieldGroup>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">הצעה ב׳ (הצעה חדשה)</span>
              <Badge variant="secondary">השוואה</Badge>
            </div>
            <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <form.Field name="offerBMonthlyGross">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="ob-gross">ברוטו חודשי (₪)</FieldLabel>
                    <Input
                      id="ob-gross"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerBAnnualBonus">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="ob-bonus">בונוס שנתי (₪)</FieldLabel>
                    <Input
                      id="ob-bonus"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerBAnnualRsu">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="ob-rsu">הבשלת RSU שנתית (₪)</FieldLabel>
                    <Input
                      id="ob-rsu"
                      type="number"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
              <form.Field name="offerBHishtalmutEmployerPct">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor="ob-kh">קה״ש מעסיק (%)</FieldLabel>
                    <Input
                      id="ob-kh"
                      type="number"
                      step="0.5"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </form.Field>
            </FieldGroup>
          </div>
        </div>

        <Separator />

        <form.Subscribe selector={(s) => s.values}>
          {(values) => (
            <OfferComparisonResults
              values={values}
              pensionEmployeePct={defaultPensionEmployeePct}
              hishtalmutEmployeePct={defaultHishtalmutEmployeePct}
              creditPoints={creditPoints}
              taxYear={taxYear}
            />
          )}
        </form.Subscribe>
      </CardContent>
    </Card>
  )
}

function OfferComparisonResults({
  values,
  pensionEmployeePct,
  hishtalmutEmployeePct,
  creditPoints,
  taxYear,
}: {
  values: z.infer<typeof offerCompareSchema>
  pensionEmployeePct: number
  hishtalmutEmployeePct: number
  creditPoints: number
  taxYear: number
}) {
  const { a, b, chartData } = useMemo(() => {
    const resA = evaluateOffer({
      monthlyGross: num(values.offerAMonthlyGross),
      annualBonus: num(values.offerAAnnualBonus),
      annualRsu: num(values.offerAAnnualRsu),
      pensionEmployeePct,
      pensionEmployerPct: num(values.offerAPensionEmployerPct),
      hishtalmutEmployeePct,
      hishtalmutEmployerPct: num(values.offerAHishtalmutEmployerPct),
      creditPoints,
      taxYear,
    })
    const resB = evaluateOffer({
      monthlyGross: num(values.offerBMonthlyGross),
      annualBonus: num(values.offerBAnnualBonus),
      annualRsu: num(values.offerBAnnualRsu),
      pensionEmployeePct,
      pensionEmployerPct: num(values.offerBPensionEmployerPct),
      hishtalmutEmployeePct,
      hishtalmutEmployerPct: num(values.offerBHishtalmutEmployerPct),
      creditPoints,
      taxYear,
    })
    return {
      a: resA,
      b: resB,
      chartData: [
        {
          metric: 'נטו חודשי',
          offerA: resA.netMonthlyTakeHome,
          offerB: resB.netMonthlyTakeHome,
        },
        {
          metric: 'סוציאלי חודשי',
          offerA: resA.monthlySocialSavings,
          offerB: resB.monthlySocialSavings,
        },
        {
          metric: 'שווי חודשי כולל',
          offerA: resA.totalMonthlyNetEquivalent,
          offerB: resB.totalMonthlyNetEquivalent,
        },
      ],
    }
  }, [values, pensionEmployeePct, hishtalmutEmployeePct, creditPoints, taxYear])

  const annualDiff = b.totalAnnualNetValue - a.totalAnnualNetValue
  const monthlyDiff = b.totalMonthlyNetEquivalent - a.totalMonthlyNetEquivalent

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-4 py-3">
        <span className="text-sm font-medium">
          פער נטו שנתי כולל (הצעה ב׳ מול הצעה א׳)
        </span>
        <div className="flex items-center gap-2">
          <Badge variant={annualDiff >= 0 ? 'default' : 'destructive'}>
            {annualDiff >= 0 ? '+' : ''}
            {formatWholeCurrency(annualDiff)} / שנה
          </Badge>
          <span className="text-xs text-muted-foreground tabular-nums">
            ({monthlyDiff >= 0 ? '+' : ''}
            {formatWholeCurrency(monthlyDiff)} / חודש)
          </span>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>רכיב</TableHead>
            <TableHead className="text-end">הצעה א׳</TableHead>
            <TableHead className="text-end">הצעה ב׳</TableHead>
            <TableHead className="text-end">הפרש</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>נטו חודשי לבנק</TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(a.netMonthlyTakeHome)}
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(b.netMonthlyTakeHome)}
            </TableCell>
            <TableCell className="text-end font-medium tabular-nums">
              {b.netMonthlyTakeHome - a.netMonthlyTakeHome >= 0 ? '+' : ''}
              {formatWholeCurrency(b.netMonthlyTakeHome - a.netMonthlyTakeHome)}
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>חיסכון סוציאלי שנתי (פנסיה + קה״ש)</TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(a.annualSocialSavings)}
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(b.annualSocialSavings)}
            </TableCell>
            <TableCell className="text-end font-medium tabular-nums">
              {b.annualSocialSavings - a.annualSocialSavings >= 0 ? '+' : ''}
              {formatWholeCurrency(
                b.annualSocialSavings - a.annualSocialSavings,
              )}
            </TableCell>
          </TableRow>
          <TableRow>
            <TableCell>בונוס + RSU שנתי (נטו אחרי מס)</TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(a.annualBonusAndRsuNet)}
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(b.annualBonusAndRsuNet)}
            </TableCell>
            <TableCell className="text-end font-medium tabular-nums">
              {b.annualBonusAndRsuNet - a.annualBonusAndRsuNet >= 0 ? '+' : ''}
              {formatWholeCurrency(
                b.annualBonusAndRsuNet - a.annualBonusAndRsuNet,
              )}
            </TableCell>
          </TableRow>
          <TableRow className="font-semibold">
            <TableCell>סה״כ שווי נטו שנתי</TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(a.totalAnnualNetValue)}
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {formatWholeCurrency(b.totalAnnualNetValue)}
            </TableCell>
            <TableCell className="text-end tabular-nums">
              {annualDiff >= 0 ? '+' : ''}
              {formatWholeCurrency(annualDiff)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <ChartContainer config={compareChartConfig} className="h-56 w-full">
        <BarChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="metric" tickLine={false} axisLine={false} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => `₪${Math.round(v / 1000)}k`}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="offerA" fill="var(--color-offerA)" radius={4} />
          <Bar dataKey="offerB" fill="var(--color-offerB)" radius={4} />
        </BarChart>
      </ChartContainer>
    </div>
  )
}
