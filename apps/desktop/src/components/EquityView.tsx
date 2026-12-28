import { Disclosure } from './Disclosure'
import { useMemo, useState } from 'react'
import { Award, FileUp, Plus } from 'lucide-react'
import { EquityGrantSheet } from '~/components/EquityGrantSheet'
import { ImportExportSheet } from '~/components/investments/ImportExportSheet'
import {
  EQUITY_PROVIDER_LABELS,
  InvestmentToolbar,
  GRANT_TYPE_LABELS,
  Num,
  Stat,
  TRANCHE_STATUS_META,
} from '~/components/investments/shared'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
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
import {
  formatCurrency,
  formatShares,
  formatShortDate,
  formatWholeCurrency,
  todayIso,
} from '~/lib/format'
import { useNetWealthBreakdown, usePortfolioOverview } from '~/lib/trpc'
import type { EquityGrantTaxDto } from '@famfin/backend'
import type { EditableEquityGrant } from '~/components/EquityGrantSheet'
import type { OverviewGrant } from '~/components/investments/shared'

const TABLE_EDGE_PADDING =
  '[&_td:first-child]:ps-4 [&_td:last-child]:pe-4 [&_th:first-child]:ps-4 [&_th:last-child]:pe-4'

function toEditableGrant(grant: OverviewGrant) {
  return {
    id: grant.id,
    provider: grant.provider,
    grantId: grant.grantId,
    employerSymbol: grant.employerSymbol,
    grantType: grant.grantType,
    grantDate: grant.grantDate,
    totalShares: grant.totalShares,
    vestedShares: grant.vestedShares,
    unvestedShares: grant.unvestedShares,
    soldShares: grant.soldShares,
    grantPrice: grant.grantPrice,
    grantPriceCurrency: grant.grantPriceCurrency,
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
  const { data: overview } = usePortfolioOverview()
  const { data: netWealth } = useNetWealthBreakdown()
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
      {Boolean(equityMetrics?.grants.length) && (
        <InvestmentToolbar
          importLabel="ייבוא מ־Schwab"
          onImport={() => setImportOpen(true)}
        >
          <Button variant="outline" size="sm" onClick={handleOpenNewGrant}>
            <Plus data-icon="inline-start" />
            הוספת מענק
          </Button>
        </InvestmentToolbar>
      )}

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
                  ייבאו קובץ מענקים מ־Schwab או הזינו מענק ידנית כדי לעקוב אחרי
                  הבשלות ושחרור 102.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                <Button onClick={() => setImportOpen(true)}>
                  <FileUp data-icon="inline-start" />
                  ייבוא מ־Schwab
                </Button>
                <Button variant="outline" onClick={handleOpenNewGrant}>
                  <Plus data-icon="inline-start" />
                  הוספת מענק
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <>
          <section className="flex flex-wrap items-start gap-x-10 gap-y-5 rounded-xl border bg-card p-5">
            <Stat
              size="lg"
              label="הבשילו וטרם נמכרו"
              value={formatShares(equityMetrics.vestedUnsold)}
              hint={
                equityMetrics.next102Release && (
                  <>
                    שחרור 102 קרוב{' '}
                    {formatShortDate(equityMetrics.next102Release)}
                  </>
                )
              }
            />
            <Stat
              label="טרם הבשילו"
              size="lg"
              value={formatShares(equityMetrics.unvested)}
            />
            {netWealth && netWealth.equity.totalVestedGrossIls > 0 && (
              <Stat
                size="lg"
                label="שווי מניות שהבשילו (נטו משוער)"
                value={formatWholeCurrency(netWealth.equity.totalVestedNetIls)}
                hint={
                  <>
                    ברוטו{' '}
                    <bdi dir="ltr">
                      {formatWholeCurrency(netWealth.equity.totalVestedGrossIls)}
                    </bdi>
                    {netWealth.equity.vestedLocked102GrossIls > 0 && (
                      <>
                        {' · '}
                        מכירה מוקדמת:{' '}
                        <bdi dir="ltr">
                          {formatWholeCurrency(
                            netWealth.equity.vestedReleasedNetIls +
                              netWealth.equity.vestedLocked102EarlySaleNetIls,
                          )}
                        </bdi>
                      </>
                    )}
                  </>
                }
              />
            )}
            {equityMetrics.nextVest && (
              <Stat
                label="ההבשלה הבאה"
                value={formatShortDate(equityMetrics.nextVest.vestDate)}
                hint={
                  <bdi>
                    {formatShares(equityMetrics.nextVest.shares)}{' '}
                    {equityMetrics.nextVest.employerSymbol}
                  </bdi>
                }
              />
            )}
          </section>
          {/* Grants list */}
          <div className="divide-y rounded-xl border bg-card px-4">
            {equityMetrics.grants.map((grant) => (
              <GrantCard
                key={grant.id}
                grant={grant}
                taxInfo={netWealth?.equity.grants.find((g) => g.id === grant.id)}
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
  taxInfo,
  today,
  onEdit,
}: {
  grant: OverviewGrant
  taxInfo?: EquityGrantTaxDto
  today: string
  onEdit: () => void
}) {
  const is102Released = Boolean(
    grant.section102LockupDate && grant.section102LockupDate <= today,
  )

  const sortedTranches = useMemo(
    () =>
      [...grant.tranches].sort((a, b) => a.vestDate.localeCompare(b.vestDate)),
    [grant.tranches],
  )

  const next = sortedTranches.find(
    (t) => t.status === 'unvested' && t.vestDate >= today,
  )
  return (
    <div className="py-2">
      <Disclosure
        title={
          <span className="grid items-center gap-2 @xl/page:grid-cols-3">
            <span>
              <bdi>
                {grant.employerSymbol} {GRANT_TYPE_LABELS[grant.grantType]}
              </bdi>{' '}
              <small>{formatShortDate(grant.grantDate)}</small>
            </span>
            <span>
              {formatShares(Math.max(0, grant.vestedShares - grant.soldShares))}{' '}
              מוחזקות{' '}
              {grant.section102LockupDate && !is102Released && (
                <Badge variant="outline">
                  חסום עד {formatShortDate(grant.section102LockupDate)}
                </Badge>
              )}
            </span>
            {next && <span>הבשלה ב־{formatShortDate(next.vestDate)}</span>}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-4">
          <bdi>
            {EQUITY_PROVIDER_LABELS[grant.provider]} {grant.grantId}
          </bdi>
          <span>הוענקו {formatShares(grant.totalShares)}</span>
          <span>טרם הבשילו {formatShares(grant.unvestedShares)}</span>
          <span>נמכרו {formatShares(grant.soldShares)}</span>
          <Button size="sm" variant="outline" onClick={onEdit}>
            עריכה
          </Button>
        </div>
        {grant.trusteeName && <p>נאמן {grant.trusteeName}</p>}
        <p>
          שחרור 102{' '}
          {grant.section102LockupDate
            ? formatShortDate(grant.section102LockupDate)
            : 'לא ידוע'}
          {grant.grantPrice !== undefined && (
            <>
              {' · '}מחיר הענקה{' '}
              <Num>
                {formatCurrency(
                  grant.grantPrice,
                  grant.grantPriceCurrency ?? 'USD',
                )}
              </Num>
            </>
          )}
        </p>
        {taxInfo && taxInfo.grossIls !== null && (
          <p className="text-xs text-muted-foreground">
            שווי נוכחי ברוטו{' '}
            <Num>{formatWholeCurrency(taxInfo.grossIls)}</Num>
            {taxInfo.netIls !== null && (
              <>
                {' · '}נטו משוער (אחרי 102){' '}
                <Num className="font-medium text-foreground">
                  {formatWholeCurrency(taxInfo.netIls)}
                </Num>
              </>
            )}
            {taxInfo.earlySaleNetIls !== null && (
              <>
                {' · '}במכירה מוקדמת{' '}
                <Num>{formatWholeCurrency(taxInfo.earlySaleNetIls)}</Num>
              </>
            )}
          </p>
        )}
        {grant.notes && <p>{grant.notes}</p>}
        {sortedTranches.length > 0 && (
          <Table className={TABLE_EDGE_PADDING}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>תאריך הבשלה</TableHead>
                <TableHead className="text-end">מניות</TableHead>
                <TableHead>סטטוס</TableHead>
                <TableHead className="text-end">
                  שווי בהבשלה (לפני מס)
                </TableHead>
                <TableHead className="text-end">שחרור 102</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedTranches.map((tranche) => {
                const statusMeta = TRANCHE_STATUS_META[tranche.status]
                return (
                  <TableRow key={tranche.id}>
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
                    <TableCell className="py-2 text-end text-xs text-muted-foreground">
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
        )}
      </Disclosure>
    </div>
  )
}

function EquitySkeleton() {
  return (
    <>
      <div className="grid gap-4 @lg/page:grid-cols-2">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </>
  )
}
