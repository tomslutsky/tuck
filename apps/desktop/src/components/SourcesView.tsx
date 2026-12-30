import { PageToolbar } from '~/components/PageToolbar'
import { useEffect, useMemo, useState } from 'react'
import { useQueryClient, useQuery, useMutation } from '@tanstack/react-query'
import {
  Activity,
  Award,
  ChevronLeft,
  FileSpreadsheet,
  FileUp,
  Landmark,
  Plus,
  RefreshCw,
  Settings2,
  Shield,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { Disclosure } from './Disclosure'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from './ui/dropdown-menu'
import { useConnection, useConnectionStates } from '~/lib/hooks'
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog'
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
  useDataSources,
  useDeleteIngestionBatch,
  useIbkrConnection,
  usePensionOverview,
  usePortfolioOverview,
  useRemoveDataSource,
} from '~/lib/trpc'
import { DashboardPage as LocalBankSyncSection } from '~/routes/DashboardPage'
import type { DataSourceSummaryDto } from '@famfin/backend'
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

export function SourcesView({
  initialAddSourceOpen = false,
}: {
  initialAddSourceOpen?: boolean
} = {}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [addSourceOpen, setAddSourceOpen] = useState(initialAddSourceOpen)

  useEffect(() => {
    if (initialAddSourceOpen) {
      setAddSourceOpen(true)
    }
  }, [initialAddSourceOpen])
  const { configQuery } = useConnection()
  const { connections: bankConnections } = useConnectionStates()
  const { isRunning } = useSyncActivity()
  const configured =
    bankConnections.filter((c) => c.enabled && c.hasCredentials).length ||
    (configQuery.data?.configuredProviders.length ?? 0)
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
  const { data: dataSources } = useDataSources()
  const removeSourceMutation = useRemoveDataSource()
  const deleteBatchMutation = useDeleteIngestionBatch()
  const ibkr = useIbkrSync()

  const [connectionOpen, setConnectionOpen] = useState(false)
  const [importProvider, setImportProvider] = useState<ImportProvider>('ibkr')
  const [importOpen, setImportOpen] = useState(false)
  const [maslekaOpen, setMaslekaOpen] = useState(false)
  const [customImportOpen, setCustomImportOpen] = useState(false)
  const [kindFilter, setKindFilter] = useState<KindFilter>('all')
  const [pendingSourceDelete, setPendingSourceDelete] =
    useState<DataSourceSummaryDto | null>(null)
  const [pendingBatchDelete, setPendingBatchDelete] = useState<{
    id: string
    provider: string
    payloadKind: string
    receivedAt: number
  } | null>(null)
  const [removalMessage, setRemovalMessage] = useState<{
    tone: 'success' | 'error'
    text: string
  } | null>(null)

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

  function formatSourceScope(source: DataSourceSummaryDto) {
    const parts: Array<string> = []
    if (source.accountCount > 0) {
      parts.push(`${source.accountCount.toLocaleString('he-IL')} חשבונות`)
    }
    if (source.recordCount > 0) {
      const unit =
        source.kind === 'bank'
          ? 'תנועות'
          : source.kind === 'equity'
            ? 'הענקות'
            : 'רשומות'
      parts.push(`${source.recordCount.toLocaleString('he-IL')} ${unit}`)
    }
    if (source.batchCount > 0) {
      parts.push(`${source.batchCount.toLocaleString('he-IL')} קליטות`)
    }
    return parts.join(' · ')
  }

  async function confirmRemoveSource() {
    if (!pendingSourceDelete) return
    const target = pendingSourceDelete
    setPendingSourceDelete(null)
    setRemovalMessage(null)
    try {
      await removeSourceMutation.mutateAsync({
        provider: target.provider,
        kind: target.kind,
      })
      setRemovalMessage({
        tone: 'success',
        text: `הנתונים של ${formatProvider(target.provider)} (${PAYLOAD_KIND_LABELS[target.kind] ?? target.kind}) נמחקו.`,
      })
    } catch {
      setRemovalMessage({
        tone: 'error',
        text: 'מחיקת נתוני המקור נכשלה. נסו שוב.',
      })
    }
  }

  async function confirmDeleteBatch() {
    if (!pendingBatchDelete) return
    const target = pendingBatchDelete
    setPendingBatchDelete(null)
    setRemovalMessage(null)
    try {
      const res = await deleteBatchMutation.mutateAsync(target.id)
      setRemovalMessage({
        tone: 'success',
        text: `הקליטה מ־${formatProvider(res.provider)} בוטלה (${res.deletedRecords.toLocaleString('he-IL')} רשומות הוסרו).`,
      })
    } catch {
      setRemovalMessage({
        tone: 'error',
        text: 'ביטול הקליטה נכשל. נסו שוב.',
      })
    }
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
        <Button size="sm" onClick={() => setAddSourceOpen(true)}>
          <Plus data-icon="inline-start" />
          הוספת מקור
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <FileUp data-icon="inline-start" />
            ייבוא קובץ
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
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

      <Dialog open={addSourceOpen} onOpenChange={setAddSourceOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>הוספת מקור נתונים</DialogTitle>
            <DialogDescription>
              בחרו את סוג החשבון או הקובץ שברצונכם לחבר ל־Tuck.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {[
              {
                id: 'bank',
                title: 'בנק או כרטיס אשראי',
                description:
                  'הפועלים, לאומי, כאל, מקס, ישראכרט ועוד — כולל חיבור נוסף לבן/בת זוג',
                icon: Landmark,
                onSelect: () => setPickerOpen(true),
              },
              {
                id: 'ibkr',
                title: 'Interactive Brokers',
                description: 'סנכרון אוטומטי של תיק השקעות דרך Flex Query',
                icon: TrendingUp,
                onSelect: () => setConnectionOpen(true),
              },
              {
                id: 'schwab',
                title: 'Schwab (מניות עובדים / RSU)',
                description: 'ייבוא קובץ EquityDetails (.xlsx) כולל לוח הבשלה',
                icon: Award,
                onSelect: () => openImport('schwab'),
              },
              {
                id: 'masleka',
                title: 'המסלקה הפנסיונית',
                description: 'ייבוא קבצי XML / ZIP של פנסיה, גמל והשתלמות',
                icon: Shield,
                onSelect: () => setMaslekaOpen(true),
              },
              {
                id: 'custom',
                title: 'מקור אחר (CSV / Excel / JSON)',
                description: 'ייבוא קובץ מותאם מכל בנק או ברוקר',
                icon: FileSpreadsheet,
                onSelect: () => setCustomImportOpen(true),
              },
            ].map((option) => {
              const Icon = option.icon
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setAddSourceOpen(false)
                    option.onSelect()
                  }}
                  className="group flex items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-3 text-start transition-colors hover:bg-muted/50 focus-visible:outline-ring"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                      <Icon className="size-4" aria-hidden />
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-medium">
                        {option.title}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    </div>
                  </div>
                  <ChevronLeft
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-x-0.5"
                    aria-hidden
                  />
                </button>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>
      {scheduled.isError && (
        <p role="alert" className="text-sm text-destructive">
          הסנכרון לא התחיל. נסו שוב.
        </p>
      )}
      {schedule?.state.lastSummary?.errors.map((e, idx) => (
        <p key={`${e.provider}-${e.label ?? idx}`} className="text-sm text-destructive">
          {formatProvider(e.provider)}
          {e.label ? ` (${e.label})` : ''} — הסנכרון נכשל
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
                  <TableHead className="w-10 text-end">
                    <span className="sr-only">פעולות</span>
                  </TableHead>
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
                      <TableCell className="py-2.5 text-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="text-muted-foreground hover:text-destructive"
                          aria-label={`ביטול קליטה מ־${formatProvider(batch.provider)}`}
                          disabled={deleteBatchMutation.isPending}
                          onClick={() =>
                            setPendingBatchDelete({
                              id: batch.id,
                              provider: batch.provider,
                              payloadKind: batch.payloadKind,
                              receivedAt: batch.receivedAt,
                            })
                          }
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Disclosure>
      )}

      {removalMessage && (
        <p
          role={removalMessage.tone === 'error' ? 'alert' : 'status'}
          className={
            removalMessage.tone === 'error'
              ? 'text-sm text-destructive'
              : 'text-sm text-muted-foreground'
          }
        >
          {removalMessage.text}
        </p>
      )}

      {Boolean(dataSources?.length) && (
        <Disclosure compact title="הסרת מקורות ונתונים">
          <Card className="py-1">
            <ItemGroup className="divide-y">
              {dataSources!.map((source) => (
                <Item key={`${source.kind}:${source.provider}`}>
                  <ItemContent>
                    <ItemTitle className="flex items-center gap-2">
                      <span>{formatProvider(source.provider)}</span>
                      <Badge
                        variant="outline"
                        className="text-[11px] font-normal"
                      >
                        {PAYLOAD_KIND_LABELS[source.kind] ?? source.kind}
                      </Badge>
                    </ItemTitle>
                    <ItemDescription>
                      {formatSourceScope(source)}
                      {source.latestBatchAt
                        ? ` · עודכן ${formatRelativeTime(source.latestBatchAt)}`
                        : ''}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      disabled={removeSourceMutation.isPending}
                      onClick={() => setPendingSourceDelete(source)}
                    >
                      <Trash2 data-icon="inline-start" />
                      מחיקת נתונים
                    </Button>
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          </Card>
        </Disclosure>
      )}

      <AlertDialog
        open={pendingSourceDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSourceDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              מחיקת נתוני{' '}
              {pendingSourceDelete
                ? formatProvider(pendingSourceDelete.provider)
                : ''}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              פעולה זו תמחק לצמיתות את כל החשבונות, הרשומות והקליטות של מקור זה
              מתחום{' '}
              {pendingSourceDelete
                ? (PAYLOAD_KIND_LABELS[pendingSourceDelete.kind] ??
                  pendingSourceDelete.kind)
                : ''}
              . פרטי התחברות שמורים בצרור המפתחות לא יימחקו.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmRemoveSource()}
            >
              מחיקת נתונים
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingBatchDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingBatchDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              מחיקת קליטה מ־
              {pendingBatchDelete
                ? formatProvider(pendingBatchDelete.provider)
                : ''}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              הרשומות שנוספו בקליטה מ־
              {pendingBatchDelete
                ? formatTimestamp(pendingBatchDelete.receivedAt)
                : ''}{' '}
              יימחקו ממסד הנתונים. רשומות שנקלטו קודם לכן לא ייפגעו.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmDeleteBatch()}
            >
              מחיקת קליטה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
