import { PageToolbar } from '~/components/PageToolbar'
import { useEffect, useMemo, useState } from 'react'
import { useQueryClient, useQuery, useMutation } from '@tanstack/react-query'
import {
  Activity,
  Award,
  FileUp,
  Plus,
  RefreshCw,
  Settings2,
  Shield,
  TrendingUp,
} from 'lucide-react'
import { Disclosure } from './Disclosure'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from './ui/dropdown-menu'
import { useConnection } from '~/lib/hooks'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  getBridge,
  scheduleStatusQueryOptions,
  companionKeys,
} from '~/lib/collectorClient'
import { CustomImportSheet } from '~/components/investments/CustomImportSheet'
import { IbkrConnectionSheet } from '~/components/investments/IbkrConnectionSheet'
import { ImportExportSheet } from '~/components/investments/ImportExportSheet'
import { MaslekaImportSheet } from '~/components/investments/MaslekaImportSheet'
import {
  SyncFeedbackAlert,
  describeIbkrStatus,
  useIbkrSync,
} from '~/components/investments/shared'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '~/components/ui/item'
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
  formatProvider,
  formatRelativeTime,
  formatTimestamp,
} from '~/lib/format'
import {
  useIbkrConnection,
  usePensionOverview,
  usePortfolioOverview,
} from '~/lib/trpc'
import { DashboardPage as LocalBankSyncSection } from '~/routes/DashboardPage'
import type { ImportProvider } from '~/components/investments/ImportExportSheet'

type KindFilter = 'all' | 'bank' | 'brokerage' | 'equity' | 'pension'

const TABLE_EDGE_PADDING =
  '[&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4'

const PAYLOAD_KIND_LABELS: Record<string, string> = {
  bank: 'בנקים וכרטיסים',
  brokerage: 'השקעות',
  equity: 'מניות עובדים',
  pension: 'פנסיה וגמל',
}

const TRANSPORT_LABELS: Record<string, string> = {
  'local-collector': 'סנכרון מקומי',
  companion: 'סנכרון מקומי',
  'local-cron': 'סנכרון אוטומטי',
  'convex-cron': 'סנכרון אוטומטי',
  'file-upload': 'העלאת קובץ',
  'batch-import': 'ייבוא מותאם',
}

const RECONCILIATION_META: Record<
  string,
  { label: string; variant: 'secondary' | 'outline' | 'destructive' }
> = {
  done: { label: 'הותאם', variant: 'secondary' },
  pending: { label: 'ממתין', variant: 'outline' },
  failed: { label: 'שגיאה', variant: 'destructive' },
}

