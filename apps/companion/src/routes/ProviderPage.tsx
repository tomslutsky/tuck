import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, FlaskConical, RefreshCw } from 'lucide-react'
import { CredentialsForm } from '~/components/CredentialsForm'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
  providersQueryOptions,
} from '~/lib/collectorClient'
import { getProviderDisplayName } from '~/lib/format'

interface ProviderPageProps {
  providerId: string
}

export function ProviderPage({ providerId }: ProviderPageProps) {
  const bridgeAvailable = isElectronBridgeAvailable()
  const { isRunning, triggerSync, getManualLogin } = useSyncActivity()

  const providersQuery = useQuery({
    ...providersQueryOptions(),
    enabled: bridgeAvailable,
  })

  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })

  const provider = providersQuery.data?.find((p) => p.id === providerId)
  const hasCredentials = Boolean(
    provider && configQuery.data?.configuredProviders.includes(provider.id),
  )
  const isConnected = Boolean(
    configQuery.data?.hasIngestToken && configQuery.data?.ingestUrl,
  )

  if (!bridgeAvailable) {
    return null
  }

  if (providersQuery.isLoading) {
    return (
      <div className="mx-auto w-full max-w-2xl text-sm text-muted-foreground">
        טוען פרטי ספק…
      </div>
    )
  }

  if (!provider) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <Card>
          <CardContent className="flex flex-col gap-3 py-2">
            <p className="text-sm font-medium">
              הספק המבוקש ({providerId}) לא נמצא.
            </p>
            <div>
              <Link to="/">
                <Button variant="outline" size="sm">
                  <ArrowRight data-icon="inline-start" />
                  חזרה ללוח הסנכרון
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  const displayName = getProviderDisplayName(provider.id, provider.name)
  const manualLogin = getManualLogin(provider.id)
  const canRunLiveSync =
    isConnected && (hasCredentials || manualLogin) && !isRunning

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">
            {displayName}
          </h1>
          <p className="text-sm text-muted-foreground">
            ניהול פרטי התחברות ב־macOS Keychain ופרופיל הדפדפן המקומי.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            disabled={!canRunLiveSync}
            onClick={() => triggerSync({ provider: provider.id, mode: 'auto' })}
          >
            <RefreshCw data-icon="inline-start" />
            סנכרון עכשיו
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
            <FlaskConical data-icon="inline-start" />
            בדיקת דמה
          </Button>
          <Link to="/">
            <Button variant="outline" size="sm">
              <ArrowRight data-icon="inline-start" />
              חזרה
            </Button>
          </Link>
        </div>
      </div>

      <CredentialsForm provider={provider} hasCredentials={hasCredentials} />
    </div>
  )
}
