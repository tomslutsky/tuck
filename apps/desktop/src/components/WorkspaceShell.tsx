import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Search, Sparkles } from 'lucide-react'
import { AssistantPanel } from '~/components/AssistantPanel'
import { CommandPalette } from '~/components/CommandPalette'
import { NavbarHealthIndicator } from '~/components/SetupHealthCheckCard'
import { SyncStatus } from '~/components/SyncStatus'
import { TuckLogo } from '~/components/TuckLogo'
import { NavbarUpdateIndicator } from '~/components/UpdateToast'
import { Button } from '~/components/ui/button'
import { Separator } from '~/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '~/components/ui/sidebar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import {
  OPEN_ASSISTANT_EVENT,
  type OpenAssistantEventDetail,
} from '~/lib/assistantEvents'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import { ALL_NAV_ITEMS, NAV_GROUPS } from '~/lib/navigation'
import { usePensionOverview, usePortfolioOverview } from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { ReactNode } from 'react'

function useMacTrafficLightsInset() {
  const [state, setState] = useState(() => ({
    isMac: typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent),
    isFullScreen: false,
  }))

  useEffect(() => {
    const bridge = window.tuck
    if (!bridge) return
    let active = true

    void bridge.getWindowChromeState().then((chrome) => {
      if (!active) return
      setState({
        isMac: chrome.platform === 'darwin',
        isFullScreen: chrome.isFullScreen,
      })
    })

    const unsubscribe = bridge.onFullScreenChanged((isFullScreen) => {
      setState((prev) => ({ ...prev, isFullScreen }))
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return state.isMac && !state.isFullScreen
}

const contentFrame =
  'mx-auto w-full min-w-0 max-w-6xl px-4 @lg/workspace:px-6 @4xl/workspace:px-8'

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { pathname, activeMonth } = useRouterState({
    select: (s) => {
      const search = s.location.search as Record<string, unknown> | undefined
      const rawMonth =
        s.location.pathname.startsWith('/cashflow') &&
        typeof search?.month === 'string' &&
        /^\d{4}-\d{2}$/.test(search.month)
          ? search.month
          : undefined
      return {
        pathname: s.location.pathname,
        activeMonth: rawMonth,
      }
    },
  })
  const isOnboardingRoute = pathname === '/onboarding'
  const current =
    pathname.startsWith('/providers/') || pathname.startsWith('/connections/')
      ? '/sources'
      : pathname
  const pageLabel =
    ALL_NAV_ITEMS.find(({ to }) => to === current)?.label ?? 'Tuck'
  const reserveTrafficLights = useMacTrafficLightsInset()
  const { isOnboardingActive } = useSyncActivity()
  const { data: portfolio } = usePortfolioOverview()
  const { data: pension } = usePensionOverview()
  const hasInvestments =
    (portfolio?.brokerageAccounts.length ?? 0) > 0 ||
    (portfolio?.positions.length ?? 0) > 0 ||
    (portfolio?.cashBalances.length ?? 0) > 0
  const hasEquityGrants = (portfolio?.equityGrants.length ?? 0) > 0
  const hasPension = (pension?.accounts.length ?? 0) > 0
  const [commandOpen, setCommandOpen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: number
    text: string
  } | null>(null)
  const handleCloseAssistant = useCallback(() => setAssistantOpen(false), [])
  const handleOpenAssistant = useCallback(() => setAssistantOpen(true), [])
  const handleConsumePendingPrompt = useCallback(() => {
    setPendingPrompt(null)
  }, [])
  const viewContext = useMemo(
    () => ({ pathname, pageLabel, activeMonth }),
    [pathname, pageLabel, activeMonth],
  )

  useEffect(() => {
    if (isOnboardingRoute) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault()
        setCommandOpen((prev) => !prev)
        return
      }
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'j' || e.code === 'KeyJ')) {
        e.preventDefault()
        setAssistantOpen((prev) => !prev)
      }
    }
    const onOpenAssistant = (event: Event) => {
      const detail = (event as CustomEvent<OpenAssistantEventDetail>).detail
      setAssistantOpen(true)
      if (detail?.prompt?.trim()) {
        setPendingPrompt({ id: Date.now(), text: detail.prompt.trim() })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpenAssistant)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpenAssistant)
    }
  }, [isOnboardingRoute])

  if (isOnboardingRoute) {
    return (
      <div className="flex min-h-svh w-full flex-col bg-background">
        <header className="app-drag sticky top-0 z-20 h-[52px] shrink-0 border-b bg-background/95 backdrop-blur-md">
          <div
            className={cn(
              'mx-auto flex h-full w-full max-w-2xl items-center gap-3 px-4',
              reserveTrafficLights && 'pl-[88px]!',
            )}
          >
            <div className="app-no-drag flex items-center gap-2.5">
              <TuckLogo />
              <Separator orientation="vertical" className="h-4" />
              <h1 className="text-sm font-medium text-muted-foreground">
                הגדרה ראשונית
              </h1>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
          {children}
        </main>
      </div>
    )
  }

  return (
    <SidebarProvider>
      <Sidebar
        side="right"
        variant="sidebar"
        collapsible="icon"
        className="border-s-0! border-l border-sidebar-border"
      >
        <SidebarHeader className="app-drag flex h-[52px] shrink-0 flex-row items-center justify-between gap-2 px-3 py-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <Link
            to="/"
            className="app-no-drag flex min-w-0 items-center gap-2 rounded-md py-1 text-sidebar-foreground transition-opacity hover:opacity-85 group-data-[collapsible=icon]:hidden"
          >
            <TuckLogo />
          </Link>

          <SidebarTrigger
            aria-label="הצג או הסתר תפריט צד"
            className="app-no-drag shrink-0 text-muted-foreground hover:text-foreground"
          />
        </SidebarHeader>

        <SidebarContent>
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (item.hiddenFromSidebar && current !== item.to) return false
              if (
                item.to === '/investments' &&
                !hasInvestments &&
                current !== '/investments'
              ) {
                return false
              }
              if (
                item.to === '/equity' &&
                !hasEquityGrants &&
                current !== '/equity'
              ) {
                return false
              }
              if (
                item.to === '/pension' &&
                !hasPension &&
                current !== '/pension'
              ) {
                return false
              }
              return true
            })
            if (visibleItems.length === 0) return null
            return (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleItems.map(({ to, label, icon: Icon }) => (
                      <SidebarMenuItem key={to}>
                        <SidebarMenuButton
                          isActive={current === to}
                          render={<Link to={to} />}
                          tooltip={{ children: label, side: 'left' }}
                        >
                          <Icon />
                          <span>{label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )
          })}
        </SidebarContent>

        <SidebarRail />
      </Sidebar>

      <SidebarInset className="@container/workspace min-w-0">
        <header className="app-drag sticky top-0 z-20 h-[52px] shrink-0 border-b bg-background/95 backdrop-blur-md">
          <div
            className={cn(
              contentFrame,
              'flex h-full items-center justify-between gap-3',
              reserveTrafficLights && !assistantOpen && 'pl-[88px]!',
            )}
          >
            <div className="app-no-drag flex items-center gap-2">
              <SidebarTrigger
                aria-label="הצג או הסתר תפריט צד"
                className="md:hidden"
              />
              <Separator orientation="vertical" className="h-4 md:hidden" />
              <h1 className="text-sm font-semibold">{pageLabel}</h1>
            </div>

            <div className="app-no-drag flex items-center gap-1">
              <NavbarUpdateIndicator />
              {!isOnboardingActive && <NavbarHealthIndicator />}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="חיפוש מהיר (⌘K)"
                      className="gap-1.5 text-muted-foreground hover:text-foreground"
                      onClick={() => setCommandOpen(true)}
                    />
                  }
                >
                  <Search className="size-3.5" aria-hidden />
                  <span className="hidden text-[0.8rem] leading-none sm:inline">
                    חיפוש
                  </span>
                  <kbd
                    dir="ltr"
                    className="hidden rounded border border-border/80 bg-muted/60 px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground sm:inline-block"
                  >
                    ⌘K
                  </kbd>
                </TooltipTrigger>
                <TooltipContent side="bottom">חיפוש מהיר (⌘K)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant={assistantOpen ? 'secondary' : 'ghost'}
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setAssistantOpen((prev) => !prev)}
                    />
                  }
                >
                  <Sparkles data-icon="inline-start" />
                  <span className="leading-none">עוזר</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">עוזר Tuck (⌘J)</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </header>

        <div
          className={cn(
            contentFrame,
            '@container/page flex flex-1 flex-col gap-6 py-6 @4xl/workspace:py-8',
          )}
        >
          <SyncStatus />
          {children}
        </div>
      </SidebarInset>

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        onOpenAssistant={handleOpenAssistant}
      />

      <AssistantPanel
        open={assistantOpen}
        onClose={handleCloseAssistant}
        reserveTrafficLights={reserveTrafficLights}
        viewContext={viewContext}
        pendingPrompt={pendingPrompt}
        onConsumePendingPrompt={handleConsumePendingPrompt}
      />
    </SidebarProvider>
  )
}