export function SourcesView() {
  const [pickerOpen, setPickerOpen] = useState(false)
  const { configQuery } = useConnection()
  const { isRunning } = useSyncActivity()
  const configured = configQuery.data?.configuredProviders.length ?? 0
  const client = useQueryClient()
  const { data: schedule } = useQuery(scheduleStatusQueryOptions())
  useEffect(
    () =>
      window.famfin?.onScheduleUpdated((status) => {
        client.setQueryData(companionKeys.scheduleStatus(), status)
        if (!status.state.isRunning)
          void client.invalidateQueries({ queryKey: companionKeys.syncPlan() })
      }),
    [client],
  )
  const scheduled = useMutation({
    mutationFn: () => getBridge().runScheduledSyncNow(),
    onSuccess: (status) => {
      client.setQueryData(companionKeys.scheduleStatus(), status)
      void client.invalidateQueries({ queryKey: companionKeys.syncPlan() })
    },
  })
  const { data: overview } = usePortfolioOverview()
  const { data: connection } = useIbkrConnection()
  const { data: pension } = usePensionOverview()
  const ibkr = useIbkrSync()

  const [connectionOpen, setConnectionOpen] = useState(false)
  const [importProvider, setImportProvider] = useState<ImportProvider>('ibkr')
  const [importOpen, setImportOpen] = useState(false)
  const [maslekaOpen, setMaslekaOpen] = useState(false)
  const [customImportOpen, setCustomImportOpen] = useState(false)
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')

  const isConnected = Boolean(connection?.hasToken)
  const isBusy = ibkr.isSyncing || connection?.lastSyncStatus === 'running'
  const ibkrStatus = describeIbkrStatus(connection, ibkr.isSyncing)

  const lastSchwabBatch = useMemo(
    () => overview?.recentBatches.find((b) => b.provider === 'schwab'),
    [overview],
  )

  const filteredBatches = useMemo(() => {
    if (!overview) return []
    if (kindFilter === 'all') return overview.recentBatches
    return overview.recentBatches.filter((b) => b.payloadKind === kindFilter)
  }, [overview, kindFilter])

  function openImport(provider: ImportProvider) {
    setImportProvider(provider)
    setImportOpen(true)
  }

  return (
    <div className="flex flex-col gap-5">
      <PageToolbar>
        {(configured > 0 || isConnected) && (
          <Button
            size="sm"
            variant="outline"
            disabled={
              isRunning || scheduled.isPending || schedule?.state.isRunning
            }
            onClick={() => scheduled.mutate()}
          >
            <RefreshCw data-icon="inline-start" />
            {scheduled.isPending || schedule?.state.isRunning
              ? 'מסנכרן…'
              : 'סנכרון הכול'}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" />}>
            <Plus data-icon="inline-start" />
            הוספת מקור
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => setPickerOpen(true)}>
                בנק או כרטיס
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setConnectionOpen(true)}>
                Interactive Brokers
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openImport('schwab')}>
                Schwab
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMaslekaOpen(true)}>
                המסלקה הפנסיונית
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setCustomImportOpen(true)}>
                מקור אחר
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <FileUp data-icon="inline-start" />
            ייבוא קובץ
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => openImport('ibkr')}>
                IBKR Flex
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openImport('schwab')}>
                Schwab
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setMaslekaOpen(true)}>
                המסלקה הפנסיונית
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setCustomImportOpen(true)}>
                CSV / Excel / JSON
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageToolbar>
      {scheduled.isError && (
        <p role="alert" className="text-sm text-destructive">
          הסנכרון לא התחיל. נסו שוב.
        </p>
      )}
      {schedule?.state.lastSummary?.errors.map((e) => (
        <p key={e.provider} className="text-sm text-destructive">
          {formatProvider(e.provider)} — הסנכרון נכשל
        </p>
      ))}
      {scheduled.isSuccess &&
        !schedule?.state.isRunning &&
        schedule?.state.lastSummary?.failed === 0 && (
          <p role="status" className="text-sm">
            הסנכרון הושלם
          </p>
        )}
      <SyncFeedbackAlert feedback={ibkr.feedback} onDismiss={ibkr.dismiss} />
      <LocalBankSyncSection
        pickerOpen={pickerOpen}
        setPickerOpen={setPickerOpen}
      />
      {isConnected ||
      overview?.brokerageAccounts.length ||
      lastSchwabBatch ||
      pension?.accounts.length ? (
        <Card className="py-1">
          <ItemGroup className="divide-y">
            {(isConnected || Boolean(overview?.brokerageAccounts.length)) && (
              <Item>
                <ItemMedia variant="icon">
                  <TrendingUp />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>Interactive Brokers</ItemTitle>
                  <ItemDescription>{ibkrStatus.label}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  {isConnected && (
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void ibkr.sync()}
                    >
                      סנכרון
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="הגדרות IBKR"
                    onClick={() => setConnectionOpen(true)}
                  >
                    <Settings2 />
                  </Button>
                </ItemActions>
              </Item>
            )}
            {lastSchwabBatch && (
              <Item>
                <ItemMedia variant="icon">
                  <Award />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>Schwab</ItemTitle>
                  <ItemDescription>
                    יובא {formatRelativeTime(lastSchwabBatch.receivedAt)}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openImport('schwab')}
                  >
                    ייבוא
                  </Button>
                </ItemActions>
              </Item>
            )}
            {Boolean(pension?.accounts.length) && (
              <Item>
                <ItemMedia variant="icon">
                  <Shield />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>המסלקה הפנסיונית</ItemTitle>
                  <ItemDescription>
                    יובא {formatRelativeTime(pension?.lastImportedAt)}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMaslekaOpen(true)}
                  >
                    ייבוא
                  </Button>
                </ItemActions>
              </Item>
            )}
          </ItemGroup>
        </Card>
      ) : null}
      {overview?.recentBatches
        .filter(
          (b, i, all) =>
            b.reconciliationStatus === 'failed' &&
            all.findIndex((x) => x.provider === b.provider) === i,
        )
        .map((b) => (
          <p key={b.id} className="text-sm text-destructive">
            הייבוא מ־{formatProvider(b.provider)} נכשל
          </p>
        ))}
      {Boolean(overview?.recentBatches.length) && (
        <Disclosure compact title="היסטוריית ייבוא">
          <div className="overflow-x-auto">
            <ToggleGroup
              variant="outline"
              size="sm"
              aria-label="סינון לפי סוג מקור"
              value={[kindFilter]}
              onValueChange={(vals) => {
                const next = vals[0]
                if (
                  next === 'all' ||
                  next === 'bank' ||
                  next === 'brokerage' ||
                  next === 'equity' ||
                  next === 'pension'
                ) {
                  setKindFilter(next)
                }
              }}
            >
              <ToggleGroupItem value="all">הכל</ToggleGroupItem>
              <ToggleGroupItem value="bank">בנקים</ToggleGroupItem>
              <ToggleGroupItem value="brokerage">השקעות</ToggleGroupItem>
              <ToggleGroupItem value="equity">מניות עובדים</ToggleGroupItem>
              <ToggleGroupItem value="pension">פנסיה וגמל</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {overview === undefined ? (
            <div className="flex flex-col gap-2 px-4">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          ) : filteredBatches.length === 0 ? (
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Activity />
                </EmptyMedia>
                <EmptyTitle>
                  {kindFilter === 'all'
                    ? 'עדיין אין קליטות נתונים'
                    : 'אין קליטות מהסוג שנבחר'}
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table className={TABLE_EDGE_PADDING}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>ספק</TableHead>
                  <TableHead>תחום</TableHead>
                  <TableHead className="hidden @lg/page:table-cell">
                    ערוץ
                  </TableHead>
                  <TableHead className="hidden @2xl/page:table-cell">
                    היקף
                  </TableHead>
                  <TableHead>מועד</TableHead>
                  <TableHead className="text-end">סטטוס</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBatches.map((batch) => {
                  const meta = RECONCILIATION_META[
                    batch.reconciliationStatus
                  ] ?? {
                    label: batch.reconciliationStatus,
                    variant: 'outline' as const,
                  }
                  return (
                    <TableRow key={batch.id}>
                      <TableCell className="py-2.5 font-medium text-foreground">
                        {formatProvider(batch.provider)}
                      </TableCell>
                      <TableCell className="py-2.5 text-xs text-muted-foreground">
                        {PAYLOAD_KIND_LABELS[batch.payloadKind] ??
                          batch.payloadKind}
                      </TableCell>
                      <TableCell className="hidden py-2.5 text-xs text-muted-foreground @lg/page:table-cell">
                        {TRANSPORT_LABELS[batch.transport] ?? batch.transport}
                      </TableCell>
                      <TableCell className="hidden py-2.5 text-xs text-muted-foreground tabular-nums @2xl/page:table-cell">
                        {batch.accountCount.toLocaleString('he-IL')} חשבונות ·{' '}
                        {batch.transactionCount.toLocaleString('he-IL')} רשומות
                      </TableCell>
                      <TableCell className="py-2.5 text-xs text-muted-foreground">
                        <span title={formatTimestamp(batch.receivedAt)}>
                          {formatRelativeTime(batch.receivedAt)}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5 text-end">
                        {batch.reconciliationStatus === 'done' ? (
                          meta.label
                        ) : (
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Disclosure>
      )}

      <IbkrConnectionSheet
        open={connectionOpen}
        onOpenChange={setConnectionOpen}
        connection={connection}
      />
      <ImportExportSheet
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultProvider={importProvider}
      />

      <MaslekaImportSheet open={maslekaOpen} onOpenChange={setMaslekaOpen} />
      <CustomImportSheet
        open={customImportOpen}
        onOpenChange={setCustomImportOpen}
      />
    </div>
  )
}
