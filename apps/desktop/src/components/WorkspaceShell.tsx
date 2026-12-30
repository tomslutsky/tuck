import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  Award,
  CalendarClock,
  Landmark,
  LayoutDashboard,
  RefreshCw,
  Repeat,
  Scale,
  Settings,
  Shield,
  Sparkles,
  Tags,
  TrendingUp,
} from 'lucide-react'
import { AssistantPanel } from '~/components/AssistantPanel'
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
import { cn } from '~/lib/utils'
import type { ReactNode } from 'react'

function useMacTrafficLightsInset() {
  const [state, setState] = useState(() => ({
    isMac: typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent),
    isFullScreen: false,
  }))

  useEffect(() => {
    const bridge = window.famfin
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

const groups = [
  {
    label: 'יום־יום',
    items: [
      { to: '/', label: 'סקירה', icon: LayoutDashboard },
      { to: '/cashflow', label: 'תזרים חודשי', icon: CalendarClock },
      { to: '/transactions', label: 'תנועות', icon: ArrowLeftRight },
      { to: '/recurring', label: 'מנויים וקבועים', icon: Repeat },
      { to: '/accounts', label: 'חשבונות וכרטיסים', icon: Landmark },
    ],
  },
  {
    label: 'הון וחיסכון',
    items: [
      { to: '/investments', label: 'השקעות', icon: TrendingUp },
      { to: '/equity', label: 'מניות עובדים', icon: Award },
      { to: '/pension', label: 'פנסיה וגמל', icon: Shield },
      { to: '/scenarios', label: 'השוואות', icon: Scale },
    ],
  },
  {
    label: 'ניהול',
    items: [
      { to: '/sources', label: 'מקורות וסנכרון', icon: RefreshCw },
      { to: '/rules', label: 'כללי סיווג', icon: Tags },
      { to: '/settings', label: 'הגדרות', icon: Settings },
    ],
  },
] as const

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
  const current =
    pathname.startsWith('/providers/') || pathname.startsWith('/connections/')
      ? '/sources'
      : pathname
  const pageLabel =
    groups
      .flatMap<{ to: string; label: string }>(({ items }) => [...items])
      .find(({ to }) => to === current)?.label ?? 'Tuck'
  const reserveTrafficLights = useMacTrafficLightsInset()
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: number
    text: string
  } | null>(null)
  const handleCloseAssistant = useCallback(() => setAssistantOpen(false), [])
  const handleConsumePendingPrompt = useCallback(() => {
    setPendingPrompt(null)
  }, [])
  const viewContext = useMemo(
    () => ({ pathname, pageLabel, activeMonth }),
    [pathname, pageLabel, activeMonth],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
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
  }, [])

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
          {groups.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map(({ to, label, icon: Icon }) => (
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
          ))}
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
              <NavbarHealthIndicator />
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
