import { useEffect, useMemo, useState } from 'react'
import { CANONICAL_CATEGORIES } from '@famfin/shared'
import { cn } from 'cn'
import { ArrowRight, CreditCard, Landmark, Search } from 'lucide-react'
import {

  TransactionEditSheet
} from '~/components/TransactionEditSheet'
import { TransactionsDataTable } from '~/components/TransactionsDataTable'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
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
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import {
  formatAccountShort,
  formatCurrency,
  formatProvider,
  formatTimestamp,
  isCardProvider,
} from '~/lib/format'
import {
  useAccounts,
  usePaginatedTransactions,
  useTransactionStats,
} from '~/lib/trpc'
import type {LedgerTransaction} from '~/components/TransactionEditSheet';

const CATEGORY_FILTER_ITEMS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'כל הקטגוריות' },
  { value: '__uncategorized__', label: 'ללא קטגוריה' },
  ...CANONICAL_CATEGORIES.map((cat) => ({
    value: cat.label,
    label: cat.label,
  })),
]

interface LedgerViewProps {
  initialAccountKey?: string
  initialCategory?: string
  fromCashflowMonth?: string
  onBackToCashflow?: () => void
  onOpenAccounts?: () => void
}

export function LedgerView({
  initialAccountKey,
  initialCategory,
  fromCashflowMonth,
  onBackToCashflow,
  onOpenAccounts,
}: LedgerViewProps) {
  const { data: accounts } = useAccounts()

  const [selectedAccountKey, setSelectedAccountKey] = useState<string>(
    initialAccountKey ?? 'all',
  )
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialCategory ?? 'all',
  )
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'completed' | 'pending'
  >('all')
  const [search, setSearch] = useState('')
  const [editingTxn, setEditingTxn] = useState<LedgerTransaction | null>(null)

  useEffect(() => {
    if (initialAccountKey) {
      setSelectedAccountKey(initialAccountKey)
    }
  }, [initialAccountKey])

  useEffect(() => {
    if (initialCategory) {
      setCategoryFilter(initialCategory)
    }
  }, [initialCategory])

  const categoryFilterItems = useMemo(() => {
    if (
      categoryFilter === 'all' ||
      CATEGORY_FILTER_ITEMS.some((item) => item.value === categoryFilter)
    ) {
      return CATEGORY_FILTER_ITEMS
    }
    return [
      ...CATEGORY_FILTER_ITEMS,
      { value: categoryFilter, label: categoryFilter },
    ]
  }, [categoryFilter])

  const selectedAccount = useMemo(() => {
    if (selectedAccountKey === 'all' || !accounts) return undefined
    return accounts.find(
      (a) => `${a.provider}:${a.accountNumber}` === selectedAccountKey,
    )
  }, [accounts, selectedAccountKey])

  const {
    results: transactions,
    status: paginationStatus,
    loadMore,
  } = usePaginatedTransactions(
    {
      provider: selectedAccount?.provider,
      accountNumber: selectedAccount?.accountNumber,
      status: statusFilter === 'all' ? undefined : statusFilter,
      category: categoryFilter === 'all' ? undefined : categoryFilter,
      search: search.trim() || undefined,
    },
    50,
  )

  const { data: stats } = useTransactionStats({
    provider: selectedAccount?.provider,
    accountNumber: selectedAccount?.accountNumber,
    status: statusFilter === 'all' ? undefined : statusFilter,
  })

  const { data: totalStats } = useTransactionStats()

  const isLoadingFirstPage = paginationStatus === 'LoadingFirstPage'
  const totalCount =
    stats && stats.totalCount >= transactions.length
      ? stats.totalCount
      : undefined

  const summary = useMemo(() => {
    if (!accounts) return null
    const banks = accounts.filter((a) => !isCardProvider(a.provider))
    const cards = accounts.filter((a) => isCardProvider(a.provider))
    const activeAccounts = [
      ...banks,
      ...cards
        .filter((a) => a.balance !== undefined && a.balance !== 0)
        .sort((a, b) => Math.abs(b.balance ?? 0) - Math.abs(a.balance ?? 0)),
    ]
    const inactiveAccounts = cards.filter(
      (a) => a.balance === undefined || a.balance === 0,
    )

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
      checkingCash,
      openCardCharges,
      netAfterCards,
      hasChecking: banks.some((b) => b.balance !== undefined),
      hasOpenCards: cards.some((c) => c.balance !== undefined && c.balance !== 0),
      activeAccounts,
      inactiveAccounts,
      latestSync,
    }
  }, [accounts])

  const inactiveSelectItems = useMemo(() => {
    if (!summary) return []
    return summary.inactiveAccounts.map((acc) => ({
      value: `${acc.provider}:${acc.accountNumber}`,
      label: `${formatProvider(acc.provider)} · ${acc.accountNumber}`,
    }))
  }, [summary])

  const isInactiveSelected = Boolean(
    summary?.inactiveAccounts.some(
      (a) => `${a.provider}:${a.accountNumber}` === selectedAccountKey,
    ),
  )

  const filterToolbar = (
    <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="min-w-52 flex-1">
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
        items={categoryFilterItems}
        value={categoryFilter}
        onValueChange={(val) => setCategoryFilter(val ?? 'all')}
      >
        <SelectTrigger className="w-full sm:w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {categoryFilterItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>

      <ToggleGroup
        variant="outline"
        size="sm"
        value={[statusFilter]}
        onValueChange={(vals) => {
          const next = vals[0]
          if (next === 'all' || next === 'completed' || next === 'pending') {
            setStatusFilter(next)
          }
        }}
      >
        <ToggleGroupItem value="all">הכל</ToggleGroupItem>
        <ToggleGroupItem value="completed">הושלם</ToggleGroupItem>
        <ToggleGroupItem value="pending">ממתין</ToggleGroupItem>
      </ToggleGroup>
    </div>
  )

  const cashflowMonthLabel = useMemo(() => {
    if (!fromCashflowMonth) return null
    const [y, m] = fromCashflowMonth.split('-').map(Number)
    if (!y || !m) return fromCashflowMonth
    return new Intl.DateTimeFormat('he-IL', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, 1)))
  }, [fromCashflowMonth])

  return (
    <div className="flex flex-col gap-4">
      {onBackToCashflow && (
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={onBackToCashflow}>
              <ArrowRight data-icon="inline-start" />
              חזרה לתזרים
              {cashflowMonthLabel ? ` (${cashflowMonthLabel})` : ''}
            </Button>
            {categoryFilter !== 'all' && (
              <Badge variant="secondary">
                {categoryFilter === '__uncategorized__'
                  ? 'ללא קטגוריה'
                  : categoryFilter}
              </Badge>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            ערכו סיווגים כאן וחזרו ישר לאותו חודש בתזרים
          </span>
        </div>
      )}

      {/* Compact financial summary strip — keeps transactions above the fold */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-5 py-3.5">
        {summary === null ? (
          <div className="flex w-full items-center gap-6">
            <Skeleton className="h-10 w-36" />
            <Skeleton className="h-10 w-32" />
            <Skeleton className="h-10 w-36" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">
                  מזומן בבנק (עו״ש)
                </span>
                <span
                  dir="ltr"
                  className="text-start text-lg font-semibold tracking-tight text-foreground tabular-nums"
                >
                  {summary.hasChecking
                    ? formatCurrency(summary.checkingCash, 'ILS')
                    : '—'}
                </span>
              </div>

              {summary.hasOpenCards && (
                <>
                  <Separator orientation="vertical" className="hidden h-8 sm:block" />
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">
                      חיובי אשראי פתוחים
                    </span>
                    <span
                      dir="ltr"
                      className="text-start text-lg font-semibold tracking-tight text-foreground tabular-nums"
                    >
                      {formatCurrency(summary.openCardCharges, 'ILS')}
                    </span>
                  </div>

                  <Separator orientation="vertical" className="hidden h-8 sm:block" />
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">
                      יתרה לאחר אשראי
                    </span>
                    <span
                      dir="ltr"
                      className="text-start text-lg font-semibold tracking-tight text-chart-4 tabular-nums"
                    >
                      {formatCurrency(summary.netAfterCards, 'ILS')}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {totalStats && (
                <span className="tabular-nums">
                  {totalStats.totalCount.toLocaleString('he-IL')} תנועות
                </span>
              )}
              {summary.latestSync && (
                <>
                  <span>·</span>
                  <span>
                    עודכן{' '}
                    <span dir="ltr" className="inline-block tabular-nums">
                      {formatTimestamp(summary.latestSync)}
                    </span>
                  </span>
                </>
              )}
              {onOpenAccounts && accounts && accounts.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={onOpenAccounts}
                >
                  כל החשבונות ({accounts.length})
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Single-row compact account switcher pills */}
      {summary && summary.activeAccounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={selectedAccountKey === 'all' ? 'default' : 'outline'}
            className="h-8 rounded-full px-3 text-xs"
            onClick={() => setSelectedAccountKey('all')}
          >
            כל החשבונות
          </Button>

          {summary.activeAccounts.map((account) => {
            const key = `${account.provider}:${account.accountNumber}`
            const isSelected = selectedAccountKey === key
            const isCard = isCardProvider(account.provider)
            return (
              <Button
                key={account.id}
                size="sm"
                variant={isSelected ? 'default' : 'outline'}
                className={cn(
                  'h-8 gap-1.5 rounded-full px-3 text-xs font-normal',
                  !isSelected && 'bg-card',
                )}
                onClick={() =>
                  setSelectedAccountKey((curr) => (curr === key ? 'all' : key))
                }
              >
                {isCard ? (
                  <CreditCard data-icon="inline-start" />
                ) : (
                  <Landmark data-icon="inline-start" />
                )}
                <span className="font-medium">
                  {formatProvider(account.provider)}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    'font-mono text-[11px] tabular-nums',
                    isSelected ? 'opacity-80' : 'text-muted-foreground',
                  )}
                >
                  {formatAccountShort(account.accountNumber)}
                </span>
                {account.balance !== undefined && (
                  <span
                    dir="ltr"
                    className={cn(
                      'font-semibold tabular-nums',
                      isSelected ? 'opacity-95' : 'text-foreground',
                    )}
                  >
                    {formatCurrency(account.balance, account.currency ?? 'ILS')}
                  </span>
                )}
              </Button>
            )
          })}

          {summary.inactiveAccounts.length > 0 && (
            <Select
              items={inactiveSelectItems}
              value={isInactiveSelected ? selectedAccountKey : ''}
              onValueChange={(val) => {
                if (val) setSelectedAccountKey(val)
              }}
            >
              <SelectTrigger
                size="sm"
                className={cn(
                  'h-8 w-auto rounded-full px-3 text-xs',
                  isInactiveSelected
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'text-muted-foreground',
                )}
              >
                <SelectValue
                  placeholder={`+${summary.inactiveAccounts.length} ללא יתרה`}
                />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {inactiveSelectItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Main Transactions Data Table — immediately above the fold */}
      <Card>
        <CardContent className="pt-5">
          {selectedAccount && (
            <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span>מסונן לחשבון:</span>
                <Badge variant="secondary">
                  {formatProvider(selectedAccount.provider)} ·{' '}
                  <span dir="ltr" className="tabular-nums">
                    {selectedAccount.accountNumber}
                  </span>
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => setSelectedAccountKey('all')}
              >
                נקה סינון
              </Button>
            </div>
          )}

          <TransactionsDataTable
            data={transactions}
            isLoading={isLoadingFirstPage}
            paginationStatus={paginationStatus}
            totalCount={
              totalCount !== undefined &&
              !search.trim() &&
              categoryFilter === 'all'
                ? totalCount
                : undefined
            }
            toolbarStart={filterToolbar}
            onLoadMore={() => loadMore()}
            onSelectTransaction={setEditingTxn}
          />
        </CardContent>
      </Card>

      <TransactionEditSheet
        key={editingTxn?.id ?? 'closed'}
        transaction={editingTxn}
        onOpenChange={(open) => {
          if (!open) setEditingTxn(null)
        }}
      />
    </div>
  )
}
