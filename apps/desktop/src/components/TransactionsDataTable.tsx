import { useMemo, useState } from 'react'
import { CANONICAL_CATEGORIES } from '@tuck/shared'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { cn } from 'cn'
import {
  ArrowUpDown,
  CalendarOff,
  Check,
  ChevronDown,
  EyeOff,
  PencilLine,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import { formatShortDate, formatSignedCurrency } from '~/lib/format'
import { useUpdateTransactionHousehold } from '~/lib/trpc'
import type {
  ColumnDef,
  SortingState,
  VisibilityState,
} from '@tanstack/react-table'
import type { ReactNode } from 'react'
import type { LedgerTransaction } from '~/components/TransactionEditSheet'

const COLUMN_LABELS: Record<string, string> = {
  date: 'תאריך',
  description: 'תיאור',
  category: 'קטגוריה',
  status: 'סטטוס',
  chargedAmount: 'סכום',
}

interface TransactionsDataTableProps {
  data: Array<LedgerTransaction>
  isLoading: boolean
  paginationStatus:
    'LoadingFirstPage' | 'CanLoadMore' | 'LoadingMore' | 'Exhausted'
  totalCount?: number
  toolbarStart?: ReactNode
  onLoadMore: () => void
  onSelectTransaction: (txn: LedgerTransaction) => void
}

export function TransactionsDataTable({
  data,
  isLoading,
  paginationStatus,
  totalCount,
  toolbarStart,
  onLoadMore,
  onSelectTransaction,
}: TransactionsDataTableProps) {
  const [sorting, setSorting] = useState<SortingState>([])
  const updateTransaction = useUpdateTransactionHousehold()
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    status: false,
  })

  const columns = useMemo<Array<ColumnDef<LedgerTransaction>>>(
    () => [
      {
        accessorKey: 'date',
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            className="-ms-2"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            תאריך
            <ArrowUpDown data-icon="inline-end" />
          </Button>
        ),
        cell: ({ row }) => (
          <span
            dir="ltr"
            className="inline-block whitespace-nowrap text-xs text-muted-foreground tabular-nums"
          >
            {formatShortDate(row.original.date)}
          </span>
        ),
      },
      {
        accessorKey: 'description',
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            className="-ms-2"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
          >
            תיאור
            <ArrowUpDown data-icon="inline-end" />
          </Button>
        ),
        cell: ({ row }) => {
          const txn = row.original
          return (
            <div className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium whitespace-normal break-words text-foreground">
                  {txn.description}
                </span>
                {txn.status === 'pending' &&
                  columnVisibility.status === false && (
                    <Badge variant="outline">ממתין</Badge>
                  )}
                {txn.household?.spendingKind && (
                  <Badge variant="outline">
                    {txn.household.spendingKind === 'fixed' ? 'קבועה' : 'משתנה'}
                  </Badge>
                )}
                {txn.installments && (
                  <Badge variant="outline" className="tabular-nums">
                    תשלום {txn.installments.number}/{txn.installments.total}
                  </Badge>
                )}
              </div>
              {(txn.household?.notes || txn.memo) && (
                <span className="line-clamp-1 max-w-60 whitespace-normal break-words text-xs text-muted-foreground">
                  {txn.household?.notes ?? txn.memo}
                </span>
              )}
            </div>
          )
        },
      },
      {
        id: 'category',
        accessorFn: (row) =>
          row.household?.category ??
          row.autoCategory ??
          row.providerCategory ??
          '',
        header: 'קטגוריה',
        cell: ({ row }) => {
          const txn = row.original
          const manualCategory = txn.household?.category
          const autoCategory = txn.autoCategory
          const providerCategory = txn.providerCategory
          const category = manualCategory ?? autoCategory ?? providerCategory
          return (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-start text-sm transition-colors hover:bg-muted focus-visible:outline-ring"
                  />
                }
              >
                <span className="whitespace-normal wrap-anywhere">
                  {category ?? '—'}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-72 min-w-44 overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <DropdownMenuGroup>
                  {CANONICAL_CATEGORIES.map((cat) => {
                    const selected = category === cat.label
                    return (
                      <DropdownMenuItem
                        key={cat.id}
                        onClick={() => {
                          if (!selected) {
                            updateTransaction.mutate({
                              transactionId: txn.id,
                              category: cat.label,
                            })
                          }
                        }}
                        className="flex items-center justify-between gap-2"
                      >
                        <span>{cat.label}</span>
                        {selected && (
                          <Check
                            className="size-3.5 text-primary"
                            aria-hidden
                          />
                        )}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        },
      },
      {
        accessorKey: 'status',
        header: 'סטטוס',
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === 'completed' ? 'secondary' : 'outline'
            }
          >
            {row.original.status === 'completed' ? 'הושלם' : 'ממתין'}
          </Badge>
        ),
      },
      {
        accessorKey: 'chargedAmount',
        header: ({ column }) => (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              className="px-1"
              onClick={() =>
                column.toggleSorting(column.getIsSorted() === 'asc')
              }
            >
              סכום
              <ArrowUpDown data-icon="inline-end" />
            </Button>
          </div>
        ),
        cell: ({ row }) => {
          const txn = row.original
          const isInflow = txn.chargedAmount > 0
          return (
            <div
              dir="ltr"
              className={cn(
                'text-end text-sm font-medium whitespace-nowrap tabular-nums',
                isInflow ? 'text-chart-4' : 'text-foreground',
              )}
            >
              {formatSignedCurrency(
                txn.chargedAmount,
                txn.chargedCurrency ?? txn.originalCurrency,
              )}
            </div>
          )
        },
      },
      {
        id: 'actions',
        enableHiding: false,
        header: () => <span className="sr-only">פעולות</span>,
        cell: ({ row }) => {
          const txn = row.original
          const isOneOff = Boolean(txn.household?.oneOff)
          const isExcluded = Boolean(
            txn.household?.excluded ?? txn.autoExcluded,
          )
          const isBusy =
            updateTransaction.isPending &&
            updateTransaction.variables?.transactionId === txn.id

          return (
            <div className="flex items-center justify-end gap-0.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isBusy}
                      aria-label={
                        isOneOff
                          ? 'הסר סימון חד־פעמית'
                          : 'סמן כהוצאה חד־פעמית (מחוץ לתזרים השוטף)'
                      }
                      className={cn(
                        isOneOff
                          ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/22 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300'
                          : 'text-muted-foreground/65 hover:text-foreground',
                      )}
                      onClick={(e) => {
                        e.stopPropagation()
                        updateTransaction.mutate({
                          transactionId: txn.id,
                          oneOff: !isOneOff,
                        })
                      }}
                    />
                  }
                >
                  <CalendarOff className="size-4" aria-hidden />
                </TooltipTrigger>
                <TooltipContent side="top">
                  {isOneOff
                    ? 'הסר סימון חד־פעמית'
                    : 'הוצאה חד־פעמית (מחוץ לתזרים השוטף)'}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isBusy}
                      aria-label={
                        isExcluded
                          ? 'כלול חזרה בתזרים'
                          : 'החרג מחישובי הוצאות'
                      }
                      className={cn(
                        isExcluded
                          ? 'bg-destructive/12 text-destructive hover:bg-destructive/20 hover:text-destructive'
                          : 'text-muted-foreground/65 hover:text-foreground',
                      )}
                      onClick={(e) => {
                        e.stopPropagation()
                        updateTransaction.mutate({
                          transactionId: txn.id,
                          excluded: !isExcluded,
                        })
                      }}
                    />
                  }
                >
                  <EyeOff className="size-4" aria-hidden />
                </TooltipTrigger>
                <TooltipContent side="top">
                  {isExcluded ? 'כלול חזרה בתזרים' : 'החרג מחישובי הוצאות'}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={'עריכת תנועה ' + txn.description}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectTransaction(txn)
                      }}
                    />
                  }
                >
                  <PencilLine className="size-4" aria-hidden />
                </TooltipTrigger>
                <TooltipContent side="top">עריכת תנועה</TooltipContent>
              </Tooltip>
            </div>
          )
        },
      },
    ],
    [onSelectTransaction, columnVisibility.status, updateTransaction],
  )

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnVisibility,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 items-center">
        {toolbarStart}

        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" size="sm" className="shrink-0" />}
          >
            <SlidersHorizontal data-icon="inline-start" />
            עמודות
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>עמודות מוצגות</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    onCheckedChange={(checked) =>
                      column.toggleVisibility(Boolean(checked))
                    }
                  >
                    {COLUMN_LABELS[column.id] ?? column.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      ) : data.length === 0 ? (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyTitle>לא נמצאו תנועות</EmptyTitle>
            <EmptyDescription>נסו לשנות את החיפוש או הסינון.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table className="transaction-list">
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow
                    key={headerGroup.id}
                    className="bg-muted/40 hover:bg-muted/40"
                  >
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id} data-column={header.column.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => {
                  const isExcluded = Boolean(
                    row.original.household?.excluded ??
                    row.original.autoExcluded,
                  )
                  return (
                    <TableRow
                      key={row.id}
                      className={cn(
                        'cursor-pointer transition-colors hover:bg-muted/50',
                        isExcluded && 'opacity-60',
                      )}
                      onClick={() => onSelectTransaction(row.original)}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell
                          key={cell.id}
                          data-column={cell.column.id}
                          className="py-3"
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 @md/page:flex-row">
            <p className="text-xs text-muted-foreground tabular-nums">
              {totalCount !== undefined && data.length < totalCount
                ? `מציג ${data.length.toLocaleString('he-IL')} מתוך ${totalCount.toLocaleString('he-IL')} תנועות`
                : `מציג ${data.length.toLocaleString('he-IL')} תנועות`}
            </p>

            {(paginationStatus === 'CanLoadMore' ||
              paginationStatus === 'LoadingMore') && (
              <Button
                variant="outline"
                size="sm"
                disabled={paginationStatus === 'LoadingMore'}
                onClick={onLoadMore}
              >
                {paginationStatus === 'LoadingMore' ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <ChevronDown data-icon="inline-start" />
                )}
                {paginationStatus === 'LoadingMore'
                  ? 'טוען תנועות נוספות…'
                  : 'טען עוד תנועות'}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
