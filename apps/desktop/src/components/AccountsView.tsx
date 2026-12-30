import { Link } from '@tanstack/react-router'
import { isCardAccount, normalizeProviderCurrency } from '@famfin/shared'
import { Landmark } from 'lucide-react'
import { Disclosure } from './Disclosure'
import { ManualAssetsSection } from './ManualAssetsSection'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty'
import { Skeleton } from './ui/skeleton'
import {
  formatCurrency,
  formatShortDate,
  formatTimestamp,
  formatProvider,
  formatAccountShort,
  formatWholeCurrency,
} from '~/lib/format'
import { useAccounts } from '~/lib/trpc'
import type { AccountSummaryDto } from '@famfin/backend'

export function AccountsView({
  onSelectAccount,
}: {
  onSelectAccount: (key: string) => void
}) {
  const { data: accounts, isError } = useAccounts()
  if (isError) return <p role="alert">טעינת החשבונות נכשלה</p>
  if (!accounts) return <Skeleton className="h-44" />
  if (!accounts.length)
    return (
      <div className="flex flex-col gap-6">
        <Card>
          <CardContent>
            <Empty className="py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Landmark />
                </EmptyMedia>
                <EmptyTitle>עוד אין חשבונות מחוברים</EmptyTitle>
                <EmptyDescription>
                  חברו בנק או כרטיס אשראי כדי לראות יתרות, חיובים פתוחים וכיסוי
                  תאריכים.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button nativeButton={false} render={<Link to="/sources" />}>
                  להגדרת מקורות נתונים
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
        <ManualAssetsSection />
      </div>
    )
  const banks = accounts.filter((a) => !isCardAccount(a))
  const cards = accounts.filter((a) => isCardAccount(a))
  const inactive = cards.filter((a) => a.balance === 0)
  function row(a: AccountSummaryDto) {
    const title =
      formatProvider(a.provider) + ' ' + formatAccountShort(a.accountNumber)
    return (
      <div key={a.id} className="py-2">
        <Button
          variant="ghost"
          className="-mx-2 flex h-auto w-[calc(100%+1rem)] flex-wrap justify-between gap-2 px-2 py-1.5 text-start whitespace-normal"
          onClick={() => onSelectAccount(a.provider + ':' + a.accountNumber)}
        >
          <span>
            {formatProvider(a.provider)}{' '}
            <bdi dir="ltr">{formatAccountShort(a.accountNumber)}</bdi>
          </span>
          {a.balance === undefined ? (
            <span className="text-muted-foreground">חסרה יתרה</span>
          ) : (
            <bdi dir="ltr">
              {formatCurrency(a.balance, normalizeProviderCurrency(a.currency))}
            </bdi>
          )}
        </Button>
        <Disclosure
          compact
          title={
            <span className="text-xs">
              פרטים<span className="sr-only"> {title}</span>
            </span>
          }
        >
          <bdi>{a.accountNumber}</bdi>
          <span>סנכרון אחרון · {formatTimestamp(a.lastSuccessfulSyncAt)}</span>
          <span>
            כיסוי{' '}
            <bdi>
              {formatShortDate(a.earliestCoveredDate)} –{' '}
              {formatShortDate(a.latestCoveredDate)}
            </bdi>
          </span>
        </Disclosure>
      </div>
    )
  }
  function group(
    label: string,
    items: AccountSummaryDto[],
    cardsGroup = false,
  ) {
    if (!items.length) return null
    const sums = new Map<string, number>()
    for (const a of items) {
      if (a.balance === undefined) continue
      const currency = normalizeProviderCurrency(a.currency)
      sums.set(currency, (sums.get(currency) ?? 0) + a.balance)
    }
    return (
      <section className="rounded-xl border bg-card px-5">
        <div className="flex flex-wrap justify-between gap-3 border-b py-4 font-semibold">
          <h2>{label}</h2>
          <span className="flex flex-wrap gap-3">
            {items.some((a) => a.balance === undefined) && <small>חלקי</small>}
            {[...sums].map(([currency, amount]) => (
              <bdi key={currency} dir="ltr">
                {formatWholeCurrency(amount, currency)}
              </bdi>
            ))}
          </span>
        </div>
        <div className="divide-y">
          {items.filter((a) => !cardsGroup || a.balance !== 0).map(row)}
        </div>
        {cardsGroup && inactive.length > 0 && (
          <Disclosure
            compact
            title={'כרטיסים ללא חיוב (' + inactive.length + ')'}
          >
            {inactive.map(row)}
          </Disclosure>
        )}
      </section>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      {group('חשבונות בנק', banks)}
      {group('חיובי אשראי פתוחים', cards, true)}
      <ManualAssetsSection />
    </div>
  )
}
