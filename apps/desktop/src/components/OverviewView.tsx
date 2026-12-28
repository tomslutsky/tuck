import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Award,
  CreditCard,
  Landmark,
  RefreshCw,
  Shield,
  TrendingUp,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import { Progress } from '~/components/ui/progress'
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
import {
  formatAccountShort,
  formatCurrency,
  formatProvider,
  formatShares,
  formatShortDate,
  formatSignedCurrency,
  formatTimestamp,
  isCardProvider,
} from '~/lib/format'
import {
  useAccounts,
  useMonthlyCashFlow,
  useMonthlySpendingSummary,
  usePensionOverview,
  usePortfolioOverview,
  useTransactionStats,
  useTransactions,
} from '~/lib/trpc'

export function OverviewView() {
  const { data: accounts } = useAccounts()
  const { data: stats } = useTransactionStats()
  const { data: recentTransactions } = useTransactions({ limit: 12 })
  const { data: monthBreakdown } = useMonthlySpendingSummary()
  const { data: cashflow } = useMonthlyCashFlow()
  const { data: portfolio } = usePortfolioOverview()
  const { data: pension } = usePensionOverview()

  const cashSnapshot = useMemo(() => {
    if (!accounts) return null
    const banks = accounts.filter((a) => !isCardProvider(a.provider))
    const cards = accounts.filter((a) => isCardProvider(a.provider))
    const activeCards = cards
      .filter((a) => a.balance !== undefined && a.balance !== 0)
      .sort((a, b) => Math.abs(b.balance ?? 0) - Math.abs(a.balance ?? 0))

    const checkingCash = banks.reduce((sum, a) => sum + (a.balance ?? 0), 0)
    const openCardCharges = cards.reduce((sum, a) => sum + (a.balance ?? 0), 0)
    const netAfterCards = checkingCash + openCardCharges
    const latestSync = accounts.reduce<number | null>(
      (latest, acc) =>
        latest === null || acc.lastSuccessfulSyncAt > latest
          ? acc.lastSuccessfulSyncAt
          : latest,
      null,
    )

    return {
      banks,
      activeCards,
      inactiveCardCount: cards.length - activeCards.length,
      checkingCash,
      openCardCharges,
      netAfterCards,
      hasChecking: banks.some((b) => b.balance !== undefined),
      hasOpenCards: activeCards.length > 0,
      latestSync,
    }
  }, [accounts])

  const primaryBrokerage = portfolio?.brokerageAccounts[0]
  const totalBrokerageNav = portfolio?.brokerageAccounts.reduce(
    (sum, acc) => sum + (acc.navInBase ?? 0),
    0,
  )
  const brokerageCurrency = primaryBrokerage?.baseCurrency ?? 'USD'
  const hasBrokerage = Boolean(
    portfolio &&
      portfolio.brokerageAccounts.length > 0 &&
      totalBrokerageNav !== undefined,
  )
  const vestedShares = portfolio?.equitySummary.vestedUnsoldShares ?? 0
  const unvestedShares =
    portfolio?.equitySummary.unvestedSharesExcludedFromWealth ?? 0

  const netWorth = useMemo(() => {
    if (!cashSnapshot) return null
    const liquidNetIls = cashSnapshot.netAfterCards

    const findFxToIls = (
      fromCurrency: string,
    ) => {
      if (fromCurrency === 'ILS') return { rate: 1, date: '' }
      if (!portfolio?.fxRates?.length) return null
      const direct = [...portfolio.fxRates]
        .filter(
          (r) => r.fromCurrency === fromCurrency && r.toCurrency === 'ILS',
        )
        .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
      if (direct && direct.rate > 0) {
        return { rate: direct.rate, date: direct.reportDate }
      }
      const inverse = [...portfolio.fxRates]
        .filter(
          (r) => r.fromCurrency === 'ILS' && r.toCurrency === fromCurrency,
        )
        .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
      if (inverse && inverse.rate > 0) {
        return { rate: 1 / inverse.rate, date: inverse.reportDate }
      }
      return null
    }

    let brokerageInIls: number | null = null
    let fxUsed: { rate: number; date: string } | null = null
    let untranslatedBrokerage: { amount: number; currency: string } | null = null

    if (portfolio && portfolio.brokerageAccounts.length > 0) {
      let translatedSum = 0
      let translatedAny = false
      for (const acct of portfolio.brokerageAccounts) {
        if (acct.navInBase === undefined) continue
        if (acct.baseCurrency === 'ILS') {
          translatedSum += acct.navInBase
          translatedAny = true
        } else {
          const fx = findFxToIls(acct.baseCurrency)
          if (fx) {
            translatedSum += acct.navInBase * fx.rate
            translatedAny = true
            if (!fxUsed && fx.date) fxUsed = fx
          } else if (!untranslatedBrokerage) {
            untranslatedBrokerage = {
              amount: acct.navInBase,
              currency: acct.baseCurrency,
            }
          }
        }
      }
      if (translatedAny) brokerageInIls = translatedSum
    }

    const accessiblePensionIls = pension?.totals.accessible ?? 0
    const pensionTotalIls = pension?.totals.total ?? 0
    const accessibleIls =
      liquidNetIls + (brokerageInIls ?? 0) + accessiblePensionIls
    const totalIls = liquidNetIls + (brokerageInIls ?? 0) + pensionTotalIls

    // Value each equity grant individually using its own employerSymbol & currency
    const totalRsuShares = vestedShares + unvestedShares
    let rsuEstimatedIls: number | null = null
    if (portfolio?.equityGrants.length && totalRsuShares > 0) {
      let sumIls = 0
      let allValued = true
      for (const grant of portfolio.equityGrants) {
        const grantShares =
          Math.max(0, grant.vestedShares - grant.soldShares) +
          Math.max(0, grant.unvestedShares)
        if (grantShares <= 0) continue
        const sym = grant.employerSymbol.toUpperCase()
        const latestQuote = [...(portfolio.symbolPrices ?? [])]
          .filter((q) => q.symbol.toUpperCase() === sym)
          .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
        const matchingPos = portfolio.positions.find(
          (p) =>
            p.symbol.toUpperCase() === sym &&
            p.markPrice !== undefined &&
            p.markPrice > 0,
        )
        const price = latestQuote?.price ?? matchingPos?.markPrice
        const currency = latestQuote?.currency ?? matchingPos?.currency ?? 'USD'
        const fx = price ? findFxToIls(currency) : null
        if (price && fx) {
          sumIls += price * grantShares * fx.rate
          if (!fxUsed && fx.date) fxUsed = fx
        } else {
          allValued = false
        }
      }
      if (allValued && sumIls > 0) {
        rsuEstimatedIls = sumIls
      }
    }
    const withRsuIls =
      rsuEstimatedIls !== null ? totalIls + rsuEstimatedIls : null

    return {
      accessibleIls,
      totalIls,
      withRsuIls,
      rsuEstimatedIls,
      totalRsuShares,
      liquidNetIls,
      brokerageInIls,
      accessiblePensionIls,
      pensionTotalIls,
      fxUsed,
      untranslatedBrokerage,
    }
  }, [
    cashSnapshot,
    pension?.totals.accessible,
    pension?.totals.total,
    portfolio,
    unvestedShares,
    vestedShares,
  ])

  return (
    <div className="flex flex-col gap-6">
      {/* Hero Net Worth + Household Snapshot */}
      <section className="rounded-xl border bg-card p-5">
        {cashSnapshot === null || netWorth === null ? (
          <div className="flex flex-col gap-5">
            <Skeleton className="h-12 w-56" />
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* 3-Tier Wealth Headline: Accessible | Total incl. Pension | With RSUs */}
            <div className="flex flex-col gap-4">
              <div className="grid gap-5 lg:grid-cols-3">
                {/* 1. Accessible / Liquid Net Worth */}
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    שווי נגיש (נזיל · לפני מס)
                  </span>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span
                      dir="ltr"
                      className="text-3xl font-semibold tracking-tight text-foreground tabular-nums"
                    >
                      {formatCurrency(netWorth.accessibleIls, 'ILS')}
                    </span>
                    {netWorth.untranslatedBrokerage && (
                      <span
                        dir="ltr"
                        className="text-base font-medium text-muted-foreground tabular-nums"
                      >
                        +{' '}
                        {formatCurrency(
                          netWorth.untranslatedBrokerage.amount,
                          netWorth.untranslatedBrokerage.currency,
                        )}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    עו״ש נטו
                    {netWorth.brokerageInIls !== null && ' + תיק השקעות'}
                    {netWorth.accessiblePensionIls > 0 && ' + גמל והשתלמות נזילה'}
                  </p>
                </div>

                {/* 2. Total Net Worth incl. Pension & Locked Hishtalmut */}
                <div className="flex flex-col gap-1 lg:border-s lg:ps-5">
                  <span className="text-xs font-medium text-muted-foreground">
                    סה״כ הון (כולל פנסיה וגמל)
                  </span>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span
                      dir="ltr"
                      className="text-3xl font-semibold tracking-tight text-foreground tabular-nums"
                    >
                      {formatCurrency(netWorth.totalIls, 'ILS')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    נגיש + פנסיה וקרנות השתלמות חסומות
                    {netWorth.fxUsed && (
                      <>
                        {' '}
                        (שער{' '}
                        <span dir="ltr" className="inline-block tabular-nums">
                          {netWorth.fxUsed.rate.toFixed(2)}
                        </span>
                        )
                      </>
                    )}
                  </p>
                </div>

                {/* 3. With RSUs (vested + unvested) */}
                <div className="flex flex-col gap-1 lg:border-s lg:ps-5">
                  <span className="text-xs font-medium text-muted-foreground">
                    כולל מניות עובדים (RSU · לפני מס)
                  </span>
                  <div className="flex flex-wrap items-baseline gap-2">
                    {netWorth.withRsuIls !== null ? (
                      <span
                        dir="ltr"
                        className="text-3xl font-semibold tracking-tight text-foreground tabular-nums"
                      >
                        {formatCurrency(netWorth.withRsuIls, 'ILS')}
                      </span>
                    ) : netWorth.totalRsuShares > 0 ? (
                      <span className="text-2xl font-semibold tracking-tight text-foreground">
                        <span dir="ltr" className="inline-block tabular-nums">
                          {formatCurrency(netWorth.totalIls, 'ILS')}
                        </span>{' '}
                        <span className="text-base font-medium text-muted-foreground">
                          + {formatShares(netWorth.totalRsuShares)}
                        </span>
                      </span>
                    ) : (
                      <span
                        dir="ltr"
                        className="text-3xl font-semibold tracking-tight text-muted-foreground tabular-nums"
                      >
                        —
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {netWorth.totalRsuShares > 0 ? (
                      <>
                        {vestedShares > 0 && `${formatShares(vestedShares)} בשלות`}
                        {vestedShares > 0 && unvestedShares > 0 && ' · '}
                        {unvestedShares > 0 &&
                          `${formatShares(unvestedShares)} עתידיות`}
                        {netWorth.rsuEstimatedIls !== null && (
                          <>
                            {' '}
                            (≈{' '}
                            <span dir="ltr" className="inline-block tabular-nums">
                              {formatCurrency(netWorth.rsuEstimatedIls, 'ILS')}
                            </span>
                            )
                          </>
                        )}
                      </>
                    ) : (
                      'ייבאו מענקים מ־Schwab להכללת מניות עובדים'
                    )}
                  </p>
                </div>
              </div>

              {netWorth.untranslatedBrokerage && (
                <p className="text-xs text-muted-foreground">
                  תיק ההשקעות מוצג בנפרד עד לקליטת שער המרה לשקל
                </p>
              )}
            </div>

            <Separator />

            {/* 5 Pillars Breakdown */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  מזומן בבנק (עו״ש)
                </span>
                <span
                  dir="ltr"
                  className="text-start text-xl font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {cashSnapshot.hasChecking
                    ? formatCurrency(cashSnapshot.checkingCash, 'ILS')
                    : '—'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {cashSnapshot.hasOpenCards ? (
                    <>
                      נטו לאחר אשראי:{' '}
                      <span
                        dir="ltr"
                        className="inline-block font-medium text-chart-4 tabular-nums"
                      >
                        {formatCurrency(cashSnapshot.netAfterCards, 'ILS')}
                      </span>
                    </>
                  ) : (
                    `${cashSnapshot.banks.length} חשבונות בנק`
                  )}
                </span>
              </div>

              <div className="flex flex-col gap-1 sm:border-s sm:ps-5">
                <span className="text-xs text-muted-foreground">
                  חיובי אשראי פתוחים
                </span>
                <span
                  dir="ltr"
                  className="text-start text-xl font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {cashSnapshot.hasOpenCards
                    ? formatCurrency(cashSnapshot.openCardCharges, 'ILS')
                    : '₪0.00'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {cashSnapshot.activeCards.length} כרטיסים עם יתרה פתוחה
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:border-s lg:ps-5">
                <span className="text-xs text-muted-foreground">
                  תיק השקעות (לפני מס)
                </span>
                <span
                  dir="ltr"
                  className="text-start text-xl font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {hasBrokerage
                    ? formatCurrency(totalBrokerageNav, brokerageCurrency)
                    : '—'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {hasBrokerage
                    ? `כולל מזומן · ${portfolio!.positions.length} החזקות`
                    : 'טרם חובר IBKR'}
                </span>
              </div>

              <div className="flex flex-col gap-1 sm:border-s sm:ps-5">
                <span className="text-xs text-muted-foreground">
                  מניות עובדים (לפני מס)
                </span>
                <span
                  dir="ltr"
                  className="text-start text-xl font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {vestedShares > 0
                    ? `${formatShares(vestedShares)} בשלות`
                    : '—'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {unvestedShares > 0
                    ? `${formatShares(unvestedShares)} טרם הבשילו (לא בעושר)`
                    : 'טרם נוספו מענקים'}
                </span>
              </div>

              <div className="flex flex-col gap-1 lg:border-s lg:ps-5">
                <span className="text-xs text-muted-foreground">
                  פנסיה וגמל (המסלקה)
                </span>
                <span
                  dir="ltr"
                  className="text-start text-xl font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {pension && pension.totals.total > 0
                    ? formatCurrency(pension.totals.total, 'ILS')
                    : '—'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {pension && pension.accounts.length > 0 ? (
                    <>
                      בינוני:{' '}
                      <span dir="ltr" className="inline-block tabular-nums">
                        {formatCurrency(
                          pension.totals.accessible +
                            pension.totals.lockedMediumTerm,
                          'ILS',
                        )}
                      </span>{' '}
                      · פרישה:{' '}
                      <span dir="ltr" className="inline-block tabular-nums">
                        {formatCurrency(pension.totals.retirement, 'ILS')}
                      </span>
                    </>
                  ) : (
                    'טרם יובא דוח מסלקה'
                  )}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Main 2-column Overview Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Primary Column: Cash Flow Snapshot + This Month Spending + Recent Transactions */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          {cashflow && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div className="flex flex-col gap-0.5">
                  <CardTitle className="text-base">
                    תזרים החודש · {cashflow.monthLabel}
                  </CardTitle>
                  <CardDescription>
                    יום {cashflow.dayOfMonth} מתוך {cashflow.daysInMonth} (
                    {cashflow.monthProgressPct}%) · לפי תאריך עסקה
                  </CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  render={<Link to="/cashflow" />}
                >
                  לתזרים המלא
                  <ArrowLeft data-icon="inline-end" />
                </Button>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">
                    נשאר להוציא החודש
                  </span>
                  <span
                    dir="ltr"
                    className={
                      cashflow.spending.remainingToSpend >= 0
                        ? 'text-start text-lg font-semibold text-chart-4 tabular-nums'
                        : 'text-start text-lg font-semibold text-destructive tabular-nums'
                    }
                  >
                    {formatSignedCurrency(
                      cashflow.spending.remainingToSpend,
                      'ILS',
                    )}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    ≈{' '}
                    <span dir="ltr" className="tabular-nums">
                      {formatCurrency(
                        Math.max(0, cashflow.spending.remainingPerWeek),
                        'ILS',
                      )}
                    </span>{' '}
                    לשבוע
                  </span>
                </div>

                <div className="flex flex-col gap-0.5 sm:border-s sm:ps-4">
                  <span className="text-xs text-muted-foreground">
                    הוצאות שוטפות מול הכנסות
                  </span>
                  <span
                    dir="ltr"
                    className="text-start text-lg font-semibold tabular-nums"
                  >
                    {formatCurrency(cashflow.spending.operating, 'ILS')}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    מתוך{' '}
                    <span dir="ltr" className="tabular-nums">
                      {formatCurrency(cashflow.income.expected, 'ILS')}
                    </span>{' '}
                    צפי הכנסות
                  </span>
                </div>

                <div className="flex flex-col gap-0.5 sm:border-s sm:ps-4">
                  <span className="text-xs text-muted-foreground">
                    פנוי בעו״ש מעל הרצפה
                  </span>
                  <span
                    dir="ltr"
                    className={
                      cashflow.forwardCash.freeAboveFloor >= 0
                        ? 'text-start text-lg font-semibold text-foreground tabular-nums'
                        : 'text-start text-lg font-semibold text-destructive tabular-nums'
                    }
                  >
                    {formatSignedCurrency(
                      cashflow.forwardCash.freeAboveFloor,
                      'ILS',
                    )}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    לאחר אשראי וייעודים (
                    <span dir="ltr" className="tabular-nums">
                      {formatCurrency(cashflow.forwardCash.lockedEarmarks, 'ILS')}
                    </span>
                    )
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base">
                  הוצאות החודש לפי קטגוריה
                </CardTitle>
                <CardDescription>
                  {monthBreakdown
                    ? `${monthBreakdown.monthLabel} · ללא העברות וסליקת אשראי`
                    : 'טוען נתוני הוצאות...'}
                </CardDescription>
              </div>
              {monthBreakdown && (
                <div
                  dir="ltr"
                  className="text-lg font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {formatCurrency(monthBreakdown.totalSpent, 'ILS')}
                </div>
              )}
            </CardHeader>

            <CardContent>
              {!monthBreakdown ? (
                <div className="flex flex-col gap-3">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : monthBreakdown.topCategories.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">
                  עדיין לא נרשמו הוצאות בחודש הנוכחי.
                </p>
              ) : (
                <div className="flex flex-col gap-3.5">
                  {monthBreakdown.topCategories.map(({ category, amount }) => {
                    const pct =
                      monthBreakdown.totalSpent > 0
                        ? Math.round((amount / monthBreakdown.totalSpent) * 100)
                        : 0
                    return (
                      <div key={category} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="font-medium text-foreground">
                            {category}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {pct}%
                            </span>
                            <span
                              dir="ltr"
                              className="font-medium text-foreground tabular-nums"
                            >
                              {formatCurrency(amount, 'ILS')}
                            </span>
                          </div>
                        </div>
                        <Progress value={pct} className="h-1.5" />
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base">תנועות אחרונות</CardTitle>
                <CardDescription>
                  {stats
                    ? `מתוך ${stats.totalCount.toLocaleString('he-IL')} תנועות מותאמות`
                    : 'התנועות העדכניות ביותר בכל החשבונות'}
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                render={<Link to="/transactions" />}
              >
                לכל התנועות
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </CardHeader>

            <CardContent className="flex flex-col divide-y p-0">
              {recentTransactions === undefined ? (
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : recentTransactions.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground">
                  אין תנועות מסונכרנות עדיין.
                </p>
              ) : (
                recentTransactions.slice(0, 8).map((txn) => {
                  const category =
                    txn.household?.category ??
                    txn.autoCategory ??
                    txn.providerCategory
                  const isInflow = txn.chargedAmount > 0
                  return (
                    <Link
                      key={txn.id}
                      to="/transactions"
                      className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-muted/40"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {txn.description}
                        </span>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span dir="ltr" className="tabular-nums">
                            {formatShortDate(txn.date)}
                          </span>
                          {category && (
                            <Badge variant="secondary" className="h-5 text-[11px]">
                              {category}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <span
                        dir="ltr"
                        className={
                          isInflow
                            ? 'shrink-0 text-sm font-semibold text-chart-4 tabular-nums'
                            : 'shrink-0 text-sm font-medium text-foreground tabular-nums'
                        }
                      >
                        {formatSignedCurrency(
                          txn.chargedAmount,
                          txn.chargedCurrency ?? txn.originalCurrency,
                        )}
                      </span>
                    </Link>
                  )
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Secondary Column: Active Accounts + Investments/Equity + Sync Status */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base">חשבונות וכרטיסים</CardTitle>
                <CardDescription>
                  חשבונות עו״ש וכרטיסים עם יתרה פעילה
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                render={<Link to="/accounts" />}
              >
                הכל
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </CardHeader>

            <CardContent className="flex flex-col divide-y p-0">
              {cashSnapshot === null ? (
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : (
                <>
                  {[...cashSnapshot.banks, ...cashSnapshot.activeCards].map(
                    (account) => {
                      const key = `${account.provider}:${account.accountNumber}`
                      const isCard = isCardProvider(account.provider)
                      return (
                        <Link
                          key={account.id}
                          to="/transactions"
                          search={{ account: key }}
                          className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                              {isCard ? (
                                <CreditCard className="size-4" />
                              ) : (
                                <Landmark className="size-4" />
                              )}
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-medium text-foreground">
                                {formatProvider(account.provider)}
                              </span>
                              <span
                                dir="ltr"
                                className="text-start font-mono text-xs text-muted-foreground tabular-nums"
                              >
                                {formatAccountShort(account.accountNumber)}
                              </span>
                            </div>
                          </div>
                          <span
                            dir="ltr"
                            className="text-sm font-semibold text-foreground tabular-nums"
                          >
                            {formatCurrency(
                              account.balance,
                              account.currency ?? 'ILS',
                            )}
                          </span>
                        </Link>
                      )
                    },
                  )}
                  {cashSnapshot.inactiveCardCount > 0 && (
                    <div className="px-5 py-2.5 text-xs text-muted-foreground">
                      + {cashSnapshot.inactiveCardCount} כרטיסים נוספים ללא יתרה
                      פעילה
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base">הון והשקעות</CardTitle>
                <CardDescription>IBKR, מניות עובדים ופנסיה וגמל</CardDescription>
              </div>
              <Button
                variant="ghost"
                size="sm"
                render={<Link to="/investments" />}
              >
                לתיק
                <ArrowLeft data-icon="inline-end" />
              </Button>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              <Link
                to="/investments"
                className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <TrendingUp className="size-4" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">
                      Interactive Brokers
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {hasBrokerage
                        ? `${portfolio!.positions.length} החזקות · ${portfolio!.cashBalances.length} מטבעות`
                        : 'חברו Flex או העלו XML'}
                    </span>
                  </div>
                </div>
                <span
                  dir="ltr"
                  className="text-sm font-semibold tabular-nums"
                >
                  {hasBrokerage
                    ? formatCurrency(totalBrokerageNav, brokerageCurrency)
                    : '—'}
                </span>
              </Link>

              <Link
                to="/equity"
                className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <Award className="size-4" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">
                      מניות עובדים (Schwab / 102)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {unvestedShares > 0
                        ? `${formatShares(unvestedShares)} טרם הבשילו (לא בעושר)`
                        : 'מעקב הבשלה וסעיף 102'}
                    </span>
                  </div>
                </div>
                <span
                  dir="ltr"
                  className="text-sm font-semibold tabular-nums"
                >
                  {vestedShares > 0 ? formatShares(vestedShares) : '—'}
                </span>
              </Link>

              <Link
                to="/pension"
                className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <Shield className="size-4" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">
                      פנסיה וגמל (המסלקה)
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {pension && pension.accounts.length > 0 ? (
                        <>
                          טווח בינוני:{' '}
                          <span dir="ltr" className="inline-block tabular-nums">
                            {formatCurrency(
                              pension.totals.accessible +
                                pension.totals.lockedMediumTerm,
                              'ILS',
                            )}
                          </span>{' '}
                          · פרישה:{' '}
                          <span dir="ltr" className="inline-block tabular-nums">
                            {formatCurrency(pension.totals.retirement, 'ILS')}
                          </span>
                        </>
                      ) : (
                        'ייבאו קובצי XML מהמסלקה הפנסיונית'
                      )}
                    </span>
                  </div>
                </div>
                <span
                  dir="ltr"
                  className="text-sm font-semibold tabular-nums"
                >
                  {pension && pension.totals.total > 0
                    ? formatCurrency(pension.totals.total, 'ILS')
                    : '—'}
                </span>
              </Link>

              <Separator />

              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <RefreshCw className="size-3.5" />
                  <span>
                    {cashSnapshot?.latestSync ? (
                      <>
                        סנכרון אחרון:{' '}
                        <span dir="ltr" className="inline-block tabular-nums">
                          {formatTimestamp(cashSnapshot.latestSync)}
                        </span>
                      </>
                    ) : (
                      'טרם בוצע סנכרון'
                    )}
                  </span>
                </div>
                <Link
                  to="/sources"
                  className="font-medium text-primary hover:underline"
                >
                  מקורות וסנכרון
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
