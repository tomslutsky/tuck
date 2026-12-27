import { Fragment, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CircleAlert,
  History,
  Landmark,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-react'
import { AddProviderDialog } from '~/components/AddProviderDialog'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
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
  ItemSeparator,
  ItemTitle,
} from '~/components/ui/item'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  formatCoverage,
  formatRelativeTime,
  getStageLabel,
} from '~/lib/format'
import { useProviderStates } from '~/lib/hooks'
import { FEATURED_PROVIDER  } from '~/lib/providers'
import type {ProviderState} from '~/lib/providers';

export function DashboardPage() {
  const [pickerOpen, setPickerOpen] = useState(false)
  const { states, providersQuery, syncPlanQuery, isLoading } =
    useProviderStates()

  const activeProviders = useMemo(
    () =>
      states
        .filter((item) => item.isActive)
        .sort((a, b) => {
          if (a.provider.id === FEATURED_PROVIDER) return -1
          if (b.provider.id === FEATURED_PROVIDER) return 1
          return (
            (b.plan?.lastSuccessfulSyncAt ?? 0) -
            (a.plan?.lastSuccessfulSyncAt ?? 0)
          )
        }),
    [states],
  )

  const featuredProvider = useMemo(
    () => states.find((item) => item.provider.id === FEATURED_PROVIDER) ?? null,
    [states],
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight">
            בנקים וכרטיסי אשראי
          </h1>
          <p className="text-sm text-muted-foreground">
            סנכרון מקומי ומאובטח של חשבונות הבנק והאשראי אל FamFin.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setPickerOpen(true)}
          disabled={providersQuery.isLoading}
        >
          <Plus data-icon="inline-start" />
          הוספת בנק או כרטיס
        </Button>
      </div>

      {syncPlanQuery.isError && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>לא ניתן לטעון את מצב הסנכרון</AlertTitle>
          <AlertDescription>
            {syncPlanQuery.error instanceof Error
              ? syncPlanQuery.error.message
              : 'בדקו את החיבור ל־FamFin בהגדרות ונסו שוב.'}
          </AlertDescription>
        </Alert>
      )}

      {providersQuery.isError && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>טעינת רשימת הבנקים נכשלה</AlertTitle>
          <AlertDescription>
            {providersQuery.error instanceof Error
              ? providersQuery.error.message
              : 'אירעה שגיאה לא צפויה.'}
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <Card className="p-4">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-14 w-full rounded-lg" />
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        </Card>
      ) : activeProviders.length === 0 ? (
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Landmark />
              </EmptyMedia>
              <EmptyTitle>עדיין לא הוגדרו חשבונות לסנכרון</EmptyTitle>
              <EmptyDescription>
                הוסיפו את הבנק או כרטיס האשראי הראשון שלכם. פרטי ההתחברות
                נשמרים בצורה מוצפנת במחשב בלבד.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row flex-wrap justify-center">
              {featuredProvider && (
                <Button
                  nativeButton={false}
                  render={
                    <Link
                      to="/providers/$providerId"
                      params={{ providerId: featuredProvider.provider.id }}
                    />
                  }
                >
                  <Plus data-icon="inline-start" />
                  חיבור {featuredProvider.displayName}
                </Button>
              )}
              <Button
                variant={featuredProvider ? 'outline' : 'default'}
                onClick={() => setPickerOpen(true)}
              >
                בחירת בנק או כרטיס אחר
              </Button>
            </EmptyContent>
          </Empty>
        </Card>
      ) : (
        <Card className="py-1">
          <ItemGroup className="gap-0">
            {activeProviders.map((item, index) => (
              <Fragment key={item.provider.id}>
                {index > 0 && <ItemSeparator className="my-0" />}
                <ProviderRow item={item} />
              </Fragment>
            ))}
          </ItemGroup>
        </Card>
      )}

      <AddProviderDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        providers={states}
      />
    </div>
  )
}

function ProviderRow({ item }: { item: ProviderState }) {
  const { active, isRunning, triggerSync } = useSyncActivity()
  const isThisRunning = active?.provider === item.provider.id
  const coverage = formatCoverage(
    item.plan?.earliestCoveredDate,
    item.plan?.latestCoveredDate,
  )

  const statusLine = isThisRunning
    ? active.stage
      ? getStageLabel(active.stage, { fixture: active.mode === 'fixture' })
      : 'מתחיל סנכרון…'
    : item.plan?.lastSuccessfulSyncAt
      ? [
          `סונכרן ${formatRelativeTime(item.plan.lastSuccessfulSyncAt)}`,
          coverage ? `טווח ${coverage}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : item.canSync
        ? 'מוכן לסנכרון ראשון'
        : 'נדרשים פרטי התחברות כדי לסנכרן'

  return (
    <Item className="rounded-none px-4 py-3.5">
      <ProviderIcon provider={item.provider.id} />

      <ItemContent>
        <ItemTitle>
          <span>{item.displayName}</span>
          {!item.hasCredentials && item.manualLogin && (
            <Badge variant="secondary">התחברות ידנית</Badge>
          )}
          {!item.hasCredentials && !item.manualLogin && (
            <Badge variant="warning">ללא פרטי התחברות</Badge>
          )}
        </ItemTitle>
        <ItemDescription>{statusLine}</ItemDescription>
      </ItemContent>

      <ItemActions>
        {item.canSync ? (
          <Button
            size="sm"
            disabled={isRunning}
            onClick={() =>
              triggerSync({ provider: item.provider.id, mode: 'auto' })
            }
          >
            {isThisRunning ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            {isThisRunning ? 'מסנכרן…' : 'סנכרון'}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={
              <Link
                to="/providers/$providerId"
                params={{ providerId: item.provider.id }}
              />
            }
          >
            הגדרה
          </Button>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`פעולות נוספות עבור ${item.displayName}`}
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={!item.canSync || isRunning}
                onClick={() =>
                  triggerSync({ provider: item.provider.id, mode: 'backfill' })
                }
              >
                <History aria-hidden />
                ייבוא היסטורי
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    to="/providers/$providerId"
                    params={{ providerId: item.provider.id }}
                  />
                }
              >
                <Settings2 aria-hidden />
                הגדרות ופרטי התחברות
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </ItemActions>
    </Item>
  )
}
