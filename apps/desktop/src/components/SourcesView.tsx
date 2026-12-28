import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  Award,
  FileJson,
  FileUp,
  PlugZap,
  RefreshCw,
  Settings2,
  Shield,
  TrendingUp,
} from 'lucide-react'
import { CustomImportSheet } from '~/components/investments/CustomImportSheet'
import { IbkrConnectionSheet } from '~/components/investments/IbkrConnectionSheet'
import {
  ImportExportSheet

} from '~/components/investments/ImportExportSheet'
import { MaslekaImportSheet } from '~/components/investments/MaslekaImportSheet'
import {
  PageHeader,
  StatusDot,
  SyncFeedbackAlert,
  describeIbkrStatus,
  useIbkrSync,
} from '~/components/investments/shared'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardAction,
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
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from '~/components/ui/item'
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
import type {ImportProvider} from '~/components/investments/ImportExportSheet';

type KindFilter = 'all' | 'bank' | 'brokerage' | 'equity' | 'pension'

const TABLE_EDGE_PADDING =
  '[&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4'

const PAYLOAD_KIND_LABELS: Record<string, string> = {
  bank: 'בנקים וכרטיסים',
  brokerage: 'ברוקראז׳',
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
      <PageHeader
        title="מקורות וסנכרון"
        description="חיבורי קריאה בלבד, ייבוא דוחות והיסטוריית קליטה מאוחדת מכל החשבונות."
        actions={
          <Button size="sm" onClick={() => openImport('ibkr')}>
            <FileUp data-icon="inline-start" />
            ייבוא קובץ
          </Button>
        }
      />

      <SyncFeedbackAlert feedback={ibkr.feedback} onDismiss={ibkr.dismiss} />

      {/* Local Israeli banks & credit cards collector */}
      <LocalBankSyncSection />

      {/* Connected investment & equity sources */}
      <Card>
        <CardHeader>
          <CardTitle>מקורות השקעות ואקוויטי</CardTitle>
          <CardDescription>
            חיבור אוטומטי ל־IBKR Flex או העלאת קובצי יצוא מ־IBKR ומ־Schwab.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ItemGroup>
            <Item variant="muted">
              <ItemMedia variant="icon">
                <TrendingUp className="text-muted-foreground" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  <span>Interactive Brokers (Flex)</span>
                  {connection !== undefined && (
                    <Badge
                      variant={
                        ibkrStatus.tone === 'error'
                          ? 'destructive'
                          : isConnected
                            ? 'secondary'
                            : 'outline'
                      }
                    >
                      <StatusDot tone={ibkrStatus.tone} />
                      {ibkrStatus.label}
                    </Badge>
                  )}
                </ItemTitle>
                <ItemDescription>
                  {isConnected && connection ? (
                    <>
                      {connection.label} ·{' '}
                      <span dir="ltr" className="font-mono text-xs">
                        Query {connection.flexQueryId}
                      </span>
                      {connection.enabled
                        ? ' · סנכרון יומי פעיל'
                        : ' · סנכרון אוטומטי מושהה'}
                    </>
                  ) : (
                    'חברו טוקן Flex לקריאה בלבד לסנכרון יומי של פוזיציות, מזומן ושערי המרה.'
                  )}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                {isConnected && (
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
                )}
                <Button
                  variant={isConnected ? 'ghost' : 'default'}
                  size="sm"
                  onClick={() => setConnectionOpen(true)}
                >
                  {isConnected ? (
                    <Settings2 data-icon="inline-start" />
                  ) : (
                    <PlugZap data-icon="inline-start" />
                  )}
                  {isConnected ? 'הגדרות' : 'חיבור'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openImport('ibkr')}
                >
                  <FileUp data-icon="inline-start" />
                  ייבוא XML
                </Button>
              </ItemActions>
            </Item>

            <ItemSeparator />

            <Item variant="muted">
              <ItemMedia variant="icon">
                <Award className="text-muted-foreground" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  <span>Charles Schwab · Equity Award Center</span>
                  {overview && overview.equityGrants.length > 0 && (
                    <Badge variant="secondary" className="tabular-nums">
                      {overview.equityGrants.length.toLocaleString('he-IL')}{' '}
                      מענקים
                    </Badge>
                  )}
                  {lastSchwabBatch && (
                    <Badge variant="outline">
                      <StatusDot tone="ok" />
                      <span title={formatTimestamp(lastSchwabBatch.receivedAt)}>
                        יובא {formatRelativeTime(lastSchwabBatch.receivedAt)}
                      </span>
                    </Badge>
                  )}
                </ItemTitle>
                <ItemDescription>
                  ייצאו את קובץ ה־Excel (.xlsx) מ־Schwab EAC (Equity Details)
                  וגררו אותו לכאן — כולל את כל המענקים ולוחות ההבשלה העתידיים.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button size="sm" onClick={() => openImport('schwab')}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מ־Schwab
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/equity" />}
                >
                  למענקים
                </Button>
              </ItemActions>
            </Item>

            <ItemSeparator />

            <Item variant="muted">
              <ItemMedia variant="icon">
                <Shield className="text-muted-foreground" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  <span>המסלקה הפנסיונית · SwiftNess</span>
                  {pension && pension.accounts.length > 0 && (
                    <Badge variant="secondary" className="tabular-nums">
                      {pension.accounts.length.toLocaleString('he-IL')} תוכניות
                    </Badge>
                  )}
                  {pension?.lastImportedAt && (
                    <Badge variant="outline">
                      <StatusDot tone="ok" />
                      <span title={formatTimestamp(pension.lastImportedAt)}>
                        יובא {formatRelativeTime(pension.lastImportedAt)}
                      </span>
                    </Badge>
                  )}
                </ItemTitle>
                <ItemDescription>
                  גררו את קובצי ה־XML מהתיקייה שחולצה מ־SwiftNess — פנסיה,
                  קרנות השתלמות, גמל להשקעה, דמי ניהול ותאריכי נזילות.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button size="sm" onClick={() => setMaslekaOpen(true)}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מהמסלקה
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/pension" />}
                >
                  לפנסיה וגמל
                </Button>
              </ItemActions>
            </Item>

            <ItemSeparator />

            <Item variant="muted">
              <ItemMedia variant="icon">
                <FileJson className="text-muted-foreground" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  <span>ייבוא מקור מותאם (JSON / CSV / Excel)</span>
                </ItemTitle>
                <ItemDescription>
                  ייבוא בנקים או ברוקרים נוספים באמצעות{' '}
                  <span dir="ltr" className="font-mono text-xs">
                    famfin-batch.json
                  </span>{' '}
                  או מיפוי עמודות ל־CSV/Excel עם תבניות ניתנות לשיתוף.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button size="sm" onClick={() => setCustomImportOpen(true)}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מותאם
                </Button>
              </ItemActions>
            </Item>
          </ItemGroup>
        </CardContent>
      </Card>

      {/* Unified sync health table */}
      <Card>
        <CardHeader>
          <CardTitle>היסטוריית קליטה מאוחדת</CardTitle>
          <CardDescription>
            כל קליטות הנתונים האחרונות מבנקים ישראליים, כרטיסי אשראי, ברוקראז׳
            ומענקי מניות.
          </CardDescription>
          <CardAction>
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
              <ToggleGroupItem value="brokerage">ברוקראז׳</ToggleGroupItem>
              <ToggleGroupItem value="equity">מניות עובדים</ToggleGroupItem>
              <ToggleGroupItem value="pension">פנסיה וגמל</ToggleGroupItem>
            </ToggleGroup>
          </CardAction>
        </CardHeader>

        <CardContent className="px-0">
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
                <EmptyDescription>
                  לאחר סנכרון בנקים, הפעלת IBKR Flex או ייבוא קובץ, הסטטוס
                  וההיקף יופיעו כאן.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table className={TABLE_EDGE_PADDING}>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>ספק</TableHead>
                  <TableHead>תחום</TableHead>
                  <TableHead className="hidden sm:table-cell">ערוץ</TableHead>
                  <TableHead className="hidden md:table-cell">היקף</TableHead>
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
                      <TableCell className="hidden py-2.5 text-xs text-muted-foreground sm:table-cell">
                        {TRANSPORT_LABELS[batch.transport] ?? batch.transport}
                      </TableCell>
                      <TableCell className="hidden py-2.5 text-xs text-muted-foreground tabular-nums md:table-cell">
                        {batch.accountCount.toLocaleString('he-IL')} חשבונות ·{' '}
                        {batch.transactionCount.toLocaleString('he-IL')} רשומות
                      </TableCell>
                      <TableCell className="py-2.5 text-xs text-muted-foreground">
                        <span title={formatTimestamp(batch.receivedAt)}>
                          {formatRelativeTime(batch.receivedAt)}
                        </span>
                      </TableCell>
                      <TableCell className="py-2.5 text-end">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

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
