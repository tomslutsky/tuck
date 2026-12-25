import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { RefreshCw, Settings, TerminalSquare, WalletCards } from 'lucide-react'
import type { ReactNode } from 'react'
import { OnboardingScreen } from '~/components/OnboardingScreen'
import { SyncStatus } from '~/components/SyncStatus'
import { Button } from '~/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import { Spinner } from '~/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import { companionKeys } from '~/lib/collectorClient'
import { getHostLabel } from '~/lib/format'
import { useConnection } from '~/lib/hooks'
import { cn } from '~/lib/utils'

export function AppShell({ children }: { children: ReactNode }) {
  const { bridgeAvailable, configQuery, isConnected } = useConnection()

  if (!bridgeAvailable) return <BridgeMissing />

  if (configQuery.isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-muted/40">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    )
  }

  if (!isConnected) return <OnboardingScreen />

  return (
    <div className="flex min-h-svh flex-col bg-muted/40">
      <AppHeader host={getHostLabel(configQuery.data?.ingestUrl)} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-8">
        <SyncStatus />
        {children}
      </main>
    </div>
  )
}

function AppHeader({ host }: { host: string | null }) {
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isFetching = useIsFetching({ queryKey: companionKeys.all }) > 0

  return (
    <header className="sticky top-0 z-10 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <WalletCards className="size-4" aria-hidden />
          </span>
          <span className="flex items-baseline gap-2">
            <bdi dir="ltr" className="font-semibold tracking-tight">
              FamFin
            </bdi>
            <span className="text-xs text-muted-foreground">סנכרון בנקים</span>
          </span>
        </Link>

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground" />
              }
            >
              <span className="size-1.5 rounded-full bg-chart-3" aria-hidden />
              מחובר
            </TooltipTrigger>
            <TooltipContent>
              {host ? (
                <span>
                  מחובר אל <bdi dir="ltr">{host}</bdi>
                </span>
              ) : (
                'מחובר ל־FamFin'
              )}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="רענון"
                  onClick={() =>
                    void queryClient.invalidateQueries({
                      queryKey: companionKeys.all,
                    })
                  }
                />
              }
            >
              <RefreshCw className={cn(isFetching && 'animate-spin')} />
            </TooltipTrigger>
            <TooltipContent>רענון</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={pathname === '/settings' ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  aria-label="הגדרות"
                  nativeButton={false}
                  render={<Link to="/settings" />}
                />
              }
            >
              <Settings />
            </TooltipTrigger>
            <TooltipContent>הגדרות</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  )
}

function BridgeMissing() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 px-6">
      <Empty className="max-w-md border bg-background">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TerminalSquare />
          </EmptyMedia>
          <EmptyTitle>יש לפתוח את FamFin מתוך האפליקציה</EmptyTitle>
          <EmptyDescription>
            המסך הזה נפתח בדפדפן רגיל, ולכן אין לו גישה לסנכרון המקומי.
            להפעלה בסביבת פיתוח הריצו{' '}
            <bdi dir="ltr" className="font-mono text-xs">
              npm run dev:companion
            </bdi>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}
