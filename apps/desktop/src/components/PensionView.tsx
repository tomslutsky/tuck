import { Disclosure } from './Disclosure'
import {
  formatCurrency,
  formatShortDate,
  formatWholeCurrency,
} from '~/lib/format'
import { useMemo, useState } from 'react'
import { FileUp, Shield } from 'lucide-react'
import { MaslekaImportSheet } from '~/components/investments/MaslekaImportSheet'
import { InvestmentToolbar, Num, Stat } from '~/components/investments/shared'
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

export function PensionView() {
  const { data: overview } = usePensionOverview()
  const [importOpen, setImportOpen] = useState(false)

  const nextLiquidity = useMemo(() => {
    if (!overview) return null
    const locked = overview.accounts
      .filter((a) => a.wealthBucket === 'locked_medium_term' && a.liquidityDate)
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
      {Boolean(overview?.accounts.length) && (
        <InvestmentToolbar
          importLabel="ייבוא מהמסלקה"
          onImport={() => setImportOpen(true)}
          context={
            overview?.asOfDate && (
              <span className="text-sm text-muted-foreground">
                נכון ל־<Num>{formatShortDate(overview.asOfDate)}</Num>
              </span>
            )
          }
        />
      )}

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
                <EmptyTitle>עוד אין נתוני פנסיה וגמל</EmptyTitle>
                <EmptyDescription>
                  ייבאו קובץ מהמסלקה הפנסיונית כדי לראות קרנות פנסיה, השתלמות
                  ומועדי נזילות.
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
          <section className="flex flex-wrap items-start gap-x-10 gap-y-5 rounded-xl border bg-card p-5">
            <Stat
              label="נזיל"
              size="lg"
              value={formatWholeCurrency(overview.totals.accessible)}
            />
            <Stat
              label="חסום"
              value={formatWholeCurrency(overview.totals.lockedMediumTerm)}
              hint={
                nextLiquidity && (
                  <>נזילות קרובה {formatShortDate(nextLiquidity)}</>
                )
              }
            />
            <Stat
              label="לפרישה"
              value={formatWholeCurrency(overview.totals.retirement)}
            />
          </section>

          {mediumTermAccounts.length > 0 && (
            <PensionAccountsCard
              title="קרנות השתלמות וגמל להשקעה"
              accounts={mediumTermAccounts}
            />
          )}

          {retirementAccounts.length > 0 && (
            <PensionAccountsCard
              title="קרנות פנסיה וגמל לפרישה"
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
  accounts,
}: {
  title: string
  accounts: Array<PensionAccountDto>
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      <div className="divide-y rounded-xl border bg-card px-4">
        {accounts.map((a) => (
          <div key={a.id} className="py-2">
            <Disclosure
              title={
                <span className="grid grid-cols-[minmax(0,1fr)_minmax(6rem,max-content)] items-start gap-3">
                  <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                    {a.planName}
                    <span className="text-xs font-normal text-muted-foreground">
                      {a.providerName} {a.status === 'inactive' && ' (לא פעיל)'}
                    </span>
                  </span>
                  <span className="flex flex-col items-start gap-1 whitespace-nowrap">
                    <bdi dir="ltr" className="tabular-nums">
                      {formatWholeCurrency(a.balance, a.currency)}
                    </bdi>
                    {a.wealthBucket !== 'retirement' && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {a.wealthBucket === 'accessible'
                          ? 'נזיל'
                          : a.liquidityDate
                            ? 'נזיל מ־' + formatShortDate(a.liquidityDate)
                            : 'חסום'}
                      </span>
                    )}
                  </span>
                </span>
              }
            >
              <div className="flex flex-wrap gap-3 text-muted-foreground">
                <span>
                  {PRODUCT_TYPE_LABELS[a.productType]}{' '}
                  <bdi>{a.policyNumber}</bdi>
                </span>
                <Num>{formatCurrency(a.balance, a.currency)}</Num>
              </div>
              {a.feeAccumulationPct !== undefined && (
                <p>דמי ניהול מצבירה {a.feeAccumulationPct}%</p>
              )}
              {a.feeDepositPct !== undefined && (
                <p>דמי ניהול מהפקדה {a.feeDepositPct}%</p>
              )}
              {a.ytdReturnPct !== undefined && (
                <p>
                  תשואה מתחילת השנה <Num>{a.ytdReturnPct}%</Num>
                </p>
              )}
              {a.tracks.map((track, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-2">
                  {track.name}
                  <Num>{formatCurrency(track.balance, a.currency)}</Num>
                </div>
              ))}
            </Disclosure>
          </div>
        ))}
      </div>
    </section>
  )
}
