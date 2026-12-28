import { useEffect, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  Award,
  CalendarClock,
  GitCompareArrows,
  HardDrive,
  Landmark,
  LayoutDashboard,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Tags,
  TrendingUp,
  WalletCards,
} from 'lucide-react'
import { AssistantPanel } from '~/components/AssistantPanel'
import { SyncStatus } from '~/components/SyncStatus'
import { Badge } from '~/components/ui/badge'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '~/components/ui/breadcrumb'
import { Button } from '~/components/ui/button'
import { Separator } from '~/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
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
import { useTheme } from '~/lib/theme'
import { useCategoryRules } from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { ReactNode } from 'react'

function useMacTrafficLightsInset() {
  const [state, setState] = useState(() => ({
    isMac:
      typeof navigator !== 'undefined' &&
      /mac/i.test(navigator.userAgent),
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

function getPageLabel(pathname: string) {
  if (pathname.startsWith('/cashflow')) return 'תזרים חודשי'
  if (pathname.startsWith('/transactions')) return 'תנועות'
  if (pathname.startsWith('/accounts')) return 'חשבונות וכרטיסים'
  if (pathname.startsWith('/investments')) return 'תיק השקעות'
  if (pathname.startsWith('/equity')) return 'מניות עובדים'
  if (pathname.startsWith('/pension')) return 'פנסיה וגמל'
  if (pathname.startsWith('/sources') || pathname.startsWith('/providers')) {
    return 'מקורות וסנכרון'
  }
  if (pathname.startsWith('/rules')) return 'כללי סיווג'
  if (pathname.startsWith('/settings')) return 'הגדרות ותזמון'
  return 'סקירה כללית'
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { theme, setTheme } = useTheme()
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
  const { data: rules } = useCategoryRules()
  const reserveTrafficLights = useMacTrafficLightsInset()
  const [assistantOpen, setAssistantOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        setAssistantOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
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
            <div className="flex aspect-square size-6 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <WalletCards className="size-3.5" />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight">
              FamFin
            </span>
          </Link>

          <SidebarTrigger
            aria-label="הצג או הסתר תפריט צד"
            className="app-no-drag shrink-0 text-muted-foreground hover:text-foreground"
          />
        </SidebarHeader>

          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>סקירה ונתונים</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname === '/'}
                      render={<Link to="/" />}
                      tooltip={{ children: 'סקירה כללית', side: 'left' }}
                    >
                      <LayoutDashboard />
                      <span>סקירה כללית</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/cashflow')}
                      render={<Link to="/cashflow" />}
                      tooltip={{ children: 'תזרים חודשי', side: 'left' }}
                    >
                      <CalendarClock />
                      <span>תזרים חודשי</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/transactions')}
                      render={<Link to="/transactions" />}
                      tooltip={{ children: 'תנועות', side: 'left' }}
                    >
                      <ArrowLeftRight />
                      <span>תנועות</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/accounts')}
                      render={<Link to="/accounts" />}
                      tooltip={{ children: 'חשבונות וכרטיסים', side: 'left' }}
                    >
                      <Landmark />
                      <span>חשבונות וכרטיסים</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/rules')}
                      render={<Link to="/rules" />}
                      tooltip={{ children: 'כללי סיווג', side: 'left' }}
                    >
                      <Tags />
                      <span>כללי סיווג</span>
                    </SidebarMenuButton>
                    {rules && rules.length > 0 && (
                      <SidebarMenuBadge>
                        {rules.length.toLocaleString('he-IL')}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>הון ומקורות</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/investments')}
                      render={<Link to="/investments" />}
                      tooltip={{ children: 'תיק השקעות', side: 'left' }}
                    >
                      <TrendingUp />
                      <span>תיק השקעות</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/equity')}
                      render={<Link to="/equity" />}
                      tooltip={{ children: 'מניות עובדים', side: 'left' }}
                    >
                      <Award />
                      <span>מניות עובדים</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/pension')}
                      render={<Link to="/pension" />}
                      tooltip={{ children: 'פנסיה וגמל', side: 'left' }}
                    >
                      <Shield />
                      <span>פנסיה וגמל</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={
                        pathname.startsWith('/sources') ||
                        pathname.startsWith('/providers')
                      }
                      render={<Link to="/sources" />}
                      tooltip={{ children: 'מקורות וסנכרון', side: 'left' }}
                    >
                      <RefreshCw />
                      <span>מקורות וסנכרון</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={pathname.startsWith('/settings')}
                      render={<Link to="/settings" />}
                      tooltip={{ children: 'הגדרות ותזמון', side: 'left' }}
                    >
                      <Settings />
                      <span>הגדרות ותזמון</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            <SidebarGroup>
              <SidebarGroupLabel>תכנון (בקרוב)</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      disabled
                      tooltip={{
                        children: 'השוואות והחלטות — בקרוב',
                        side: 'left',
                      }}
                    >
                      <GitCompareArrows />
                      <span>השוואות והחלטות</span>
                      <Badge
                        variant="secondary"
                        className="ms-auto group-data-[collapsible=icon]:hidden"
                      >
                        בקרוב
                      </Badge>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="lg"
                  render={<Link to="/settings" />}
                  tooltip={{
                    children: 'אחסון מקומי · SQLite + Keychain',
                    side: 'left',
                  }}
                >
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <HardDrive className="size-4" />
                  </div>
                  <div className="grid flex-1 text-start text-sm leading-tight">
                    <span className="truncate font-medium">משק הבית שלי</span>
                    <span className="truncate text-xs text-muted-foreground">
                      פרטי · מקומי במחשב
                    </span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>

          <SidebarRail />
        </Sidebar>

        <SidebarInset>
          <header
            className={cn(
              'app-drag sticky top-0 z-20 flex h-[52px] shrink-0 items-center justify-between gap-3 bg-background/95 pr-4 backdrop-blur-md transition-[padding] duration-150 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border/60',
              reserveTrafficLights && !assistantOpen ? 'pl-[88px]' : 'pl-4',
            )}
          >
            <div className="app-no-drag flex items-center gap-2">
              <SidebarTrigger
                aria-label="הצג או הסתר תפריט צד"
                className="md:hidden"
              />
              <Separator orientation="vertical" className="h-4 md:hidden" />
              <Breadcrumb>
                <BreadcrumbList className="text-[13px]">
                  <BreadcrumbItem className="hidden sm:inline-flex">
                    <BreadcrumbLink render={<Link to="/" />}>
                      FamFin
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden sm:inline-flex" />
                  <BreadcrumbItem>
                    <BreadcrumbPage className="font-medium">
                      {getPageLabel(pathname)}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            <div className="app-no-drag flex items-center gap-1">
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
                  <span>עוזר AI</span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  עוזר FamFin (⌘J)
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="החלפת ערכת נושא"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() =>
                        setTheme(
                          theme === 'system'
                            ? 'light'
                            : theme === 'light'
                              ? 'dark'
                              : 'system',
                        )
                      }
                    />
                  }
                >
                  {theme === 'dark' ? (
                    <Moon />
                  ) : theme === 'light' ? (
                    <Sun />
                  ) : (
                    <Monitor />
                  )}
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {theme === 'dark'
                    ? 'מצב כהה'
                    : theme === 'light'
                      ? 'מצב בהיר'
                      : 'לפי המערכת'}
                </TooltipContent>
              </Tooltip>
            </div>
          </header>

          <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
            <SyncStatus />
            {children}
          </div>
        </SidebarInset>

        <AssistantPanel
          open={assistantOpen}
          onClose={() => setAssistantOpen(false)}
          reserveTrafficLights={reserveTrafficLights}
          viewContext={{
            pathname,
            pageLabel: getPageLabel(pathname),
            activeMonth,
          }}
        />
    </SidebarProvider>
  )
}
