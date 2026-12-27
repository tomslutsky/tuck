import { useMemo, useState } from 'react'
import {
  CalendarClock,
  FileUp,
  Lock,
  LockOpen,
  Shield,
} from 'lucide-react'
import { MaslekaImportSheet } from '~/components/investments/MaslekaImportSheet'
import { Num, PageHeader, Stat } from '~/components/investments/shared'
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
  EmptyContent,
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
import { formatCurrency, formatShortDate } from '~/lib/format'
import { usePensionOverview } from '~/lib/trpc'
import type { PensionAccountDto } from '@famfin/backend'

const PRODUCT_TYPE_LABELS: Record<PensionAccountDto['productType'], string> = {
  pension: 'קרן פנסיה',
  hishtalmut: 'קרן השתלמות',
  gemel_lehashkaa: 'גמל להשקעה',
  provident: 'קופת גמל',
  managers_insurance: 'ביטוח מנהלים',
  other: 'חיסכון פנסיוני',
}

const BUCKET_META: Record<
  PensionAccountDto['wealthBucket'],
  { label: string; variant: 'secondary' | 'outline' }
> = {
  accessible: { label: 'נזיל · נגיש', variant: 'secondary' },
  locked_medium_term: { label: 'חסום · טווח בינוני', variant: 'outline' },
  retirement: { label: 'פנסיוני · פרישה', variant: 'outline' },
}

export function PensionView() {
  const { data: overview } = usePensionOverview()
  const [importOpen, setImportOpen] = useState(false)

  const nextLiquidity = useMemo(() => {
    if (!overview) return null
    const locked = overview.accounts
      .filter(
        (a) => a.wealthBucket === 'locked_medium_term' && a.liquidityDate,
      )
      .sort((a, b) =>
        (a.liquidityDate ?? '').localeCompare(b.liquidityDate ?? ''),
      )
    return locked[0]?.liquidityDate ?? null
  }, [overview])

  const mediumTermAccounts = useMemo(
    () =>
      overview?.accounts.filter(
        (a) =>
          a.wealthBucket === 'accessible' ||
          a.wealthBucket === 'locked_medium_term',
      ) ?? [],
    [overview],
  )

  const retirementAccounts = useMemo(
    () =>
      overview?.accounts.filter((a) => a.wealthBucket === 'retirement') ?? [],
    [overview],
  )

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="פנסיה וגמל"
        description={
          <>
            נתוני המסלקה הפנסיונית · קרנות השתלמות וגמל להשקעה מופרדים מחיסכון
            פנסיוני לטווח ארוך.
            {overview?.asOfDate && (
              <>
                {' '}
                נכון ל־<Num>{formatShortDate(overview.asOfDate)}</Num>
              </>
            )}
          </>
        }
        actions={
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <FileUp data-icon="inline-start" />
            ייבוא מהמסלקה
          </Button>
        }
      />

      {overview === undefined ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : overview.accounts.length === 0 ? (
        <Card>
          <CardContent>
            <Empty className="py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Shield />
                </EmptyMedia>
                <EmptyTitle>עוד אין נתונים מהמסלקה הפנסיונית</EmptyTitle>
                <EmptyDescription>
                  ייבאו את קובצי ה־XML מדוח המסלקה (SwiftNess) כדי לראות קרנות
                  פנסיה, קרנות השתלמות, דמי ניהול ותאריכי נזילות במקום אחד.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button onClick={() => setImportOpen(true)}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מהמסלקה
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Calm summary strip separating medium-term/accessible wealth from long-term retirement */}
          <section
            aria-label="סיכום פנסיה וגמל"
            className="grid gap-4 lg:grid-cols-2"
          >
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-xl border bg-card px-5 py-4">
              <Stat
                size="lg"
                label="טווח בינוני ונגיש · השתלמות וגמל להשקעה"
                value={formatCurrency(
                  overview.totals.accessible + overview.totals.lockedMediumTerm,
                  'ILS',
                )}
                hint={
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1">
                      <LockOpen className="size-3" />
                      נזיל:{' '}
                      <Num>
                        {formatCurrency(overview.totals.accessible, 'ILS')}
                      </Num>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Lock className="size-3" />
                      חסום:{' '}
                      <Num>
                        {formatCurrency(
                          overview.totals.lockedMediumTerm,
                          'ILS',
                        )}
                      </Num>
                    </span>
                  </span>
                }
              />
              {nextLiquidity && (
                <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    נזילות קרובה
                  </span>
                  <Num className="text-sm font-medium text-foreground">
                    {formatShortDate(nextLiquidity)}
                  </Num>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-xl border bg-card px-5 py-4">
              <Stat
                size="lg"
                label="חיסכון פנסיוני לטווח ארוך"
                value={formatCurrency(overview.totals.retirement, 'ILS')}
                hint={
                  <>
                    מופרד מהעושר הנזיל ·{' '}
                    {retirementAccounts.length.toLocaleString('he-IL')} תוכניות
                  </>
                }
              />
              <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                <span>סה״כ במסלקה</span>
                <Num className="text-sm font-medium text-foreground">
                  {formatCurrency(overview.totals.total, 'ILS')}
                </Num>
              </div>
            </div>
          </section>

          {mediumTermAccounts.length > 0 && (
            <PensionAccountsCard
              title="קרנות השתלמות וגמל להשקעה"
              description="חיסכון לטווח בינוני ונגיש, כולל תאריכי נזילות (6 שנים מההצטרפות לקרן השתלמות)."
              accounts={mediumTermAccounts}
            />
          )}

          {retirementAccounts.length > 0 && (
            <PensionAccountsCard
              title="קרנות פנסיה וגמל לפרישה"
              description="צבירה לטווח ארוך, דמי ניהול מהפקדה ומצבירה ומסלולי השקעה."
              accounts={retirementAccounts}
            />
          )}
        </>
      )}

      <MaslekaImportSheet open={importOpen} onOpenChange={setImportOpen} />
    </div>
  )
}

