import { useMemo, useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, CreditCard, Landmark } from 'lucide-react'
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import { Skeleton } from '~/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import {
  formatCurrency,
  formatProvider,
  formatShortDate,
  formatTimestamp,
  isCardProvider,
} from '~/lib/format'
import { api } from '../../../../convex/_generated/api'

interface AccountsViewProps {
  onSelectAccount?: (accountKey: string) => void
}

export function AccountsView({ onSelectAccount }: AccountsViewProps) {
  const { data: accounts } = useQuery(convexQuery(api.ledger.listAccounts, {}))
  const [showInactiveCards, setShowInactiveCards] = useState(false)

  const grouped = useMemo(() => {
    if (!accounts) return null
    const banks = accounts.filter((a) => !isCardProvider(a.provider))
    const cards = accounts.filter((a) => isCardProvider(a.provider))
    const activeCards = cards
      .filter((a) => a.balance !== undefined && a.balance !== 0)
      .sort((a, b) => Math.abs(b.balance ?? 0) - Math.abs(a.balance ?? 0))
    const inactiveCards = cards.filter(
      (a) => a.balance === undefined || a.balance === 0,
    )
    const bankTotal = banks.reduce((sum, a) => sum + (a.balance ?? 0), 0)
    const cardTotal = activeCards.reduce((sum, a) => sum + (a.balance ?? 0), 0)
    return { banks, activeCards, inactiveCards, bankTotal, cardTotal }
  }, [accounts])

  if (grouped === null) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    )
  }

  if (accounts && accounts.length === 0) {
    return (
      <Card>
        <CardContent className="py-10">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Landmark />
              </EmptyMedia>
              <EmptyTitle>אין חשבונות מסונכרנים עדיין</EmptyTitle>
              <EmptyDescription>
                חברו בנק או כרטיס אשראי באפליקציית ה־Companion כדי לראות אותם כאן.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="size-4 text-muted-foreground" />
              חשבונות בנק (עו״ש)
            </CardTitle>
            <CardDescription>
              מזומן זמין בחשבונות העו״ש המסונכרנים. לחיצה מציגה את התנועות של החשבון.
            </CardDescription>
          </div>
          <div
            dir="ltr"
            className="text-lg font-semibold tracking-tight text-foreground tabular-nums"
          >
            {formatCurrency(grouped.bankTotal, 'ILS')}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>בנק</TableHead>
                <TableHead>מספר חשבון</TableHead>
                <TableHead>טווח כיסוי</TableHead>
                <TableHead>סנכרון אחרון</TableHead>
                <TableHead className="text-end">יתרה</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grouped.banks.map((account) => {
                const key = `${account.provider}:${account.accountNumber}`
                return (
                  <TableRow
                    key={account._id}
                    className="cursor-pointer"
                    onClick={() => onSelectAccount?.(key)}
                  >
                    <TableCell className="font-medium">
                      {formatProvider(account.provider)}
                    </TableCell>
                    <TableCell dir="ltr" className="font-mono text-xs tabular-nums">
                      {account.accountNumber}
                    </TableCell>
                    <TableCell dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                      {formatShortDate(account.earliestCoveredDate)} –{' '}
                      {formatShortDate(account.latestCoveredDate)}
                    </TableCell>
                    <TableCell dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                      {formatTimestamp(account.lastSuccessfulSyncAt)}
                    </TableCell>
                    <TableCell
                      dir="ltr"
                      className="text-end font-semibold tabular-nums"
                    >
                      {formatCurrency(account.balance, account.currency ?? 'ILS')}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <CreditCard className="size-4 text-muted-foreground" />
              כרטיסי אשראי
            </CardTitle>
            <CardDescription>
              חיובים פתוחים שטרם ירדו מחשבון העו״ש.
            </CardDescription>
          </div>
          <div
            dir="ltr"
            className="text-lg font-semibold tracking-tight text-foreground tabular-nums"
          >
            {formatCurrency(grouped.cardTotal, 'ILS')}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 p-0">
          {grouped.activeCards.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>חברה</TableHead>
                  <TableHead>כרטיס</TableHead>
                  <TableHead>טווח כיסוי</TableHead>
                  <TableHead>סנכרון אחרון</TableHead>
                  <TableHead className="text-end">חיוב פתוח</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {grouped.activeCards.map((account) => {
                  const key = `${account.provider}:${account.accountNumber}`
                  return (
                    <TableRow
                      key={account._id}
                      className="cursor-pointer"
                      onClick={() => onSelectAccount?.(key)}
                    >
                      <TableCell className="font-medium">
                        {formatProvider(account.provider)}
                      </TableCell>
                      <TableCell dir="ltr" className="font-mono text-xs tabular-nums">
                        {account.accountNumber}
                      </TableCell>
                      <TableCell dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                        {formatShortDate(account.earliestCoveredDate)} –{' '}
                        {formatShortDate(account.latestCoveredDate)}
                      </TableCell>
                      <TableCell dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                        {formatTimestamp(account.lastSuccessfulSyncAt)}
                      </TableCell>
                      <TableCell
                        dir="ltr"
                        className="text-end font-semibold tabular-nums"
                      >
                        {formatCurrency(
                          account.balance,
                          account.currency ?? 'ILS',
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}

          {grouped.inactiveCards.length > 0 && (
            <div className="border-t px-4 py-3">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={() => setShowInactiveCards((v) => !v)}
              >
                {showInactiveCards ? (
                  <ChevronUp data-icon="inline-start" />
                ) : (
                  <ChevronDown data-icon="inline-start" />
                )}
                כרטיסים ללא יתרה פעילה
                <Badge variant="secondary" className="tabular-nums">
                  {grouped.inactiveCards.length}
                </Badge>
              </Button>

              {showInactiveCards && (
                <div className="mt-2">
                  <Table>
                    <TableBody>
                      {grouped.inactiveCards.map((account) => {
                        const key = `${account.provider}:${account.accountNumber}`
                        return (
                          <TableRow
                            key={account._id}
                            className="cursor-pointer opacity-70"
                            onClick={() => onSelectAccount?.(key)}
                          >
                            <TableCell className="font-medium">
                              {formatProvider(account.provider)}
                            </TableCell>
                            <TableCell
                              dir="ltr"
                              className="font-mono text-xs tabular-nums"
                            >
                              {account.accountNumber}
                            </TableCell>
                            <TableCell
                              dir="ltr"
                              className="text-xs text-muted-foreground tabular-nums"
                            >
                              {formatShortDate(account.earliestCoveredDate)} –{' '}
                              {formatShortDate(account.latestCoveredDate)}
                            </TableCell>
                            <TableCell className="text-end text-xs text-muted-foreground">
                              ללא יתרה
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
