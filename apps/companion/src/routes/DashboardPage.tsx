import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  KeyRound,
  RefreshCw,
} from 'lucide-react'
import type { SyncPlanProviderStatus } from '@famfin/collector'
import { ProviderCard } from '~/components/ProviderCard'
import { SyncActivityPanel } from '~/components/SyncActivityPanel'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
  providersQueryOptions,
  syncPlanQueryOptions,
} from '~/lib/collectorClient'

export function DashboardPage() {
  const bridgeAvailable = isElectronBridgeAvailable()
  const [showAllProviders, setShowAllProviders] = useState(false)

  const providersQuery = useQuery({
    ...providersQueryOptions(),
    enabled: bridgeAvailable,
  })

  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })

  const isConnected = Boolean(
    configQuery.data?.hasIngestToken && configQuery.data?.ingestUrl,
  )

  const syncPlanQuery = useQuery(
    syncPlanQueryOptions(undefined, bridgeAvailable && isConnected),
  )

  const configuredSet = useMemo(
    () => new Set(configQuery.data?.configuredProviders ?? []),
    [configQuery.data?.configuredProviders],
  )

  const planByProvider = useMemo(() => {
    const map = new Map<string, SyncPlanProviderStatus>()
    for (const item of syncPlanQuery.data?.providers ?? []) {
      map.set(item.provider, item)
    }
    return map
  }, [syncPlanQuery.data?.providers])

  const { hapoalimProvider, activeOtherProviders, unconfiguredOtherProviders } =
    useMemo(() => {
      const all = providersQuery.data ?? []
      const hapoalim = all.find((p) => p.id === 'hapoalim') ?? null
      const rest = all.filter((p) => p.id !== 'hapoalim')
      const active = rest.filter(
        (p) => configuredSet.has(p.id) || planByProvider.has(p.id),
      )
      const unconfigured = rest.filter(
        (p) => !configuredSet.has(p.id) && !planByProvider.has(p.id),
      )
      return {
        hapoalimProvider: hapoalim,
        activeOtherProviders: active,
        unconfiguredOtherProviders: unconfigured,
      }
    }, [configuredSet, planByProvider, providersQuery.data])

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              בנקים וכרטיסי אשראי
            </h1>
            <p className="text-sm text-muted-foreground">
              בחרו ספק להפעלת סנכרון שוטף, ייבוא היסטורי או בדיקת דמה מקומית.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            disabled={
              !bridgeAvailable || !isConnected || syncPlanQuery.isFetching
            }
            onClick={() => void syncPlanQuery.refetch()}
          >
            <RefreshCw
              className={syncPlanQuery.isFetching ? 'animate-spin' : undefined}
              data-icon="inline-start"
            />
            רענון תכנית סנכרון
          </Button>
        </div>

        {bridgeAvailable && !configQuery.isLoading && !isConnected && (
          <Card className="border-amber-500/30 bg-amber-500/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-1">
              <div className="flex items-start gap-2.5">
                <KeyRound
                  className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden
                />
                <div className="text-sm">
                  <p className="font-medium">
                    החיבור ל־FamFin עדיין לא מוגדר במחשב זה.
                  </p>
                  <p className="text-muted-foreground">
                    שמרו את כתובת השרת ואסימון ההזנה ב־Keychain כדי לטעון את
                    תכנית הסנכרון ולהעלות נתונים.
                  </p>
                </div>
              </div>
              <Link to="/settings">
                <Button size="sm">הגדרת חיבור</Button>
              </Link>
            </CardContent>
          </Card>
        )}

        {syncPlanQuery.isError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">טעינת תכנית הסנכרון נכשלה</p>
              <p className="text-xs opacity-90">
                {syncPlanQuery.error instanceof Error
                  ? syncPlanQuery.error.message
                  : 'בדקו את כתובת השרת והאסימון בהגדרות החיבור.'}
              </p>
            </div>
          </div>
        )}

        {providersQuery.isError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">לא ניתן לטעון את רשימת הספקים</p>
              <p className="text-xs opacity-90">
                {providersQuery.error instanceof Error
                  ? providersQuery.error.message
                  : 'שגיאה לא צפויה בטעינת מנוע האיסוף.'}
              </p>
            </div>
          </div>
        )}

        {hapoalimProvider && (
          <ProviderCard
            provider={hapoalimProvider}
            plan={planByProvider.get(hapoalimProvider.id)}
            hasCredentials={configuredSet.has(hapoalimProvider.id)}
            isConnected={isConnected}
            featured
          />
        )}

        {activeOtherProviders.length > 0 && (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">
              ספקים מוגדרים נוספים
            </h2>
            <div className="flex flex-col gap-3">
              {activeOtherProviders.map((provider) => (
                <ProviderCard
                  key={provider.id}
                  provider={provider}
                  plan={planByProvider.get(provider.id)}
                  hasCredentials={configuredSet.has(provider.id)}
                  isConnected={isConnected}
                />
              ))}
            </div>
          </div>
        )}

        {unconfiguredOtherProviders.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">
                בנקים וכרטיסים נוספים הנתמכים ({unconfiguredOtherProviders.length}
                )
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAllProviders((v) => !v)}
              >
                {showAllProviders ? (
                  <>
                    הסתר רשימה
                    <ChevronUp data-icon="inline-end" />
                  </>
                ) : (
                  <>
                    הצג הכל
                    <ChevronDown data-icon="inline-end" />
                  </>
                )}
              </Button>
            </div>

            {showAllProviders && (
              <div className="flex flex-col gap-3">
                {unconfiguredOtherProviders.map((provider) => (
                  <ProviderCard
                    key={provider.id}
                    provider={provider}
                    plan={planByProvider.get(provider.id)}
                    hasCredentials={configuredSet.has(provider.id)}
                    isConnected={isConnected}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <aside className="lg:sticky lg:top-20">
        <SyncActivityPanel />
      </aside>
    </div>
  )
}