function PensionAccountsCard({
  title,
  description,
  accounts,
}: {
  title: string
  description: string
  accounts: Array<PensionAccountDto>
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>גוף ותוכנית</TableHead>
              <TableHead>סוג ונזילות</TableHead>
              <TableHead>מסלול עיקרי</TableHead>
              <TableHead>דמי ניהול</TableHead>
              <TableHead className="text-end">יתרה</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.map((acc) => {
              const bucket = BUCKET_META[acc.wealthBucket]
              const topTrack = [...acc.tracks].sort(
                (a, b) => b.balance - a.balance,
              )[0]
              return (
                <TableRow key={acc.id}>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span>{acc.planName}</span>
                        {acc.status === 'inactive' && (
                          <Badge variant="outline" className="text-[11px]">
                            לא פעיל
                          </Badge>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {acc.providerName} ·{' '}
                        <Num>{acc.policyNumber}</Num>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant={bucket.variant}>
                        {PRODUCT_TYPE_LABELS[acc.productType]} · {bucket.label}
                      </Badge>
                      {acc.liquidityDate && (
                        <span className="text-xs text-muted-foreground">
                          נזילות: <Num>{formatShortDate(acc.liquidityDate)}</Num>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <div className="truncate text-sm">
                      {topTrack ? topTrack.name : '—'}
                    </div>
                    {acc.tracks.length > 1 && (
                      <span className="text-xs text-muted-foreground">
                        +{acc.tracks.length - 1} מסלולים נוספים
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {acc.feeAccumulationPct !== undefined ||
                    acc.feeDepositPct !== undefined ? (
                      <div className="flex flex-col gap-0.5">
                        {acc.feeAccumulationPct !== undefined && (
                          <span>
                            צבירה: <Num>{acc.feeAccumulationPct}%</Num>
                          </span>
                        )}
                        {acc.feeDepositPct !== undefined &&
                          acc.feeDepositPct > 0 && (
                            <span>
                              הפקדה: <Num>{acc.feeDepositPct}%</Num>
                            </span>
                          )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-end font-medium">
                    <Num>{formatCurrency(acc.balance, acc.currency)}</Num>
                    {acc.ytdReturnPct !== undefined && (
                      <div className="text-xs text-muted-foreground">
                        תשואה: <Num>{acc.ytdReturnPct}%</Num>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
