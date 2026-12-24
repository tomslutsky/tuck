import { Link } from '@tanstack/react-router'
import {
  CalendarRange,
  FlaskConical,
  History,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings2,
  Sparkles,
} from 'lucide-react'
import type {
  ProviderDescriptor,
  SyncPlanProviderStatus,
} from '@famfin/collector'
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
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  formatIsoDate,
  formatTimestamp,
  getProviderDisplayName,
  getSyncKindLabel,
} from '~/lib/format'

interface ProviderCardProps {
  provider: ProviderDescriptor
  plan?: SyncPlanProviderStatus
  hasCredentials: boolean
  isConnected: boolean
  featured?: boolean
}

export function ProviderCard({
  provider,
  plan,
  hasCredentials,
  isConnected,
  featured = false,
}: ProviderCardProps) {
  const { activeProvider, activeMode, isRunning, triggerSync, getManualLogin } =
    useSyncActivity()

  const isThisRunning = isRunning && activeProvider === provider.id
  const manualLoginEnabled = getManualLogin(provider.id)
  const displayName = getProviderDisplayName(provider.id, provider.name)

  const canRunLiveSync =
    isConnected && (hasCredentials || manualLoginEnabled) && !isRunning

  return (
    <Card
      className={
        featured
          ? 'ring-primary/30 bg-gradient-to-b from-primary/[0.03] to-card'
          : undefined
      }
    >
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2">
            {displayName}
            {featured && (
              <Badge variant="default">
                <Sparkles className="size-3" aria-hidden />
                ראשי
              </Badge>
            )}
          </CardTitle>
          {hasCredentials ? (
            <Badge variant="teal">
              <KeyRound className="size-3" aria-hidden />
              פרטים שמורים
            </Badge>
          ) : manualLoginEnabled ? (
            <Badge variant="secondary">התחברות ידנית</Badge>
          ) : (
            <Badge variant="outline">ללא פרטי התחברות</Badge>
          )}
        </div>
        <CardDescription>
          {plan
            ? `סנכרון אחרון: ${formatTimestamp(plan.lastSuccessfulSyncAt)}`
            : isConnected
              ? 'לא נמצאו סנכרונים קודמים לספק זה'
              : 'הגדירו חיבור ל־FamFin כדי למשוך תכנית סנכרון'}
        </CardDescription>
        <CardAction>
          <Link
            to="/providers/$providerId"
            params={{ providerId: provider.id }}
          >
            <Button variant="ghost" size="sm">
              <Settings2 data-icon="inline-start" />
              הגדרות התחברות
            </Button>
          </Link>
        </CardAction>
      </CardHeader>

      <CardContent>
        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-border/70 bg-muted/35 p-3 text-xs sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <CalendarRange
              className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <div>
              <div className="text-muted-foreground">טווח תאריכים מכוסה</div>
              <div className="mt-0.5 font-medium text-foreground">
                {plan?.earliestCoveredDate && plan?.latestCoveredDate
                  ? `${formatIsoDate(plan.earliestCoveredDate)} – ${formatIsoDate(plan.latestCoveredDate)}`
                  : 'עדיין לא נאספו נתונים'}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <RefreshCw
              className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <div>
              <div className="text-muted-foreground">מצב מומלץ</div>
              <div className="mt-0.5 font-medium text-foreground">
                {plan ? (
                  <>
                    {getSyncKindLabel(plan.recommendedSync.kind)} · מ־
                    {formatIsoDate(plan.recommendedSync.startDate)}
                  </>
                ) : (
                  'ייבוא היסטורי ראשוני'
                )}
              </div>
            </div>
          </div>
        </div>
      </CardContent>

      <CardFooter className="flex-wrap justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={!canRunLiveSync}
            title={
              !isConnected
                ? 'יש להגדיר חיבור ל־FamFin תחילה'
                : !hasCredentials && !manualLoginEnabled
                  ? 'שמרו פרטי התחברות או הפעילו התחברות ידנית בהגדרות הספק'
                  : undefined
            }
            onClick={() =>
              triggerSync({ provider: provider.id, mode: 'auto' })
            }
          >
            {isThisRunning && activeMode === 'auto' ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            סנכרון
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={!canRunLiveSync}
            onClick={() =>
              triggerSync({ provider: provider.id, mode: 'backfill' })
            }
          >
            {isThisRunning && activeMode === 'backfill' ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <History data-icon="inline-start" />
            )}
            ייבוא היסטורי
          </Button>

          <Button
            size="sm"
            variant="secondary"
            disabled={isRunning}
            onClick={() =>
              triggerSync({
                provider: provider.id,
                mode: 'fixture',
                dryRun: true,
              })
            }
          >
            {isThisRunning && activeMode === 'fixture' ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <FlaskConical data-icon="inline-start" />
            )}
            בדיקת דמה
          </Button>
        </div>
      </CardFooter>
    </Card>
  )
}
