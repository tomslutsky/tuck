import { useMemo, useState } from 'react'
import { useAuthActions } from '@convex-dev/auth/react'
import { useQuery } from 'convex/react'
import {
  CalendarRange,
  Landmark,
  LogOut,
  PencilLine,
  Search,
  User,
  WalletCards,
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '~/components/ui/input-group'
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
  TransactionEditSheet,
  type LedgerTransaction,
} from '~/components/TransactionEditSheet'
import { api } from '../../../../convex/_generated/api'

const PROVIDER_LABELS: Record<string, string> = {
  hapoalim: 'בנק הפועלים',
  leumi: 'בנק לאומי',
  discount: 'בנק דיסקונט',
  mizrahi: 'מזרחי טפחות',
  beinleumi: 'הבינלאומי',
  max: 'מקס',
  isracard: 'ישראכרט',
  visaCal: 'כאל',
  amex: 'אמריקן אקספרס',
  oneZero: 'וואן זירו',
}

function formatProvider(provider: string) {
  return PROVIDER_LABELS[provider] ?? provider
}

function formatCurrency(amount: number | undefined, currency = 'ILS') {
  if (amount === undefined) return '—'
  try {
    return new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency}`
  }
}

function formatShortDate(iso: string | undefined) {
  if (!iso) return '—'
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(date)
}

function formatTimestamp(ms: number) {
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

export function LedgerView() {
  const { signOut } = useAuthActions()
  const me = useQuery(api.users.currentUser)
  const accounts = useQuery(api.ledger.listAccounts)

  const [selectedAccountKey, setSelectedAccountKey] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'pending'>('all')
  const [search, setSearch] = useState('')
  const [editingTxn, setEditingTxn] = useState<LedgerTransaction | null>(null)

  const selectedAccount = useMemo(() => {
    if (selectedAccountKey === 'all' || !accounts) return undefined
    return accounts.find(
      (a) => `${a.provider}:${a.accountNumber}` === selectedAccountKey,
    )
  }, [accounts, selectedAccountKey])

  const transactions = useQuery(api.ledger.listTransactions, {
    provider: selectedAccount?.provider,
    accountNumber: selectedAccount?.accountNumber,
    status: statusFilter === 'all' ? undefined : statusFilter,
    search: search.trim() || undefined,
    limit: 200,
  })

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <WalletCards className="size-4" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-foreground">
                FamFin
              </span>
              <span className="text-xs text-muted-foreground">
                חשבונות ותנועות מותאמות
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {me?.username && (
              <Badge variant="secondary">
                <User data-icon="inline-start" />
                {me.username}
              </Badge>
            )}
            <Button variant="outline" size="sm" onClick={() => void signOut()}>
              <LogOut data-icon="inline-start" />
              התנתקות
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold text-foreground">
              חשבונות מסונכרנים
            </h1>
            {accounts && (
              <Badge variant="outline">{accounts.length} חשבונות</Badge>
            )}
          </div>

          {accounts === undefined ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : accounts.length === 0 ? (
            <Card>
              <CardContent className="py-6">
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Landmark />
                    </EmptyMedia>
                    <EmptyTitle>עדיין אין חשבונות מסונכרנים</EmptyTitle>
                    <EmptyDescription>
                      הריצו סנכרון דרך אפליקציית Companion כדי לייבא חשבונות ותנועות ל־Convex.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {accounts.map((account) => (
                <Card key={account._id}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base">
                        {formatProvider(account.provider)}
                      </CardTitle>
                      <Badge variant="secondary" dir="ltr">
                        {account.accountNumber}
                      </Badge>
                    </div>
                    <CardDescription>
                      סנכרון אחרון: {formatTimestamp(account.lastSuccessfulSyncAt)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <div
                      dir="ltr"
                      className="text-2xl font-semibold tracking-tight text-foreground"
                    >
                      {formatCurrency(account.balance, account.currency ?? 'ILS')}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarRange className="size-3.5 shrink-0" />
                      <span>
                        כיסוי: {formatShortDate(account.earliestCoveredDate)} –{' '}
                        {formatShortDate(account.latestCoveredDate)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        <Separator />

        <section className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-1">
                  <CardTitle>תנועות מותאמות</CardTitle>
                  <CardDescription>
                    לחיצה על תנועה מאפשרת להוסיף קטגוריה או הערת משק בית שנשמרת גם לאחר סנכרונים חוזרים.
                  </CardDescription>
                </div>

                {transactions && (
                  <Badge variant="outline">{transactions.length} תנועות</Badge>
                )}
              </div>

              <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <InputGroup>
                    <InputGroupAddon>
                      <Search />
                    </InputGroupAddon>
                    <InputGroupInput
                      placeholder="חיפוש לפי בית עסק, הערה או קטגוריה..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </InputGroup>
                </div>

                <Select
                  value={selectedAccountKey}
                  onValueChange={(val) => setSelectedAccountKey(val ?? 'all')}
                >
                  <SelectTrigger className="w-full sm:w-56">
                    <SelectValue placeholder="כל החשבונות" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="all">כל החשבונות</SelectItem>
                      {(accounts ?? []).map((account) => {
                        const key = `${account.provider}:${account.accountNumber}`
                        return (
                          <SelectItem key={key} value={key}>
                            {formatProvider(account.provider)} ·{' '}
                            {account.accountNumber}
                          </SelectItem>
                        )
                      })}
                    </SelectGroup>
                  </SelectContent>
                </Select>

                <ToggleGroup
                  variant="outline"
                  size="sm"
                  value={[statusFilter]}
                  onValueChange={(vals) => {
                    const next = vals[0]
                    if (
                      next === 'all' ||
                      next === 'completed' ||
                      next === 'pending'
                    ) {
                      setStatusFilter(next)
                    }
                  }}
                >
                  <ToggleGroupItem value="all">הכל</ToggleGroupItem>
                  <ToggleGroupItem value="completed">הושלם</ToggleGroupItem>
                  <ToggleGroupItem value="pending">ממתין</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </CardHeader>

            <CardContent>
              {transactions === undefined ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : transactions.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Search />
                    </EmptyMedia>
                    <EmptyTitle>לא נמצאו תנועות</EmptyTitle>
                    <EmptyDescription>
                      נסו לנקות את החיפוש או המסננים, או הריצו סנכרון חדש מה־Companion.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>תאריך</TableHead>
                      <TableHead>תיאור</TableHead>
                      <TableHead>קטגוריה</TableHead>
                      <TableHead>סטטוס</TableHead>
                      <TableHead className="text-end">סכום</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map((txn) => {
                      const category =
                        txn.household?.category ?? txn.providerCategory
                      return (
                        <TableRow
                          key={txn._id}
                          className={
                            txn.household?.excluded
                              ? 'cursor-pointer opacity-60'
                              : 'cursor-pointer'
                          }
                          onClick={() => setEditingTxn(txn)}
                        >
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {formatShortDate(txn.date)}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-foreground">
                                {txn.description}
                              </span>
                              {(txn.household?.notes || txn.memo) && (
                                <span className="truncate text-xs text-muted-foreground">
                                  {txn.household?.notes ?? txn.memo}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1">
                              {category ? (
                                <Badge
                                  variant={
                                    txn.household?.category
                                      ? 'default'
                                      : 'secondary'
                                  }
                                >
                                  {category}
                                </Badge>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                              {txn.household?.excluded && (
                                <Badge variant="outline">מוחרג</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                txn.status === 'completed'
                                  ? 'secondary'
                                  : 'outline'
                              }
                            >
                              {txn.status === 'completed' ? 'הושלם' : 'ממתין'}
                            </Badge>
                          </TableCell>
                          <TableCell
                            dir="ltr"
                            className="text-end font-mono font-medium whitespace-nowrap"
                          >
                            {formatCurrency(
                              txn.chargedAmount,
                              txn.chargedCurrency ?? txn.originalCurrency,
                            )}
                          </TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label="עריכת תנועה"
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditingTxn(txn)
                              }}
                            >
                              <PencilLine />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </section>
      </main>

      <TransactionEditSheet
        key={editingTxn?._id ?? 'closed'}
        transaction={editingTxn}
        onOpenChange={(open) => {
          if (!open) setEditingTxn(null)
        }}
      />
    </div>
  )
}
