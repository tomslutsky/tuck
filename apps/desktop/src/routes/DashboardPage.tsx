import { Fragment, useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CircleAlert,
  History,
  MoreHorizontal,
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
import { formatRelativeTime, getStageLabel } from '~/lib/format'
import { useConnectionStates } from '~/lib/hooks'
import { FEATURED_PROVIDER } from '~/lib/providers'
import type { ConnectionState } from '~/lib/providers'

export function DashboardPage({
  pickerOpen,
  setPickerOpen,
}: {
  pickerOpen: boolean
  setPickerOpen: (value: boolean) => void
}) {
  const {
    connections,
    providers,
    providersQuery,
    syncPlanQuery,
    isLoading,
  } = useConnectionStates()

  const sortedConnections = useMemo(
    () =>
      [...connections].sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
        if (a.provider.id === FEATURED_PROVIDER && b.provider.id !== FEATURED_PROVIDER) {
          return -1
        }
        if (b.provider.id === FEATURED_PROVIDER && a.provider.id !== FEATURED_PROVIDER) {
          return 1
        }
        const aSync = a.plan?.lastSuccessfulSyncAt ?? a.connection.lastSyncAt ?? 0
        const bSync = b.plan?.lastSuccessfulSyncAt ?? b.connection.lastSyncAt ?? 0
        if (aSync !== bSync) return bSync - aSync
        return a.connection.createdAt - b.connection.createdAt
      }),
    [connections],
  )

  return (
    <div className="flex flex-col gap-6">
      {syncPlanQuery.isError && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertTitle>לא ניתן לטעון את מצב הסנכרון</AlertTitle>
          <AlertDescription>
            {syncPlanQuery.error instanceof Error
              ? syncPlanQuery.error.message
              : 'בדקו את החיבור ל־Tuck בהגדרות ונסו שוב.'}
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
      ) : sortedConnections.length === 0 ? null : (
        <Card className="py-1">
          <ItemGroup className="gap-0">
            {sortedConnections.map((item, index) => (
              <Fragment key={item.connection.id}>
                {index > 0 && <ItemSeparator className="my-0" />}
                <ConnectionRow item={item} />
              </Fragment>
            ))}
          </ItemGroup>
        </Card>
      )}

      <AddProviderDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        providers={providers}
        existingConnections={connections}
      />
    </div>
  )
}

function ConnectionRow({ item }: { item: ConnectionState }) {
  const { active, isRunning, triggerSync } = useSyncActivity()
  const isThisRunning =
    active?.connectionId === item.connection.id ||
    (!active?.connectionId && active?.provider === item.provider.id)
  const lastSyncAt =
    item.plan?.lastSuccessfulSyncAt ?? item.connection.lastSyncAt

  const statusLine = isThisRunning
    ? active.stage
      ? getStageLabel(active.stage, { fixture: active.mode === 'fixture' })
      : 'מתחיל סנכרון…'
    : !item.enabled
      ? 'החיבור מושבת ולא משתתף בסנכרון אוטומטי'
      : item.connection.lastSyncStatus === 'error'
        ? 'הסנכרון האחרון נכשל'
        : lastSyncAt
          ? `סונכרן ${formatRelativeTime(lastSyncAt)}`
          : item.canSync
            ? 'מוכן לסנכרון ראשון'
            : 'נדרשים פרטי התחברות כדי לסנכרן'

  return (
    <Item className="flex-wrap rounded-none px-4 py-3.5">
      <ProviderIcon provider={item.provider.id} />

      <ItemContent>
        <ItemTitle>
          <span>{item.displayName}</span>
          {!item.enabled && <Badge variant="secondary">מושבת</Badge>}
          {item.enabled && !item.hasCredentials && item.manualLogin && (
            <Badge variant="secondary">התחברות ידנית</Badge>
          )}
          {item.enabled && !item.hasCredentials && !item.manualLogin && (
            <Badge variant="warning">ללא פרטי התחברות</Badge>
          )}
          {item.enabled && item.connection.lastSyncStatus === 'error' && (
            <Badge variant="destructive">שגיאה</Badge>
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
              triggerSync({
                provider: item.provider.id,
                connectionId: item.connection.id,
                displayLabel: item.displayName,
                manualLogin: item.manualLogin,
                mode: 'auto',
              })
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
                to="/connections/$connectionId"
                params={{ connectionId: item.connection.id }}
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
                  triggerSync({
                    provider: item.provider.id,
                    connectionId: item.connection.id,
                    displayLabel: item.displayName,
                    manualLogin: item.manualLogin,
                    mode: 'backfill',
                  })
                }
              >
                <History aria-hidden />
                ייבוא היסטורי
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    to="/connections/$connectionId"
                    params={{ connectionId: item.connection.id }}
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
