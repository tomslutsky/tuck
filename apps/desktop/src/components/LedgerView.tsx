import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { CANONICAL_CATEGORIES } from '@famfin/shared'
import { ArrowRight, Search, Sparkles, Tags } from 'lucide-react'
import { TransactionEditSheet } from '~/components/TransactionEditSheet'
import { TransactionsDataTable } from '~/components/TransactionsDataTable'
import { Button } from '~/components/ui/button'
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
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { openAssistantWithPrompt } from '~/lib/assistantEvents'
import { formatAccountShort, formatProvider } from '~/lib/format'
import {
  useAccounts,
  usePaginatedTransactions,
  useTransactionStats,
  useTransactions,
} from '~/lib/trpc'
import type { LedgerTransaction } from '~/components/TransactionEditSheet'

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
  initialSearch?: string
  fromCashflowMonth?: string
  onBackToCashflow?: () => void
}

export function LedgerView({
  initialAccountKey,
  initialCategory,
  initialSearch,
  fromCashflowMonth,
  onBackToCashflow,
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
  const [search, setSearch] = useState(initialSearch ?? '')
  const [editingTxn, setEditingTxn] = useState<LedgerTransaction | null>(null)

  useEffect(() => {
    setSelectedAccountKey(initialAccountKey ?? 'all')
  }, [initialAccountKey])

  useEffect(() => {
    setCategoryFilter(initialCategory ?? 'all')
  }, [initialCategory])

  useEffect(() => {
    setSearch(initialSearch ?? '')
  }, [initialSearch])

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
      month: fromCashflowMonth,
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

  const { data: uncategorizedTxns } = useTransactions({
    category: '__uncategorized__',
    limit: 50,
  })
  const uncategorizedCount = uncategorizedTxns?.length ?? 0

  const isLoadingFirstPage = paginationStatus === 'LoadingFirstPage'
  const totalCount =
    stats && stats.totalCount >= transactions.length
      ? stats.totalCount
      : undefined

  const accountItems = [
    { value: 'all', label: 'כל החשבונות' },
    ...(accounts ?? []).map((a) => ({
      value: a.provider + ':' + a.accountNumber,
      label:
        formatProvider(a.provider) + ' ' + formatAccountShort(a.accountNumber),
    })),
  ]
  const filterToolbar = (
    <div className="contents">
      <div className="min-w-0 basis-full @4xl/page:flex-1 @4xl/page:basis-44">
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="חיפוש תנועות"
            placeholder="חיפוש תנועות…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </InputGroup>
      </div>
      <Select
        items={accountItems}
        value={selectedAccountKey}
        onValueChange={(v) => setSelectedAccountKey(v ?? 'all')}
      >
        <SelectTrigger className="max-w-full" aria-label="חשבון">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {accountItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select
        items={categoryFilterItems}
        value={categoryFilter}
        onValueChange={(val) => setCategoryFilter(val ?? 'all')}
      >
        <SelectTrigger aria-label="קטגוריה" className="max-w-full">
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

      <Button
        variant="outline"
        size="sm"
        nativeButton={false}
        render={<Link to="/rules" />}
      >
        <Tags data-icon="inline-start" />
        <span>כללי סיווג</span>
      </Button>

      {uncategorizedCount > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() =>
            openAssistantWithPrompt(
              'חפש את התנועות הלא מסווגות האחרונות והצע לי סיווג מתאים לכל אחת (כולל כללי סיווג לסוחרים חוזרים) באמצעות כרטיס אישור.',
            )
          }
        >
          <Sparkles data-icon="inline-start" className="text-primary" />
          <span>סווג לא מסווגות עם העוזר</span>
        </Button>
      )}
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
        <Button
          className="self-start"
          variant="ghost"
          size="sm"
          onClick={onBackToCashflow}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה לתזרים {cashflowMonthLabel}
        </Button>
      )}
      <TransactionsDataTable
        data={transactions}
        isLoading={isLoadingFirstPage}
        paginationStatus={paginationStatus}
        totalCount={
          totalCount !== undefined &&
          !fromCashflowMonth &&
          !search.trim() &&
          categoryFilter === 'all'
            ? totalCount
            : undefined
        }
        toolbarStart={filterToolbar}
        onLoadMore={() => loadMore()}
        onSelectTransaction={setEditingTxn}
      />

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
