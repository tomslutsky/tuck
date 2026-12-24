import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  WalletCards,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  configStatusQueryOptions,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'

export function AppShell({ children }: { children: ReactNode }) {
  const bridgeAvailable = isElectronBridgeAvailable()
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const configQuery = useQuery({
    ...configStatusQueryOptions(),
    enabled: bridgeAvailable,
  })

  const isConnected = Boolean(
    configQuery.data?.hasIngestToken && configQuery.data?.ingestUrl,
  )

  return (
    <div className="flex min-h-svh flex-col bg-muted/40 text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-5">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight"
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <WalletCards className="size-4.5" aria-hidden />
              </span>
              <span className="flex items-baseline gap-1.5">
                <bdi dir="ltr" className="font-semibold">
                  FamFin
                </bdi>
                <span className="text-xs font-normal text-muted-foreground">
                  סנכרון מקומי
                </span>
              </span>
            </Link>

            <nav aria-label="ניווט ראשי" className="flex items-center gap-1">
              <Link
                to="/"
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors ${
                  pathname === '/'
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                <LayoutDashboard className="size-4" aria-hidden />
                לוח סנכרון
              </Link>
              <Link
                to="/settings"
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors ${
                  pathname === '/settings'
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                <Settings className="size-4" aria-hidden />
                הגדרות חיבור
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {!bridgeAvailable ? (
              <Badge variant="destructive">
                <AlertTriangle className="size-3.5" aria-hidden />
                ללא גשר Electron
              </Badge>
            ) : configQuery.isLoading ? (
              <Badge variant="secondary">בודק Keychain…</Badge>
            ) : isConnected ? (
              <Badge variant="teal" title={configQuery.data?.ingestUrl ?? ''}>
                <CheckCircle2 className="size-3.5" aria-hidden />
                מחובר ל־Keychain
              </Badge>
            ) : (
              <Badge variant="warning">
                <KeyRound className="size-3.5" aria-hidden />
                נדרשת הגדרת חיבור
              </Badge>
            )}

            <Link to="/settings">
              <Button variant="outline" size="sm">
                <ShieldCheck data-icon="inline-start" />
                הגדרות חיבור
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-5 py-5">
        {!bridgeAvailable && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">
                היישום נפתח בדפדפן רגיל במקום בחלון Electron Companion.
              </p>
              <p className="mt-0.5 text-destructive/90">
                כדי לגשת ל־macOS Keychain ולהריץ סנכרון מקומי, הפעילו{' '}
                <bdi dir="ltr" className="font-mono text-xs">
                  npm run dev:companion
                </bdi>
                .
              </p>
            </div>
          </div>
        )}
        {children}
      </main>
    </div>
  )
}
