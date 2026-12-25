import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  AlertCircle,
  Ellipsis,
  FileUp,
  History,
  PlugZap,
  RefreshCw,
  Settings2,
  TrendingUp,
} from 'lucide-react'
import { IbkrConnectionSheet } from '~/components/investments/IbkrConnectionSheet'
import { ImportExportSheet } from '~/components/investments/ImportExportSheet'
import {
  Num,
  PageHeader,
  RESTRICTION_LABELS,
  Stat,
  StatusDot,
  SyncFeedbackAlert,
  describeIbkrStatus,
  pnlTone,
  useIbkrSync,
} from '~/components/investments/shared'
import type {
  IbkrConnection,
  PortfolioOverview,
} from '~/components/investments/shared'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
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
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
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
import {
  formatAccountShort,
  formatCurrency,
  formatPercent,
  formatRate,
  formatShares,
  formatShortDate,
  formatSignedCurrency,
} from '~/lib/format'
import { api } from '../../../../convex/_generated/api'

const TABLE_EDGE_PADDING =
  '[&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4'

function latestDate(dates: Array<string | undefined>) {
  return dates.reduce<string | undefined>(
    (latest, d) => (d && (!latest || d > latest) ? d : latest),
    undefined,
  )
}

function buildPortfolio(overview: PortfolioOverview, accountFilter: string) {
  const accounts = overview.brokerageAccounts
  const inScope = (accountNumber: string) =>
    accountFilter === 'all' || accountNumber === accountFilter

  const scopedAccounts = accounts.filter((a) => inScope(a.accountNumber))
  const withNav = scopedAccounts.filter((a) => a.navInBase !== undefined)
  const baseCurrency =
    withNav[0]?.baseCurrency ?? scopedAccounts[0]?.baseCurrency ?? 'USD'
  // NAV is only summed across accounts that report in the same base currency.
  const sameBase = withNav.filter((a) => a.baseCurrency === baseCurrency)
  const totalNav =
    sameBase.length > 0
      ? sameBase.reduce((sum, a) => sum + (a.navInBase ?? 0), 0)
      : undefined

  const positions = overview.positions
    .filter((p) => inScope(p.accountNumber))
    .sort((a, b) => b.marketValue - a.marketValue)

  const cash = overview.cashBalances
    .filter((c) => inScope(c.accountNumber))
    .sort((a, b) => {
      if (a.currency === baseCurrency) return -1
      if (b.currency === baseCurrency) return 1
      return a.currency.localeCompare(b.currency)
    })

  const pnlPositions = positions.filter((p) => p.unrealizedPnl !== undefined)
  const pnlCurrencies = new Set(pnlPositions.map((p) => p.currency))
  const pnlCurrency = pnlCurrencies.size === 1 ? [...pnlCurrencies][0] : undefined
  const totalPnl =
    pnlCurrency !== undefined
      ? pnlPositions.reduce((sum, p) => sum + (p.unrealizedPnl ?? 0), 0)
      : undefined
  const costPositions = pnlPositions.filter((p) => p.costBasis !== undefined)
  const totalCost =
    pnlCurrency !== undefined && costPositions.length === pnlPositions.length
      ? costPositions.reduce((sum, p) => sum + (p.costBasis ?? 0), 0)
      : undefined

  return {
    accounts,
    baseCurrency,
    totalNav,
    navDate: latestDate(sameBase.map((a) => a.navDate)),
    otherBaseAccounts: withNav.length - sameBase.length,
    positions,
    cash,
    cashDate: latestDate(cash.map((c) => c.asOfDate)),
    totalPnl,
    pnlCurrency,
    pnlPercent:
      totalPnl !== undefined && totalCost ? totalPnl / totalCost : undefined,
  }
}

