import { Link } from '@tanstack/react-router'
import { AlertTriangle, CreditCard } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import { formatWholeCurrency } from '~/lib/format'
import { useCardDiscrepancies } from '~/lib/trpc'

export function CardDiscrepancyAlert({ month }: { month?: string } = {}) {
  const { data } = useCardDiscrepancies(month)

  if (!data?.hasDiscrepancy) return null

  const issuerSummaries = data.missingIssuers.filter((item) => item.gapIls > 0)

  return (
    <Alert className="rounded-xl border-amber-500/40 bg-amber-500/10 px-4 py-3.5 text-foreground dark:bg-amber-500/12">
      <AlertTriangle
        aria-hidden
        className="size-4 text-amber-600 dark:text-amber-400"
      />
      <div className="col-start-2 flex flex-col gap-3 @2xl/page:flex-row @2xl/page:items-center @2xl/page:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <AlertTitle className="text-sm font-semibold">
            פער בין חיובי האשראי בבנק לפירוט הכרטיסים
          </AlertTitle>
          <AlertDescription className="text-xs/relaxed text-foreground/80">
            <span>
              בחשבון הבנק נרשמו חיובי אשראי בסך{' '}
              <bdi dir="ltr" className="font-medium tabular-nums">
                {formatWholeCurrency(data.bankCardDebitsIls)}
              </bdi>{' '}
              ({data.windowLabel}), בעוד הכרטיסים המחוברים מסבירים{' '}
              <bdi dir="ltr" className="font-medium tabular-nums">
                {formatWholeCurrency(data.knownCardSpendIls)}
              </bdi>{' '}
              — פער לא מוסבר של{' '}
              <bdi dir="ltr" className="font-semibold tabular-nums">
                {formatWholeCurrency(data.unmatchedGapIls)}
              </bdi>
              . זה קורה לרוב כשכרטיס של בן/בת זוג או כרטיס נוסף עדיין לא מחובר.
            </span>
            {issuerSummaries.length > 0 && (
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                {issuerSummaries.map((item) => (
                  <span key={item.issuer}>
                    {item.issuerLabel}: פער של{' '}
                    <bdi dir="ltr" className="font-medium tabular-nums">
                      {formatWholeCurrency(item.gapIls)}
                    </bdi>
                    {item.issuer !== 'unknown' &&
                      item.connectedCardAccountCount === 0 &&
                      ' (לא מחובר)'}
                  </span>
                ))}
              </span>
            )}
          </AlertDescription>
        </div>
        <div className="shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="border-amber-500/40 bg-background/80 hover:bg-background"
            nativeButton={false}
            render={<Link to="/sources" />}
          >
            <CreditCard data-icon="inline-start" />
            חיבור כרטיס נוסף
          </Button>
        </div>
      </div>
    </Alert>
  )
}
