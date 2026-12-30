import { Link } from '@tanstack/react-router'
import { ArrowRight, History, RefreshCw } from 'lucide-react'
import { CredentialsForm } from '~/components/CredentialsForm'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '~/components/ui/empty'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import { formatCoverage, formatRelativeTime } from '~/lib/format'
import { useConnectionStates, useProviderStates } from '~/lib/hooks'
import { ConnectionPage } from '~/routes/ConnectionPage'

interface ProviderPageProps {
  providerId: string
}

export function ProviderPage({ providerId }: ProviderPageProps) {
  const { active, isRunning, triggerSync } = useSyncActivity()
  const { connections, isLoading: connectionsLoading } = useConnectionStates()
  const { states, isLoading: providersLoading } = useProviderStates()

  const matchingConnection = connections.find(
    (c) => c.provider.id === providerId,
  )
  if (!connectionsLoading && matchingConnection) {
    return <ConnectionPage connectionId={matchingConnection.connection.id} />
  }

  const isLoading = connectionsLoading || providersLoading
  const item = states.find((state) => state.provider.id === providerId)

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-48 rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (!item) {
    return (
      <Card>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>הספק המבוקש לא נמצא</EmptyTitle>
            <EmptyDescription>
              לא נמצא בנק או כרטיס אשראי תואם במערכת.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link to="/sources" />}
            >
              <ArrowRight data-icon="inline-start" />
              חזרה למקורות וסנכרון
            </Button>
          </EmptyContent>
        </Empty>
      </Card>
    )
  }

  const isThisRunning = active?.provider === item.provider.id
  const coverage = formatCoverage(
    item.plan?.earliestCoveredDate,
    item.plan?.latestCoveredDate,
  )
  const subtitle = item.plan?.lastSuccessfulSyncAt
    ? [
        `סונכרן ${formatRelativeTime(item.plan.lastSuccessfulSyncAt)}`,
        coverage ? `טווח ${coverage}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'פרטי התחברות מקומיים ואפשרויות סנכרון.'

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          nativeButton={false}
          render={<Link to="/sources" />}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה למקורות וסנכרון
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ProviderIcon provider={item.provider.id} size="lg" />
            <div className="flex flex-col gap-0.5">
              <h1 className="text-xl font-semibold tracking-tight">
                {item.displayName}
              </h1>
              <p className="text-sm text-muted-foreground">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={!item.canSync || isRunning}
              onClick={() =>
                triggerSync({ provider: item.provider.id, mode: 'auto' })
              }
            >
              {isThisRunning && active?.mode === 'auto' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              סנכרון
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!item.canSync || isRunning}
              onClick={() =>
                triggerSync({ provider: item.provider.id, mode: 'backfill' })
              }
            >
              {isThisRunning && active?.mode === 'backfill' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : (
                <History data-icon="inline-start" />
              )}
              ייבוא היסטורי
            </Button>
          </div>
        </div>
      </div>

      <CredentialsForm
        provider={item.provider}
        hasCredentials={item.hasCredentials}
      />
    </div>
  )
}