export function PortfolioView() {
  const { data: overview } = useQuery(
    convexQuery(api.investments.getPortfolioOverview, {}),
  )
  const { data: connection } = useQuery(
    convexQuery(api.investments.getIbkrConnection, {}),
  )
  const ibkr = useIbkrSync()
  const [connectionOpen, setConnectionOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [accountFilter, setAccountFilter] = useState('all')

  const portfolio = useMemo(
    () => (overview ? buildPortfolio(overview, accountFilter) : null),
    [overview, accountFilter],
  )

  const isConnected = Boolean(connection?.hasToken)
  const isBusy = ibkr.isSyncing || connection?.lastSyncStatus === 'running'
  const status = describeIbkrStatus(connection, ibkr.isSyncing)
  const hasData = Boolean(
    overview &&
      (overview.brokerageAccounts.length > 0 || overview.positions.length > 0),
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="תיק השקעות"
        description={
          <>
            Interactive Brokers · כל הסכומים{' '}
            <span className="font-medium text-foreground">לפני מס</span>
          </>
        }
        actions={
          <>
            {connection !== undefined && (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <StatusDot tone={status.tone} />
                {status.label}
              </span>
            )}
            {isConnected ? (
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => void ibkr.sync()}
              >
                {isBusy ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <RefreshCw data-icon="inline-start" />
                )}
                סנכרון
              </Button>
            ) : (
              connection !== undefined && (
                <Button size="sm" onClick={() => setConnectionOpen(true)}>
                  <PlugZap data-icon="inline-start" />
                  חיבור IBKR
                </Button>
              )
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="פעולות נוספות"
                  />
                }
              >
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => setImportOpen(true)}>
                    <FileUp />
                    ייבוא דוח Flex מקובץ
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setConnectionOpen(true)}>
                    <Settings2 />
                    {isConnected ? 'הגדרות חיבור' : 'חיבור IBKR'}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem render={<Link to="/sources" />}>
                    <History />
                    מקורות והיסטוריית קליטה
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <SyncFeedbackAlert feedback={ibkr.feedback} onDismiss={ibkr.dismiss} />

      {!ibkr.feedback && connection?.lastSyncStatus === 'error' && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>הסנכרון האחרון מ־IBKR נכשל</AlertTitle>
          <AlertDescription>
            הנתונים כאן נכונים לדוח האחרון שנקלט בהצלחה.
          </AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConnectionOpen(true)}
            >
              לפרטים
            </Button>
          </AlertAction>
        </Alert>
      )}

      {overview === undefined || portfolio === null ? (
        <PortfolioSkeleton />
      ) : !hasData ? (
        <PortfolioEmpty
          connection={connection}
          isBusy={isBusy}
          onConnect={() => setConnectionOpen(true)}
          onImport={() => setImportOpen(true)}
          onSync={() => void ibkr.sync()}
        />
      ) : (
        <>
          <section
            aria-label="סיכום התיק"
            className="flex flex-wrap items-start gap-x-8 gap-y-4 rounded-xl border bg-card px-5 py-4"
          >
            <Stat
              size="lg"
              label="שווי התיק (NAV) · לפני מס"
              value={
                portfolio.totalNav !== undefined
                  ? formatCurrency(portfolio.totalNav, portfolio.baseCurrency)
                  : '—'
              }
              hint={
                <>
                  כולל מזומן בכל המטבעות
                  {portfolio.navDate && (
                    <>
                      {' '}
                      · נכון ל־<Num>{formatShortDate(portfolio.navDate)}</Num>
                    </>
                  )}
                  {portfolio.otherBaseAccounts > 0 && (
                    <> · ללא חשבון במטבע בסיס אחר</>
                  )}
                </>
              }
            />
            <Separator orientation="vertical" className="hidden h-14 sm:block" />
            {portfolio.totalPnl !== undefined && (
              <Stat
                label="רווח/הפסד לא ממומש"
                value={formatSignedCurrency(
                  portfolio.totalPnl,
                  portfolio.pnlCurrency,
                )}
                tone={pnlTone(portfolio.totalPnl)}
                hint={
                  portfolio.pnlPercent !== undefined ? (
                    <>
                      <Num>{formatPercent(portfolio.pnlPercent)}</Num> מעלות
                      הרכישה
                    </>
                  ) : (
                    'לפני מס רווח הון'
                  )
                }
              />
            )}
            <Stat
              label="החזקות פתוחות"
              value={portfolio.positions.length.toLocaleString('he-IL')}
              hint="ניירות ערך"
            />
            <Stat
              label="מטבעות מזומן"
              value={portfolio.cash.length.toLocaleString('he-IL')}
              hint="כבר כלולים בשווי"
            />
          </section>

          {portfolio.accounts.length > 1 && (
            <ToggleGroup
              variant="outline"
              size="sm"
              aria-label="סינון לפי חשבון"
              value={[accountFilter]}
              onValueChange={(vals) => setAccountFilter(vals[0] ?? 'all')}
            >
              <ToggleGroupItem value="all">כל החשבונות</ToggleGroupItem>
              {portfolio.accounts.map((acct) => (
                <ToggleGroupItem key={acct._id} value={acct.accountNumber}>
                  <Num className="font-mono">
                    {formatAccountShort(acct.accountNumber)}
                  </Num>
                  {acct.navInBase !== undefined && (
                    <Num className="text-muted-foreground">
                      {formatCurrency(acct.navInBase, acct.baseCurrency)}
                    </Num>
                  )}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <PositionsCard positions={portfolio.positions} />
            <CashCard
              cash={portfolio.cash}
              cashDate={portfolio.cashDate}
              fxRates={overview.fxRates}
              showAccount={
                accountFilter === 'all' && portfolio.accounts.length > 1
              }
            />
          </div>
        </>
      )}

      <IbkrConnectionSheet
        open={connectionOpen}
        onOpenChange={setConnectionOpen}
        connection={connection}
      />
      <ImportExportSheet
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultProvider="ibkr"
      />
    </div>
  )
}

function PositionsCard({
  positions,
}: {
  positions: PortfolioOverview['positions']
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>החזקות</CardTitle>
        <CardDescription>
          שווי שוק לפי מחיר הסגירה בדוח, לפני מס רווח הון
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {positions.length === 0 ? (
          <p className="px-4 pb-2 text-sm text-muted-foreground">
            אין החזקות פתוחות — התיק כולו במזומן.
          </p>
        ) : (
          <Table className={TABLE_EDGE_PADDING}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>נייר ערך</TableHead>
                <TableHead className="text-end">כמות</TableHead>
                <TableHead className="hidden text-end md:table-cell">
                  מחיר
                </TableHead>
                <TableHead className="text-end">שווי שוק</TableHead>
                <TableHead className="hidden text-end sm:table-cell">
                  לא ממומש
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.map((pos) => {
                const pnlPct =
                  pos.unrealizedPnl !== undefined && pos.costBasis
                    ? pos.unrealizedPnl / pos.costBasis
                    : undefined
                const tone = pnlTone(pos.unrealizedPnl)
                return (
                  <TableRow key={pos._id}>
                    <TableCell className="py-2.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            dir="ltr"
                            className="font-medium text-foreground"
                          >
                            {pos.symbol}
                          </span>
                          {pos.restrictionStatus !== 'sellable' && (
                            <Badge variant="outline">
                              {RESTRICTION_LABELS[pos.restrictionStatus]}
                            </Badge>
                          )}
                        </div>
                        {pos.description && (
                          <span
                            dir="ltr"
                            className="max-w-64 truncate text-start text-xs text-muted-foreground"
                          >
                            {pos.description}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-end">
                      <Num>{formatShares(pos.quantity)}</Num>
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-end text-muted-foreground md:table-cell">
                      <Num>{formatCurrency(pos.markPrice, pos.currency)}</Num>
                    </TableCell>
                    <TableCell className="py-2.5 text-end font-medium">
                      <Num>{formatCurrency(pos.marketValue, pos.currency)}</Num>
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-end sm:table-cell">
                      <div className="flex flex-col items-end gap-0.5">
                        <Num
                          className={cn(
                            tone === 'positive' && 'text-chart-4',
                            tone === 'negative' && 'text-destructive',
                            tone === 'muted' && 'text-muted-foreground',
                          )}
                        >
                          {formatSignedCurrency(pos.unrealizedPnl, pos.currency)}
                        </Num>
                        {pnlPct !== undefined && (
                          <Num className="text-xs text-muted-foreground">
                            {formatPercent(pnlPct)}
                          </Num>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

function CashCard({
  cash,
  cashDate,
  fxRates,
  showAccount,
}: {
  cash: PortfolioOverview['cashBalances']
  cashDate: string | undefined
  fxRates: PortfolioOverview['fxRates']
  showAccount: boolean
}) {
  const latestFx = useMemo(() => {
    const byPair = new Map<string, PortfolioOverview['fxRates'][number]>()
    for (const fx of fxRates) {
      const key = `${fx.fromCurrency}/${fx.toCurrency}`
      const existing = byPair.get(key)
      if (!existing || fx.reportDate > existing.reportDate) byPair.set(key, fx)
    }
    return [...byPair.values()].sort((a, b) =>
      a.fromCurrency.localeCompare(b.fromCurrency),
    )
  }, [fxRates])

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>מזומן בתוך התיק</CardTitle>
        <CardDescription>
          כבר כלול בשווי התיק — לא מתווסף אליו.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {cash.length === 0 ? (
          <p className="text-sm text-muted-foreground">אין יתרות מזומן בדוח.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {cash.map((c) => {
              const details: Array<React.ReactNode> = []
              if (c.settledCash !== undefined && c.settledCash !== c.endingCash) {
                details.push(
                  <span key="settled">
                    מסולק <Num>{formatCurrency(c.settledCash, c.currency)}</Num>
                  </span>,
                )
              }
              if (c.accruedDividends) {
                details.push(
                  <span key="div">
                    דיבידנד צבור{' '}
                    <Num>{formatCurrency(c.accruedDividends, c.currency)}</Num>
                  </span>,
                )
              }
              return (
                <li
                  key={c._id}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <span dir="ltr">{c.currency}</span>
                      {showAccount && (
                        <Num className="font-mono text-xs font-normal text-muted-foreground">
                          {formatAccountShort(c.accountNumber)}
                        </Num>
                      )}
                    </span>
                    {details.length > 0 && (
                      <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                        {details}
                      </span>
                    )}
                  </div>
                  <Num
                    className={cn(
                      'text-sm font-semibold',
                      c.endingCash < 0 && 'text-destructive',
                    )}
                  >
                    {formatCurrency(c.endingCash, c.currency)}
                  </Num>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
      {(latestFx.length > 0 || cashDate) && (
        <CardFooter className="flex-col items-stretch gap-2 bg-transparent text-xs text-muted-foreground">
          {latestFx.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-foreground">
                שערי המרה מהדוח
              </span>
              {latestFx.map((fx) => (
                <div
                  key={fx._id}
                  className="flex items-center justify-between gap-2"
                >
                  <span dir="ltr">
                    {fx.fromCurrency}/{fx.toCurrency}
                  </span>
                  <span className="flex items-center gap-2">
                    <Num className="text-foreground">{formatRate(fx.rate)}</Num>
                    <Num>{formatShortDate(fx.reportDate)}</Num>
                  </span>
                </div>
              ))}
            </div>
          )}
          {cashDate && (
            <span>
              יתרות נכונות ל־<Num>{formatShortDate(cashDate)}</Num>
            </span>
          )}
        </CardFooter>
      )}
    </Card>
  )
}

function PortfolioEmpty({
  connection,
  isBusy,
  onConnect,
  onImport,
  onSync,
}: {
  connection: IbkrConnection | null | undefined
  isBusy: boolean
  onConnect: () => void
  onImport: () => void
  onSync: () => void
}) {
  const isConnected = Boolean(connection?.hasToken)
  return (
    <Card>
      <CardContent>
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <TrendingUp />
            </EmptyMedia>
            <EmptyTitle>
              {isConnected ? 'מחכים לדוח הראשון מ־IBKR' : 'עוד אין נתונים מ־IBKR'}
            </EmptyTitle>
            <EmptyDescription>
              {isConnected
                ? 'החיבור מוגדר. אפשר לסנכרן עכשיו או לחכות לסנכרון היומי.'
                : 'חברו את החשבון בהרשאת קריאה בלבד כדי לראות שווי תיק, החזקות ומזומן — או ייבאו דוח Flex שכבר הורדתם.'}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row flex-wrap justify-center gap-2">
            {isConnected ? (
              <Button disabled={isBusy} onClick={onSync}>
                {isBusy ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <RefreshCw data-icon="inline-start" />
                )}
                סנכרון עכשיו
              </Button>
            ) : (
              <Button onClick={onConnect}>
                <PlugZap data-icon="inline-start" />
                חיבור IBKR
              </Button>
            )}
            <Button variant="outline" onClick={onImport}>
              <FileUp data-icon="inline-start" />
              ייבוא קובץ
            </Button>
          </EmptyContent>
        </Empty>
      </CardContent>
    </Card>
  )
}

function PortfolioSkeleton() {
  return (
    <>
      <div className="flex flex-wrap gap-8 rounded-xl border bg-card px-5 py-4">
        <Skeleton className="h-14 w-48" />
        <Skeleton className="h-14 w-32" />
        <Skeleton className="h-14 w-24" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    </>
  )
}
