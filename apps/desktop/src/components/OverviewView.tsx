import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { isCardAccount, normalizeProviderCurrency } from '@tuck/shared'
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Circle,
  CircleAlert,
  Target,
  X,
} from 'lucide-react'
import { Cell, Pie, PieChart } from 'recharts'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './ui/collapsible'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Progress } from './ui/progress'
import { ChartContainer, ChartStyle } from './ui/chart'
import type { ChartConfig } from './ui/chart'
import { InsightsSection } from './InsightsSection'
import { Skeleton } from './ui/skeleton'
import { openAssistantWithPrompt } from '~/lib/assistantEvents'
import {
  clearOnboardingDismissed,
  computeMiniOnboardingChecklist,
  getOnboardingActiveStep,
  isOnboardingChecklistDismissed,
  isOnboardingDismissed,
  isOnboardingSkipped,
  resolveAutoOnboardingRedirect,
  setOnboardingActiveStep,
  setOnboardingChecklistDismissed,
} from '~/lib/onboarding'
import {
  formatAccountShort,
  formatCurrency,
  formatProvider,
  formatRate,
  formatShortDate,
  formatTimestamp,
  formatWholeCurrency,
} from '~/lib/format'
import {
  useAccounts,
  useAcknowledgeVisitDiff,
  useIbkrConnection,
  useManualAssets,
  useMonthlyCashFlow,
  useNetWealthBreakdown,
  usePensionOverview,
  usePortfolioOverview,
  useVisitDiff,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { PortfolioOverviewData } from '~/lib/trpc'

function valuation(
  amount: number | undefined,
  currency: string,
  rates: PortfolioOverviewData['fxRates'],
) {
  if (amount === undefined || currency === 'ILS') return { ils: amount }
  const fx = rates
    .filter(
      (r) =>
        r.rate > 0 &&
        ((r.fromCurrency === currency && r.toCurrency === 'ILS') ||
          (r.fromCurrency === 'ILS' && r.toCurrency === currency)),
    )
    .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
  if (!fx) return { ils: undefined }
  const rate = fx.fromCurrency === currency ? fx.rate : 1 / fx.rate
  return { ils: amount * rate, rate, rateDate: fx.reportDate }
}

type WealthKey = 'accounts' | 'investments' | 'liquid' | 'locked' | 'manual'

type WealthGroup = {
  key: WealthKey
  label: string
  amount: number | undefined
  to: '/accounts' | '/investments' | '/pension'
  locked?: boolean
}

const WEALTH_THEME: Record<WealthKey, { light: string; dark: string }> = {
  accounts: {
    light: 'oklch(0.6 0.118 184.704)',
    dark: 'oklch(0.777 0.152 181.912)',
  },
  investments: {
    light: 'oklch(0.546 0.245 262.881)',
    dark: 'oklch(0.707 0.165 254.624)',
  },
  liquid: {
    light: 'oklch(0.666 0.179 58.318)',
    dark: 'oklch(0.828 0.189 84.429)',
  },
  locked: {
    light: 'oklch(0.606 0.25 292.717)',
    dark: 'oklch(0.702 0.183 293.541)',
  },
  manual: {
    light: 'oklch(0.58 0.14 148)',
    dark: 'oklch(0.74 0.14 150)',
  },
}

function WealthSummary({
  groups,
  total,
  netEstimate,
  accessible,
  equityVestedNet,
  partial,
}: {
  groups: WealthGroup[]
  total?: number
  netEstimate?: number
  accessible?: number
  equityVestedNet?: number
  partial: boolean
}) {
  const [highlight, setHighlight] = useState<WealthKey | null>(null)
  const rawId = useId()
  const chartId = `wealth-${rawId.replace(/:/g, '')}`
  const chartConfig: ChartConfig = Object.fromEntries(
    groups.map(({ key, label }) => [
      key,
      { label, theme: WEALTH_THEME[key] },
    ]),
  )
  // Only known positive balances can contribute an arc. Keep liabilities in the net total.
  const slices = groups.flatMap(({ key, label, amount }) =>
    amount !== undefined && amount > 0
      ? [{ key, label, amount, fill: `var(--color-${key})` }]
      : [],
  )
  const chartTotal = slices.reduce((sum, slice) => sum + slice.amount, 0)
  const showChart = chartTotal > 0
  const hasNegative = groups.some(
    ({ amount }) => amount !== undefined && amount < 0,
  )
  const hasLocked = groups.some((group) => group.locked)
  const onlyGroup = groups.length === 1 ? groups[0] : undefined
  const formatted = formatWholeCurrency(total)
  return (
    <div
      data-chart={chartId}
      className={cn(
        'items-center gap-4',
        onlyGroup
          ? 'flex flex-wrap justify-between'
          : 'grid @xl/page:grid-cols-[2fr_3fr] @xl/page:gap-6 @2xl/page:gap-10 @4xl/page:gap-16',
      )}
    >
      {showChart && <ChartStyle id={chartId} config={chartConfig} />}
      <div
        className={cn(
          'flex flex-col gap-1',
          showChart &&
            'relative mx-auto aspect-square w-full max-w-48 items-center justify-center @2xl/page:max-w-56 @4xl/page:max-w-64',
        )}
      >
        {showChart ? (
          <>
            <ChartContainer
              config={chartConfig}
              initialDimension={{ width: 224, height: 224 }}
              className="aspect-square size-full"
              onMouseLeave={() => setHighlight(null)}
            >
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="amount"
                  nameKey="key"
                  innerRadius="74%"
                  outerRadius="94%"
                  paddingAngle={slices.length > 1 ? 2 : 0}
                  strokeWidth={0}
                  startAngle={90}
                  endAngle={-270}
                  isAnimationActive={false}
                  onMouseEnter={(_, index) =>
                    setHighlight(slices[index]?.key ?? null)
                  }
                  onMouseLeave={() => setHighlight(null)}
                >
                  {slices.map((slice) => (
                    <Cell
                      key={slice.key}
                      fill={slice.fill}
                      fillOpacity={
                        highlight && highlight !== slice.key ? 0.35 : 1
                      }
                      className="transition-opacity"
                    />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-6 text-center">
              <h2 className="text-xs text-muted-foreground @2xl/page:text-sm">
                סך ההון לפני מס{partial && ' (חלקי)'}
              </h2>
              <bdi
                dir="ltr"
                className={cn(
                  'w-fit font-semibold tracking-tight tabular-nums',
                  formatted.length > 10
                    ? 'text-lg @2xl/page:text-xl @4xl/page:text-2xl'
                    : 'text-xl @2xl/page:text-2xl @4xl/page:text-3xl',
                )}
              >
                {formatted}
              </bdi>
              {hasNegative && (
                <span className="text-[11px] text-muted-foreground">
                  חלוקת היתרות החיוביות
                </span>
              )}
              {netEstimate !== undefined &&
                total !== undefined &&
                Math.abs(total - netEstimate) >= 1 && (
                  <span className="text-[11px] text-muted-foreground">
                    נטו אחרי מס{' '}
                    <bdi dir="ltr" className="font-medium tabular-nums">
                      {formatWholeCurrency(netEstimate)}
                    </bdi>
                  </span>
                )}
            </div>
          </>
        ) : (
          <>
            <h2 className="text-sm text-muted-foreground">
              סך ההון לפני מס{partial && ' (חלקי)'}
            </h2>
            <bdi
              dir="ltr"
              className="w-fit text-3xl font-semibold tracking-tight tabular-nums @4xl/page:text-4xl"
            >
              {formatted}
            </bdi>
            {netEstimate !== undefined &&
              total !== undefined &&
              Math.abs(total - netEstimate) >= 1 && (
                <span className="text-xs text-muted-foreground">
                  הערכה אחרי מס:{' '}
                  <bdi dir="ltr" className="font-medium tabular-nums">
                    {formatWholeCurrency(netEstimate)}
                  </bdi>
                </span>
              )}
          </>
        )}
      </div>
      {onlyGroup ? (
        <Link
          to={onlyGroup.to}
          className="flex items-center gap-1 text-sm hover:underline"
        >
          {onlyGroup.label}
          <ChevronLeft className="size-4 text-muted-foreground" />
        </Link>
      ) : (
        <div className="flex min-w-0 flex-col">
          {hasLocked && accessible !== undefined && (
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 border-b pb-3">
              <h3 className="font-semibold">הון נגיש</h3>
              <bdi
                dir="ltr"
                className="text-xl font-semibold tabular-nums @lg/page:text-2xl"
              >
                {formatWholeCurrency(accessible)}
              </bdi>
            </div>
          )}
          {equityVestedNet !== undefined && equityVestedNet > 0 && (
            <Link
              to="/equity"
              className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 border-b pb-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <span>+ מניות עובדים שהבשילו (נטו משוער)</span>
              <bdi dir="ltr" className="font-medium tabular-nums">
                {formatWholeCurrency(equityVestedNet)}
              </bdi>
            </Link>
          )}
          {groups.map(({ key, label, amount, to, locked }, index) => {
            const hasPositiveAmount = amount !== undefined && amount > 0
            const showLockedDivider =
              locked && index > 0 && !groups[index - 1]?.locked
            return (
              <div
                key={key}
                className={cn(showLockedDivider && 'mt-1 border-t pt-1')}
              >
                <Link
                  to={to}
                  className="group flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm py-2 text-sm focus-visible:outline-ring @2xl/page:py-2.5"
                  title={
                    hasPositiveAmount
                      ? Math.round((amount / chartTotal) * 100) +
                        (hasNegative
                          ? '% מהיתרות החיוביות'
                          : partial
                            ? '% מההון הידוע'
                            : '% מסך ההון')
                      : undefined
                  }
                  onPointerEnter={() =>
                    setHighlight(hasPositiveAmount ? key : null)
                  }
                  onPointerLeave={() => setHighlight(null)}
                  onFocus={() => setHighlight(hasPositiveAmount ? key : null)}
                  onBlur={() => setHighlight(null)}
                >
                  <span className="flex items-center gap-2.5">
                    {showChart && (
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={
                          hasPositiveAmount
                            ? { backgroundColor: `var(--color-${key})` }
                            : undefined
                        }
                      />
                    )}
                    <span className="group-hover:underline group-focus-visible:underline">
                      {label}
                    </span>
                  </span>
                  <bdi dir="ltr" className="font-medium tabular-nums">
                    {formatWholeCurrency(amount)}
                  </bdi>
                </Link>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function OverviewView() {
  const navigate = useNavigate()
  const bank = useAccounts()
  const broker = usePortfolioOverview()
  const funds = usePensionOverview()
  const flow = useMonthlyCashFlow()
  const manual = useManualAssets()
  const { data: netWealth } = useNetWealthBreakdown()
  const { data: connection } = useIbkrConnection()
  const { data: visitDiff } = useVisitDiff()
  const { mutate: acknowledgeVisitDiff, isPending: isAcknowledgingVisitDiff } =
    useAcknowledgeVisitDiff()
  const didInitBaselineRef = useRef(false)
  const [checklistDismissed, setChecklistDismissed] = useState(() =>
    isOnboardingChecklistDismissed(),
  )
  const accounts = bank.data
  const portfolio = broker.data
  const pension = funds.data
  const cf = flow.data
  const manualData = manual.data

  const dataReady = Boolean(accounts && portfolio && pension && cf && manualData)

  const hasUserData = Boolean(
    (accounts && accounts.length > 0) ||
      (portfolio &&
        (portfolio.brokerageAccounts.length > 0 ||
          portfolio.equityGrants.length > 0)) ||
      (pension && pension.accounts.length > 0) ||
      (manualData && manualData.items.length > 0),
  )

  const autoRedirect = dataReady
    ? resolveAutoOnboardingRedirect({
        isFirstRun: !hasUserData,
        activeStep: getOnboardingActiveStep(),
        dismissed: isOnboardingDismissed(),
      })
    : { shouldRedirect: false }

  useEffect(() => {
    if (!autoRedirect.shouldRedirect) return
    void navigate({
      to: '/onboarding',
      search: autoRedirect.step ? { step: autoRedirect.step } : {},
      replace: true,
    })
  }, [autoRedirect.shouldRedirect, autoRedirect.step, navigate])

  useEffect(() => {
    if (
      !hasUserData ||
      !visitDiff ||
      visitDiff.hasBaseline ||
      didInitBaselineRef.current ||
      isAcknowledgingVisitDiff
    ) {
      return
    }
    didInitBaselineRef.current = true
    acknowledgeVisitDiff()
  }, [hasUserData, visitDiff, acknowledgeVisitDiff, isAcknowledgingVisitDiff])

  if (
    bank.isError ||
    broker.isError ||
    funds.isError ||
    flow.isError ||
    manual.isError
  )
    return (
      <Alert variant="destructive">
        <AlertTitle>לא ניתן לטעון את הסקירה</AlertTitle>
        <AlertDescription>
          בדקו את מצב המקורות לפני הסתמכות על הסכומים.
        </AlertDescription>
      </Alert>
    )
  if (!accounts || !portfolio || !pension || !cf || !manualData)
    return <Skeleton className="h-52" />
  if (autoRedirect.shouldRedirect) return <Skeleton className="h-52" />
  const rows = [
    ...accounts.map((a) => ({
      id: a.id,
      label:
        formatProvider(a.provider) +
        ' · ' +
        formatAccountShort(a.accountNumber),
      date: a.balanceDate,
      amount: a.balance,
      currency: normalizeProviderCurrency(a.currency),
      to: '/accounts' as const,
      checking:
        !isCardAccount(a) && !a.savingsAccount && a.accountKind !== 'savings',
    })),
    ...portfolio.brokerageAccounts.map((a) => ({
      id: a.id,
      label:
        formatProvider(a.provider) +
        ' · ' +
        formatAccountShort(a.accountNumber),
      date: a.navDate,
      amount: a.navInBase,
      currency: normalizeProviderCurrency(a.baseCurrency),
      to: '/investments' as const,
    })),
  ].map((a) => ({
    ...a,
    ...valuation(a.amount, a.currency, portfolio.fxRates),
  }))
  const known = rows.filter((a) => a.ils !== undefined)
  const manualIncluded = manualData.items.filter(
    (item) => item.includeInNetWorth,
  )
  const hasManual = manualIncluded.length > 0
  const manualNetIls = manualData.summary.netManualIls
  const hasManualAssets = manualIncluded.some((item) => item.side === 'asset')
  const hasManualLiabilities = manualIncluded.some(
    (item) => item.side === 'liability',
  )
  const missing =
    known.length !== rows.length ||
    manualData.summary.missingCurrencies.length > 0
  const base = known.reduce((sum, r) => sum + (r.ils ?? 0), 0)
  const hasFunds = pension.accounts.length > 0
  const hasWealth = known.length > 0 || hasFunds || hasManual
  const hasBank = rows.some(
    (row) => row.to === '/accounts' && row.checking && row.ils !== undefined,
  )
  const syncDates = accounts.map((a) => a.lastSuccessfulSyncAt).filter(Boolean)
  const margin = cf.forwardCash.freeAboveFloor
  const missingRates = [
    ...new Set([
      ...cf.untranslatedCurrencies,
      ...manualData.summary.missingCurrencies,
      ...rows
        .filter((r) => r.amount !== undefined && r.ils === undefined)
        .map((r) => r.currency),
    ]),
  ]
  const issues = [
    rows.some((r) => r.amount === undefined) && 'חסרות יתרות',
    missingRates.length > 0 && 'חסר שער המרה · ' + missingRates.join(', '),
    connection?.lastSyncStatus === 'error' && 'סנכרון תיק ההשקעות נכשל.',
    portfolio.recentBatches.some(
      (b, i, all) =>
        b.reconciliationStatus === 'failed' &&
        all.findIndex((x) => x.provider === b.provider) === i,
    ) && 'יש לבדוק ייבוא שנכשל.',
  ].filter(Boolean)
  const accessible = base + pension.totals.accessible
  const total = base + pension.totals.total + (hasManual ? manualNetIls : 0)
  const groups: WealthGroup[] = []
  function sumFor(to: '/accounts' | '/investments') {
    const valued = known.filter((row) => row.to === to)
    return valued.length
      ? valued.reduce((sum, row) => sum + (row.ils ?? 0), 0)
      : undefined
  }
  if (accounts.length)
    groups.push({
      key: 'accounts',
      label: 'בנקים וכרטיסים',
      amount: sumFor('/accounts'),
      to: '/accounts',
    })
  if (portfolio.brokerageAccounts.length)
    groups.push({
      key: 'investments',
      label: 'תיק השקעות',
      amount: sumFor('/investments'),
      to: '/investments',
    })
  if (pension.totals.accessible || (hasFunds && pension.totals.total === 0))
    groups.push({
      key: 'liquid',
      label: pension.totals.total === 0 ? 'פנסיה וגמל' : 'קופות נזילות',
      amount: pension.totals.accessible,
      to: '/pension',
    })
  const locked = pension.totals.lockedMediumTerm + pension.totals.retirement
  if (locked)
    groups.push({
      key: 'locked',
      label: 'פנסיה וקופות חסומות',
      amount: locked,
      to: '/pension',
      locked: true,
    })
  if (hasManual)
    groups.push({
      key: 'manual',
      label:
        hasManualAssets && hasManualLiabilities
          ? 'נכסים והתחייבויות ידניים'
          : hasManualAssets
            ? 'נכסים ידניים'
            : 'התחייבויות ידניות',
      amount: manualNetIls,
      to: '/accounts',
      locked: true,
    })
  const hasEquity = portfolio.equityGrants.length > 0
  const isFirstRun = !hasUserData
  const hasBankAccount = accounts.some((a) => !isCardAccount(a))
  const hasCardAccount = accounts.some((a) => isCardAccount(a))
  const hasAssetsOrPension =
    pension.accounts.length > 0 ||
    manualData.items.length > 0 ||
    portfolio.brokerageAccounts.length > 0 ||
    portfolio.positions.length > 0 ||
    portfolio.equityGrants.length > 0
  const miniChecklist = computeMiniOnboardingChecklist({
    skipped: isOnboardingSkipped(),
    checklistDismissed,
    hasBankAccount,
    hasCardAccount,
    hasAssetsOrPension,
  })
  const remaining = cf.spending.remainingToSpend
  const visibleVisitChanges = visitDiff?.hasBaseline
    ? visitDiff.changes.slice(0, 3)
    : []
  const hasVisitWarning = visibleVisitChanges.some(
    (change) => change.severity === 'warning',
  )

  return (
    <div className="flex flex-col gap-5">
      {miniChecklist.visible && (
        <section
          aria-label="השלימו את ההגדרה הראשונית"
          className="flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-3.5 @lg/page:px-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">
                השלימו את ההגדרה הראשונית
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {miniChecklist.completedCount}/{miniChecklist.totalCount}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="הסתר"
              title="הסתר"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => {
                setOnboardingChecklistDismissed()
                setChecklistDismissed(true)
              }}
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </div>
          <ul className="flex flex-col divide-y divide-border/60">
            {miniChecklist.items.map((item) => {
              const rowInner = (
                <>
                  <span className="flex min-w-0 items-center gap-2.5">
                    {item.done ? (
                      <CheckCircle2
                        aria-hidden
                        className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      />
                    ) : (
                      <Circle
                        aria-hidden
                        className="size-4 shrink-0 text-muted-foreground/50"
                      />
                    )}
                    <span
                      className={cn(
                        'truncate text-sm',
                        item.done
                          ? 'text-muted-foreground line-through'
                          : 'font-medium text-foreground group-hover:underline',
                      )}
                    >
                      {item.label}
                    </span>
                  </span>
                  {!item.done && (
                    <ChevronLeft
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                    />
                  )}
                </>
              )

              if (item.done) {
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 py-2 first:pt-0.5 last:pb-0.5"
                  >
                    {rowInner}
                  </li>
                )
              }

              return (
                <li key={item.id} className="first:pt-0.5 last:pb-0.5">
                  {item.to === '/onboarding' ? (
                    <Link
                      to="/onboarding"
                      search={item.search}
                      className="group flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-2 text-start transition-colors hover:bg-muted/60 focus-visible:outline-ring"
                    >
                      {rowInner}
                    </Link>
                  ) : (
                    <Link
                      to="/sources"
                      className="group flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-2 text-start transition-colors hover:bg-muted/60 focus-visible:outline-ring"
                    >
                      {rowInner}
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {visibleVisitChanges.length > 0 && visitDiff && (
        <section
          aria-label="מה השתנה מאז הביקור האחרון"
          className={cn(
            'flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 @lg/page:px-5',
            hasVisitWarning && 'border-amber-500/40',
          )}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>מאז הביקור האחרון</span>
              {visitDiff.changes.length > visibleVisitChanges.length && (
                <span className="tabular-nums">
                  (+{visitDiff.changes.length - visibleVisitChanges.length}{' '}
                  נוספים)
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={isAcknowledgingVisitDiff}
              onClick={() => acknowledgeVisitDiff()}
            >
              הבנתי
            </Button>
          </div>
          <div className="flex flex-col gap-1">
            {visibleVisitChanges.map((change) => {
              const rowClassName =
                'group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start text-sm transition-colors hover:bg-muted/60 focus-visible:outline-ring'
              const rowContent = (
                <>
                  <span className="flex min-w-0 items-center gap-2">
                    {change.severity === 'warning' ? (
                      <CircleAlert
                        aria-hidden
                        className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="size-1.5 shrink-0 rounded-full bg-primary/60"
                      />
                    )}
                    <span className="truncate font-medium group-hover:underline">
                      {change.headlineHe}
                    </span>
                  </span>
                  <ChevronLeft
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                  />
                </>
              )

              if (change.linkTo === '/scenarios') {
                return (
                  <button
                    key={change.id}
                    type="button"
                    title={change.detailHe}
                    className={rowClassName}
                    onClick={() => openAssistantWithPrompt(change.headlineHe)}
                  >
                    {rowContent}
                  </button>
                )
              }

              return (
                <Link
                  key={change.id}
                  to={change.linkTo}
                  title={change.detailHe}
                  className={rowClassName}
                >
                  {rowContent}
                </Link>
              )
            })}
          </div>
        </section>
      )}
      {rows.length || hasFunds || hasManual ? (
        <section className="rounded-xl border bg-card px-5 @lg/page:px-7">
          <div className="py-5 @2xl/page:py-8">
            <WealthSummary
              groups={groups}
              total={hasWealth ? total : undefined}
              netEstimate={
                hasWealth && netWealth
                  ? total -
                    netWealth.brokerage.estimatedTaxIls -
                    netWealth.pension.gemelEstimatedTaxIls
                  : undefined
              }
              accessible={hasWealth ? accessible : undefined}
              equityVestedNet={netWealth?.equity.totalVestedNetIls}
              partial={missing}
            />
          </div>
          <Collapsible className="border-t py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <CollapsibleTrigger className="group flex items-center gap-2 rounded-md py-2 text-sm font-medium hover:underline focus-visible:outline-ring">
                פירוט לפי חשבון
                <ChevronDown
                  aria-hidden
                  className="size-4 text-muted-foreground transition-transform group-aria-expanded:rotate-180"
                />
              </CollapsibleTrigger>
              {hasEquity && (
                <Link
                  className="py-2 text-xs text-muted-foreground hover:text-foreground hover:underline"
                  to="/equity"
                >
                  לא כולל מניות עובדים
                </Link>
              )}
            </div>
            <CollapsibleContent>
              <div className="flex flex-col gap-3 py-3 text-sm">
                {syncDates.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    עדכון בנק וכרטיסים אחרון ·{' '}
                    {formatTimestamp(Math.max(...syncDates))}
                  </span>
                )}
                {rows.map((r) => (
                  <Link
                    key={r.id}
                    to={r.to}
                    className="flex flex-wrap items-baseline justify-between gap-2 hover:underline"
                  >
                    <span>
                      {r.label}{' '}
                      {r.date && <small>{formatShortDate(r.date)}</small>}
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      {r.currency !== 'ILS' && r.amount !== undefined && (
                        <small>
                          <bdi dir="ltr">
                            {formatCurrency(r.amount, r.currency)}
                          </bdi>{' '}
                          ·{' '}
                          {r.rate ? (
                            <>
                              שער {formatRate(r.rate)} ·{' '}
                              {formatShortDate(r.rateDate)}
                            </>
                          ) : (
                            'חסר שער'
                          )}
                        </small>
                      )}
                      <bdi dir="ltr">{formatCurrency(r.ils)}</bdi>
                    </span>
                  </Link>
                ))}
                {hasFunds && (
                  <Link
                    to="/pension"
                    className="flex flex-wrap justify-between gap-2 hover:underline"
                  >
                    <span>
                      פנסיה וגמל · {formatShortDate(pension.asOfDate)}
                    </span>
                    <span>
                      נזיל{' '}
                      <bdi dir="ltr">
                        {formatCurrency(pension.totals.accessible)}
                      </bdi>{' '}
                      · סה״כ{' '}
                      <bdi dir="ltr">
                        {formatCurrency(pension.totals.total)}
                      </bdi>
                    </span>
                  </Link>
                )}
                {hasManual &&
                  manualIncluded.map((item) => {
                    const signedIls =
                      item.amountIls !== null
                        ? item.side === 'liability'
                          ? -item.amountIls
                          : item.amountIls
                        : undefined
                    return (
                      <Link
                        key={item.id}
                        to="/accounts"
                        className="flex flex-wrap items-baseline justify-between gap-2 hover:underline"
                      >
                        <span>
                          {item.name}{' '}
                          <small className="text-muted-foreground">
                            {item.side === 'liability' ? 'התחייבות' : 'נכס ידני'}
                          </small>
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          {item.currency !== 'ILS' && (
                            <small>
                              <bdi dir="ltr">
                                {formatCurrency(item.amount, item.currency)}
                              </bdi>{' '}
                              ·{' '}
                              {item.fxRate ? (
                                <>
                                  שער {formatRate(item.fxRate)}
                                  {item.fxAsOfDate &&
                                    ` · ${formatShortDate(item.fxAsOfDate)}`}
                                </>
                              ) : (
                                'חסר שער'
                              )}
                            </small>
                          )}
                          <bdi
                            dir="ltr"
                            className={cn(
                              item.side === 'liability' && 'text-destructive',
                            )}
                          >
                            {formatCurrency(signedIls)}
                          </bdi>
                        </span>
                      </Link>
                    )
                  })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </section>
      ) : isFirstRun ? (
        !miniChecklist.visible && (
          <section className="flex flex-col items-start gap-4 rounded-xl border bg-card p-5 @lg/page:p-7">
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-semibold tracking-tight">
                ברוכים הבאים ל־Tuck
              </h2>
              <p className="text-sm text-muted-foreground">
                עדיין לא חוברו מקורות נתונים. אפשר להפעיל את אשף ההתחלה המהירה
                או לעבור ישירות למקורות וסנכרון.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                nativeButton={false}
                render={
                  <Link
                    to="/onboarding"
                    search={{ step: 1 }}
                    onClick={() => {
                      clearOnboardingDismissed()
                      setOnboardingActiveStep(1)
                    }}
                  />
                }
              >
                התחלה מהירה (3 שלבים)
                <ArrowLeft data-icon="inline-end" />
              </Button>
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link to="/sources" />}
              >
                להגדרת מקורות נתונים
              </Button>
            </div>
          </section>
        )
      ) : (
        <section className="flex flex-col items-start gap-4 rounded-xl border bg-card p-6">
          <h2 className="text-xl font-semibold">מניות עובדים מוצגות בנפרד</h2>
          <Link className="text-sm underline" to="/equity">
            למניות העובדים
          </Link>
          <Button nativeButton={false} render={<Link to="/sources" />}>
            להגדרת מקורות נתונים
          </Button>
        </section>
      )}
      {hasUserData && <InsightsSection />}
      {accounts.length > 0 && (
        <Link
          to="/cashflow"
          className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-card p-5 hover:bg-muted/60 focus-visible:outline-ring @lg/page:px-7 @2xl/page:grid-cols-[1fr_1fr_1fr_auto]"
        >
          <h2 className="font-semibold">
            תזרים {cf.monthLabel}
            {cf.untranslatedCurrencies.length > 0 && ' (חלקי)'}
          </h2>
          <div className="col-span-full flex flex-wrap items-baseline justify-between gap-x-2 @2xl/page:col-span-1 @2xl/page:flex-col @2xl/page:items-start">
            <span className="text-sm text-muted-foreground">
              {remaining < 0 ? 'חסר לפי הצפי' : 'נותר להוצאות לפי הצפי'}
            </span>
            <bdi
              dir="ltr"
              className={cn(
                'text-xl font-semibold',
                remaining < 0 && 'text-destructive',
              )}
            >
              {formatWholeCurrency(Math.abs(remaining))}
            </bdi>
          </div>
          <div className="col-span-full flex flex-wrap items-baseline justify-between gap-x-2 @2xl/page:col-span-1 @2xl/page:flex-col @2xl/page:items-start">
            <span className="text-sm text-muted-foreground">
              {!hasBank
                ? 'חסרה יתרת עו״ש'
                : margin < 0
                  ? 'חסר לסכום החירום'
                  : 'מעל סכום החירום'}
            </span>
            <bdi
              dir="ltr"
              className={cn(
                'text-xl font-semibold',
                hasBank && margin < 0 && 'text-destructive',
              )}
            >
              {formatWholeCurrency(hasBank ? Math.abs(margin) : undefined)}
            </bdi>
          </div>
          <ChevronLeft className="col-start-2 row-start-1 size-4 text-muted-foreground group-hover:text-foreground @2xl/page:col-start-4" />
        </Link>
      )}
      {accounts.length > 0 &&
        (() => {
          const budgeted = cf.categories
            .filter((c) => c.target !== null && c.target > 0)
            .map((c) => ({
              category: c.category,
              amount: c.amount,
              target: c.target!,
              pct: Math.round((c.amount / c.target!) * 100),
            }))
            .sort((a, b) => b.pct - a.pct)
            .slice(0, 4)

          if (budgeted.length === 0) return null

          return (
            <Link
              to="/cashflow"
              className="group flex flex-col gap-3 rounded-xl border bg-card p-5 hover:bg-muted/40 focus-visible:outline-ring @lg/page:px-7"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="size-4 text-muted-foreground" />
                  <h2 className="font-semibold">
                    תקציבים · {cf.monthLabel}
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
                  לכל התקציבים
                  <ChevronLeft className="size-3.5" />
                </span>
              </div>
              <div className="grid gap-3 @2xl/page:grid-cols-2">
                {budgeted.map((b) => {
                  const over = b.amount > b.target
                  const aheadOfPace =
                    !over &&
                    cf.isCurrentMonth &&
                    b.pct >= 50 &&
                    b.pct >= cf.monthProgressPct + 15
                  return (
                    <div key={b.category} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-medium">
                          <span>{b.category}</span>
                          {over && (
                            <Badge
                              variant="outline"
                              className="h-4 border-destructive/40 bg-destructive/10 px-1 text-[10px] text-destructive"
                            >
                              חריגה
                            </Badge>
                          )}
                          {aheadOfPace && (
                            <Badge
                              variant="outline"
                              className="h-4 border-amber-500/40 bg-amber-500/10 px-1 text-[10px] text-amber-700 dark:text-amber-300"
                            >
                              מעל הקצב
                            </Badge>
                          )}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          <bdi dir="ltr">{formatWholeCurrency(b.amount)}</bdi>{' '}
                          /{' '}
                          <bdi dir="ltr">{formatWholeCurrency(b.target)}</bdi>{' '}
                          ({b.pct}%)
                        </span>
                      </div>
                      <div className="relative">
                        <Progress
                          value={Math.min(100, b.pct)}
                          className={cn(
                            'h-1.5',
                            over &&
                              '[&_[data-slot=progress-indicator]]:bg-destructive',
                            aheadOfPace &&
                              '[&_[data-slot=progress-indicator]]:bg-amber-500',
                          )}
                        />
                        {cf.isCurrentMonth && (
                          <span
                            className="absolute -top-0.5 h-2.5 w-0.5 bg-foreground/70"
                            style={{
                              insetInlineStart: `${cf.monthProgressPct}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </Link>
          )
        })()}
      {issues.length > 0 && (
        <Link
          to="/sources"
          className="flex w-fit flex-wrap items-center gap-2 text-sm text-muted-foreground hover:underline"
        >
          <CircleAlert className="size-4" />
          {issues.join(' · ')}
          <ArrowLeft className="size-4" />
        </Link>
      )}
    </div>
  )
}
