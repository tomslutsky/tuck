import { useMemo, useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { cn } from 'cn'
import {
  ArrowUpDown,
  ChevronDown,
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
import { formatShortDate, formatSignedCurrency } from '~/lib/format'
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
          const isExcluded = Boolean(
            txn.household?.excluded ?? txn.autoExcluded,
          )

          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="whitespace-normal wrap-anywhere">
                {category ?? '—'}
              </span>{' '}
              {isExcluded && <Badge variant="outline">מוחרג</Badge>}
            </div>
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
        header: () => <span className="sr-only">עריכה</span>,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={'עריכת תנועה ' + row.original.description}
            onClick={(e) => {
              e.stopPropagation()
              onSelectTransaction(row.original)
            }}
          >
            <PencilLine />
          </Button>
        ),
      },
    ],
    [onSelectTransaction, columnVisibility.status],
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
