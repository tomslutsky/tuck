import { useMemo, useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import {
  Award,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  FileUp,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import {
  EquityGrantSheet,
  type EditableEquityGrant,
} from '~/components/EquityGrantSheet'
import { ImportExportSheet } from '~/components/investments/ImportExportSheet'
import {
  EQUITY_PROVIDER_LABELS,
  GRANT_TYPE_LABELS,
  Num,
  PageHeader,
  Stat,
  TRANCHE_STATUS_META,
} from '~/components/investments/shared'
import type { OverviewGrant } from '~/components/investments/shared'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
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
import { Progress } from '~/components/ui/progress'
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
import {
  formatCurrency,
  formatShares,
  formatShortDate,
  todayIso,
} from '~/lib/format'
import { api } from '../../../../convex/_generated/api'

const TABLE_EDGE_PADDING =
  '[&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4'

function toEditableGrant(grant: OverviewGrant): EditableEquityGrant {
  return {
    _id: grant._id,
    provider: grant.provider,
    grantId: grant.grantId,
    employerSymbol: grant.employerSymbol,
    grantType: grant.grantType,
    grantDate: grant.grantDate,
    totalShares: grant.totalShares,
    vestedShares: grant.vestedShares,
    unvestedShares: grant.unvestedShares,
    soldShares: grant.soldShares,
    section102LockupDate: grant.section102LockupDate,
    trusteeName: grant.trusteeName,
    notes: grant.notes,
    tranches: grant.tranches.map((t) => ({
      vestDate: t.vestDate,
      shares: t.shares,
      status: t.status,
      fmvAtVest: t.fmvAtVest,
      currency: t.currency,
      taxWithheldShares: t.taxWithheldShares,
      taxWithheldAmount: t.taxWithheldAmount,
      netSharesDelivered: t.netSharesDelivered,
      section102ReleaseDate: t.section102ReleaseDate,
    })),
  }
}

export function EquityView() {
  const { data: overview } = useQuery(
    convexQuery(api.investments.getPortfolioOverview, {}),
  )
  const [grantSheetOpen, setGrantSheetOpen] = useState(false)
  const [editingGrant, setEditingGrant] = useState<EditableEquityGrant | null>(
    null,
  )
  const [importOpen, setImportOpen] = useState(false)

  const today = useMemo(() => todayIso(), [])

  const equityMetrics = useMemo(() => {
    if (!overview) return null
    const grants = [...overview.equityGrants].sort((a, b) =>
      (b.grantDate ?? '').localeCompare(a.grantDate ?? ''),
    )

    const upcomingTranches = grants
      .flatMap((g) =>
        g.tranches
          .filter((t) => t.status === 'unvested' && t.vestDate >= today)
          .map((t) => ({
            ...t,
            employerSymbol: g.employerSymbol,
          })),
      )
      .sort((a, b) => a.vestDate.localeCompare(b.vestDate))

    const nextVest = upcomingTranches[0] ?? null

    const next102Release = grants
      .map((g) => g.section102LockupDate)
      .filter((d): d is string => Boolean(d && d > today))
      .sort((a, b) => a.localeCompare(b))[0]

    return {
      grants,
      vestedUnsold: overview.equitySummary.vestedUnsoldShares,
      unvested: overview.equitySummary.unvestedSharesExcludedFromWealth,
      nextVest,
      next102Release,
    }
  }, [overview, today])

  function handleOpenNewGrant() {
    setEditingGrant(null)
    setGrantSheetOpen(true)
  }

  function handleEditGrant(grant: OverviewGrant) {
    setEditingGrant(toEditableGrant(grant))
    setGrantSheetOpen(true)
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="מניות עובדים"
        description={
          <>
            Schwab / סעיף 102 · כל הכמויות והערכים{' '}
            <span className="font-medium text-foreground">לפני מס</span>. מניות
            שטרם הבשילו הן תגמול עתידי ואינן נספרות בעושר הנוכחי.
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <FileUp data-icon="inline-start" />
              ייבוא מ־Schwab
            </Button>
            <Button size="sm" onClick={handleOpenNewGrant}>
              <Plus data-icon="inline-start" />
              הוספת מענק
            </Button>
          </>
        }
      />

      {overview === undefined || equityMetrics === null ? (
        <EquitySkeleton />
      ) : equityMetrics.grants.length === 0 ? (
        <Card>
          <CardContent>
            <Empty className="py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Award />
                </EmptyMedia>
                <EmptyTitle>עוד אין מענקי מניות</EmptyTitle>
                <EmptyDescription>
                  הוסיפו מענק RSU / ESPP עם תאריך שחרור סעיף 102 ונאמן, או ייבאו
                  קובץ יצוא מ־Schwab Equity Award Center.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                <Button onClick={handleOpenNewGrant}>
                  <Plus data-icon="inline-start" />
                  הוספת מענק
                </Button>
                <Button variant="outline" onClick={() => setImportOpen(true)}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מ־Schwab
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Calm summary strip with strict visual separation between vested wealth and unvested future comp */}
          <section
            aria-label="סיכום מניות עובדים"
            className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          >
            {/* Vested — part of current wealth (before tax) */}
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-xl border bg-card px-5 py-4">
              <Stat
                size="lg"
                label="מניות בשלות מוחזקות · לפני מס"
                value={formatShares(equityMetrics.vestedUnsold)}
                hint={
                  <>
                    נכלל בעושר הנוכחי · מתוך{' '}
                    {equityMetrics.grants.length.toLocaleString('he-IL')} מענקים
                  </>
                }
              />
              {equityMetrics.next102Release && (
                <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="size-3.5" />
                    שחרור 102 קרוב
                  </span>
                  <Num className="text-sm font-medium text-foreground">
                    {formatShortDate(equityMetrics.next102Release)}
                  </Num>
                </div>
              )}
            </div>

            {/* Unvested — strictly excluded from current wealth */}
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-xl border border-dashed bg-muted/40 px-5 py-4">
              <div className="flex flex-col gap-1">
                <Stat
                  size="lg"
                  tone="muted"
                  label="טרם הבשילו (תגמול עתידי)"
                  value={formatShares(equityMetrics.unvested)}
                  hint="לא נכלל בעושר הנוכחי · תלוי בהמשך העסקה"
                />
              </div>
              {equityMetrics.nextVest ? (
                <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    הבשלה קרובה
                  </span>
                  <span className="text-sm font-medium text-foreground">
                    <Num>{formatShares(equityMetrics.nextVest.shares)}</Num>{' '}
                    <span dir="ltr" className="text-xs font-normal">
                      {equityMetrics.nextVest.employerSymbol}
                    </span>{' '}
                    ב־<Num>{formatShortDate(equityMetrics.nextVest.vestDate)}</Num>
                  </span>
                </div>
              ) : (
                <Badge variant="outline">מחוץ לעושר הנוכחי</Badge>
              )}
            </div>
          </section>

          {/* Grants list */}
          <div className="flex flex-col gap-4">
            {equityMetrics.grants.map((grant) => (
              <GrantCard
                key={grant._id}
                grant={grant}
                today={today}
                onEdit={() => handleEditGrant(grant)}
              />
            ))}
          </div>
        </>
      )}

      <EquityGrantSheet
        open={grantSheetOpen}
        grant={editingGrant}
        onOpenChange={setGrantSheetOpen}
      />
      <ImportExportSheet
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultProvider="schwab"
      />
    </div>
  )
}

function GrantCard({
  grant,
  today,
  onEdit,
}: {
  grant: OverviewGrant
  today: string
  onEdit: () => void
}) {
  const [tranchesOpen, setTranchesOpen] = useState(grant.tranches.length <= 4)

  const vestedPct =
    grant.totalShares > 0
      ? Math.min(100, Math.round((grant.vestedShares / grant.totalShares) * 100))
      : 0

  const is102Released = Boolean(
    grant.section102LockupDate && grant.section102LockupDate <= today,
  )

  const sortedTranches = useMemo(
    () =>
      [...grant.tranches].sort((a, b) => a.vestDate.localeCompare(b.vestDate)),
    [grant.tranches],
  )

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="font-mono">
            <span dir="ltr">{grant.employerSymbol}</span>
          </CardTitle>
          <Badge variant="secondary">
            {GRANT_TYPE_LABELS[grant.grantType]}
          </Badge>
          <span
            dir="ltr"
            className="font-mono text-xs text-muted-foreground"
          >
            {grant.grantId}
          </span>
          <span className="text-xs text-muted-foreground">
            · {EQUITY_PROVIDER_LABELS[grant.provider]}
          </span>
        </div>
        <CardDescription>
          {grant.grantDate ? (
            <>
              הוענק ב־<Num>{formatShortDate(grant.grantDate)}</Num>
            </>
          ) : (
            'ללא תאריך הענקה'
          )}
          {' · '}ערכים לפני מס
        </CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil data-icon="inline-start" />
            עריכה
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Vesting progress + calm inline breakdown */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              הבשילו <Num className="font-medium text-foreground">{vestedPct}%</Num>{' '}
              מתוך <Num>{formatShares(grant.totalShares)}</Num> מניות
            </span>
            {grant.soldShares > 0 && (
              <span>
                נמכרו <Num>{formatShares(grant.soldShares)}</Num>
              </span>
            )}
          </div>
          <Progress value={vestedPct} aria-label="אחוז הבשלה במענק" />
        </div>

        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <Stat
            label="בשלות מוחזקות (לפני מס)"
            value={formatShares(grant.heldVestedShares)}
          />
          <Separator orientation="vertical" className="hidden h-10 sm:block" />
          <Stat
            tone="muted"
            label="טרם הבשילו (לא בעושר)"
            value={formatShares(grant.unvestedShares)}
          />
          <Separator orientation="vertical" className="hidden h-10 sm:block" />
          <Stat
            tone="muted"
            label="סה״כ במענק"
            value={formatShares(grant.totalShares)}
          />
        </div>

        {/* Section 102 & Trustee metadata bar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-muted/40 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            {grant.section102LockupDate ? (
              is102Released ? (
                <LockOpen className="size-3.5 text-chart-4" />
              ) : (
                <Lock className="size-3.5 text-muted-foreground" />
              )
            ) : (
              <ShieldCheck className="size-3.5 text-muted-foreground" />
            )}
            <span className="text-muted-foreground">סעיף 102:</span>
            {grant.section102LockupDate ? (
              <>
                <Num className="font-medium text-foreground">
                  {formatShortDate(grant.section102LockupDate)}
                </Num>
                <Badge variant={is102Released ? 'secondary' : 'outline'}>
                  {is102Released ? 'שוחרר מחסימה' : 'בתקופת חסימה'}
                </Badge>
              </>
            ) : (
              <span className="text-muted-foreground">לא הוזן תאריך שחרור</span>
            )}
          </div>

          <Separator orientation="vertical" className="hidden h-3.5 sm:block" />

          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">נאמן:</span>
            <span className="font-medium text-foreground">
              {grant.trusteeName || 'לא הוזן'}
            </span>
          </div>
        </div>

        {grant.notes && (
          <p className="text-xs text-muted-foreground">{grant.notes}</p>
        )}
      </CardContent>

      {sortedTranches.length > 0 && (
        <CardFooter className="flex-col items-stretch gap-0 bg-transparent p-0">
          <div className="flex items-center justify-between px-4 py-2.5">
            <span className="text-xs font-medium text-muted-foreground">
              לוח הבשלה ({sortedTranches.length.toLocaleString('he-IL')} מדרגות)
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setTranchesOpen((open) => !open)}
            >
              {tranchesOpen ? (
                <>
                  הסתרה
                  <ChevronUp data-icon="inline-end" />
                </>
              ) : (
                <>
                  הצגת מדרגות
                  <ChevronDown data-icon="inline-end" />
                </>
              )}
            </Button>
          </div>

          {tranchesOpen && (
            <div className="border-t">
              <Table className={TABLE_EDGE_PADDING}>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>תאריך הבשלה</TableHead>
                    <TableHead className="text-end">מניות</TableHead>
                    <TableHead>סטטוס</TableHead>
                    <TableHead className="hidden text-end sm:table-cell">
                      שווי בהבשלה (לפני מס)
                    </TableHead>
                    <TableHead className="text-end">שחרור 102</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedTranches.map((tranche) => {
                    const statusMeta = TRANCHE_STATUS_META[tranche.status]
                    return (
                      <TableRow key={tranche._id}>
                        <TableCell className="py-2 text-xs">
                          <Num>{formatShortDate(tranche.vestDate)}</Num>
                        </TableCell>
                        <TableCell className="py-2 text-end text-xs font-medium">
                          <Num>{formatShares(tranche.shares)}</Num>
                        </TableCell>
                        <TableCell className="py-2">
                          <Badge variant={statusMeta.variant}>
                            {statusMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden py-2 text-end text-xs text-muted-foreground sm:table-cell">
                          {tranche.fmvAtVest !== undefined ? (
                            <Num>
                              {formatCurrency(
                                tranche.fmvAtVest,
                                tranche.currency ?? 'USD',
                              )}
                            </Num>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="py-2 text-end text-xs text-muted-foreground">
                          <Num>
                            {formatShortDate(tranche.section102ReleaseDate)}
                          </Num>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardFooter>
      )}
    </Card>
  )
}

function EquitySkeleton() {
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </>
  )
}
