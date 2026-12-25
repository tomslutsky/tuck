import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Award,
  CreditCard,
  Landmark,
  RefreshCw,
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
import { api } from '../../../../convex/_generated/api'

export function OverviewView() {
  const { data: accounts } = useQuery(convexQuery(api.ledger.listAccounts, {}))
  const { data: stats } = useQuery(
    convexQuery(api.ledger.getTransactionStats, {}),
  )
  const { data: recentTransactions } = useQuery(
    convexQuery(api.ledger.listTransactions, { limit: 150 }),
  )
  const { data: portfolio } = useQuery(
    convexQuery(api.investments.getPortfolioOverview, {}),
  )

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

  const monthBreakdown = useMemo(() => {
    if (!recentTransactions) return null
    const now = new Date()
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const monthLabel = new Intl.DateTimeFormat('he-IL', {
      month: 'long',
      year: 'numeric',
    }).format(now)

    const byCategory = new Map<string, number>()
    let totalSpent = 0
    let uncategorizedSpent = 0

    for (const txn of recentTransactions) {
      if (!txn.date.startsWith(currentYearMonth)) continue
      const excluded = txn.household?.excluded ?? txn.autoExcluded ?? false
      if (excluded || txn.chargedAmount >= 0) continue

      const abs = Math.abs(txn.chargedAmount)
      const cat =
        txn.household?.category ?? txn.autoCategory ?? txn.providerCategory
      totalSpent += abs
      if (!cat) {
        uncategorizedSpent += abs
        byCategory.set('ללא קטגוריה', (byCategory.get('ללא קטגוריה') ?? 0) + abs)
      } else {
        byCategory.set(cat, (byCategory.get(cat) ?? 0) + abs)
      }
    }

    const topCategories = Array.from(byCategory.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)

    return {
      monthLabel,
      totalSpent,
      uncategorizedSpent,
      topCategories,
    }
  }, [recentTransactions])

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

    let brokerageInIls: number | null = null
    let fxUsed: { rate: number; date: string } | null = null

    if (hasBrokerage && totalBrokerageNav !== undefined) {
      if (brokerageCurrency === 'ILS') {
        brokerageInIls = totalBrokerageNav
      } else if (portfolio?.fxRates?.length) {
        const direct = [...portfolio.fxRates]
          .filter(
            (r) =>
              r.fromCurrency === brokerageCurrency && r.toCurrency === 'ILS',
          )
          .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]
        const inverse = [...portfolio.fxRates]
          .filter(
            (r) =>
              r.fromCurrency === 'ILS' && r.toCurrency === brokerageCurrency,
          )
          .sort((a, b) => b.reportDate.localeCompare(a.reportDate))[0]

        if (direct && direct.rate > 0) {
          brokerageInIls = totalBrokerageNav * direct.rate
          fxUsed = { rate: direct.rate, date: direct.reportDate }
        } else if (inverse && inverse.rate > 0) {
          const rate = 1 / inverse.rate
          brokerageInIls = totalBrokerageNav * rate
          fxUsed = { rate, date: inverse.reportDate }
        }
      }
    }

    const totalIls = liquidNetIls + (brokerageInIls ?? 0)
    const positiveCash = Math.max(0, liquidNetIls)
    const positiveInv = Math.max(0, brokerageInIls ?? 0)
    const allocTotal = positiveCash + positiveInv
    const cashSharePct =
      allocTotal > 0 ? Math.round((positiveCash / allocTotal) * 100) : 100
    const invSharePct = allocTotal > 0 ? 100 - cashSharePct : 0

    return {
      totalIls,
      liquidNetIls,
      brokerageInIls,
      fxUsed,
      untranslatedBrokerage:
        hasBrokerage && brokerageInIls === null && totalBrokerageNav !== undefined
          ? { amount: totalBrokerageNav, currency: brokerageCurrency }
          : null,
      cashSharePct,
      invSharePct,
    }
  }, [
    brokerageCurrency,
    cashSnapshot,
    hasBrokerage,
    portfolio?.fxRates,
    totalBrokerageNav,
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
            {/* THE Big Number: Estimated Net Worth */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    שווי נוכחי משוער (נטו · לפני מס)
                  </span>
                  {unvestedShares > 0 && (
                    <Badge variant="outline" className="text-[11px]">
                      לא כולל {formatShares(unvestedShares)} מניות שטרם הבשילו
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span
                    dir="ltr"
                    className="text-4xl font-semibold tracking-tight text-foreground tabular-nums"
                  >
                    {formatCurrency(netWorth.totalIls, 'ILS')}
                  </span>
                  {netWorth.untranslatedBrokerage && (
                    <span
                      dir="ltr"
                      className="text-lg font-medium text-muted-foreground tabular-nums"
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
                  מזומן בבנק בניכוי חיובי אשראי פתוחים
                  {netWorth.brokerageInIls !== null && (
                    <>
                      {' '}
                      + תיק השקעות
                      {netWorth.fxUsed && (
                        <>
                          {' '}
                          (שער{' '}
                          <span dir="ltr" className="inline-block tabular-nums">
                            {netWorth.fxUsed.rate.toFixed(2)}
                          </span>{' '}
                          נכון ל־
                          <span dir="ltr" className="inline-block tabular-nums">
                            {formatShortDate(netWorth.fxUsed.date)}
                          </span>
                          )
                        </>
                      )}
                    </>
                  )}
                  {netWorth.untranslatedBrokerage &&
                    ' · תיק ההשקעות מוצג בנפרד עד לקליטת שער המרה לשקל'}
                </p>
              </div>

              {netWorth.brokerageInIls !== null &&
                netWorth.brokerageInIls > 0 && (
                  <div className="flex w-full flex-col gap-1.5 sm:w-56">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>מזומן {netWorth.cashSharePct}%</span>
                      <span>השקעות {netWorth.invSharePct}%</span>
                    </div>
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="bg-primary transition-all"
                        style={{ width: `${netWorth.cashSharePct}%` }}
                      />
                      <div
                        className="bg-chart-4 transition-all"
                        style={{ width: `${netWorth.invSharePct}%` }}
                      />
                    </div>
                  </div>
                )}
            </div>

            <Separator />

            {/* 4 Pillars Breakdown */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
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
            </div>
          </div>
        )}
      </section>

      {/* Main 2-column Overview Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Primary Column: This Month Spending + Recent Transactions */}
        <div className="flex flex-col gap-6 lg:col-span-7">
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
              {monthBreakdown === null ? (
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
                  {monthBreakdown.topCategories.map(([category, amount]) => {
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
                      key={txn._id}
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
                          key={account._id}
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
                <CardDescription>IBKR ומניות עובדים (לפני מס)</CardDescription>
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
