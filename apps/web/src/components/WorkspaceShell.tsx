import { Link, useRouterState } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { useAuthActions } from '@convex-dev/auth/react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  Award,
  CalendarClock,
  ChevronsUpDown,
  GitCompareArrows,
  Landmark,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Tags,
  TrendingUp,
  WalletCards,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '~/components/ui/avatar'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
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
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import { useTheme } from '~/lib/theme'
import { api } from '../../../../convex/_generated/api'
import type { ReactNode } from 'react'

function getPageLabel(pathname: string): string {
  if (pathname.startsWith('/transactions')) return 'תנועות'
  if (pathname.startsWith('/accounts')) return 'חשבונות וכרטיסים'
  if (pathname.startsWith('/investments')) return 'תיק השקעות'
  if (pathname.startsWith('/equity')) return 'מניות עובדים'
  if (pathname.startsWith('/sources')) return 'מקורות וסנכרון'
  if (pathname.startsWith('/rules')) return 'כללי סיווג'
  return 'סקירה כללית'
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { signOut } = useAuthActions()
  const { theme, setTheme } = useTheme()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { data: me } = useQuery(convexQuery(api.users.currentUser, {}))
  const { data: rules } = useQuery(
    convexQuery(api.ledger.listCategoryRules, {}),
  )

  const username = me?.username ?? 'משתמש'
  const avatarInitial = username.trim().charAt(0).toUpperCase() || 'F'

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar side="right" variant="inset" collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="lg"
                  render={<Link to="/" />}
                  tooltip={{ children: 'FamFin — ניהול משק בית', side: 'left' }}
                >
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                    <WalletCards className="size-4" />
                  </div>
                  <div className="grid flex-1 text-start text-sm leading-tight">
                    <span className="truncate font-semibold">FamFin</span>
                    <span className="truncate text-xs text-muted-foreground">
                      ניהול משק בית
                    </span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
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
              <SidebarGroupLabel>הון ותגמול</SidebarGroupLabel>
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
                      isActive={pathname.startsWith('/sources')}
                      render={<Link to="/sources" />}
                      tooltip={{ children: 'מקורות וסנכרון', side: 'left' }}
                    >
                      <RefreshCw />
                      <span>מקורות וסנכרון</span>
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
                      tooltip={{ children: 'תזרים החודש — בקרוב', side: 'left' }}
                    >
                      <CalendarClock />
                      <span>תזרים החודש</span>
                      <Badge
                        variant="secondary"
                        className="ms-auto group-data-[collapsible=icon]:hidden"
                      >
                        בקרוב
                      </Badge>
                    </SidebarMenuButton>
                  </SidebarMenuItem>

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
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <SidebarMenuButton
                        size="lg"
                        className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
                        tooltip={{ children: username, side: 'left' }}
                      />
                    }
                  >
                    <Avatar className="size-8 rounded-lg">
                      <AvatarFallback className="rounded-lg">
                        {avatarInitial}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-start text-sm leading-tight">
                      <span className="truncate font-medium">{username}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        חשבון משק בית
                      </span>
                    </div>
                    <ChevronsUpDown className="ms-auto size-4 text-muted-foreground" />
                  </DropdownMenuTrigger>

                  <DropdownMenuContent
                    side="top"
                    align="end"
                    sideOffset={6}
                    className="min-w-56 rounded-lg"
                  >
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="p-0 font-normal">
                        <div className="flex items-center gap-2 px-1.5 py-1.5 text-start text-sm">
                          <Avatar className="size-8 rounded-lg">
                            <AvatarFallback className="rounded-lg">
                              {avatarInitial}
                            </AvatarFallback>
                          </Avatar>
                          <div className="grid flex-1 text-start text-sm leading-tight">
                            <span className="truncate font-medium text-foreground">
                              {username}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              חשבון משק בית
                            </span>
                          </div>
                        </div>
                      </DropdownMenuLabel>
                    </DropdownMenuGroup>

                    <DropdownMenuSeparator />

                    <DropdownMenuGroup>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => void signOut()}
                      >
                        <LogOut />
                        התנתקות
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarFooter>

          <SidebarRail />
        </Sidebar>

        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/85 px-4 backdrop-blur-md md:rounded-t-xl">
            <div className="flex items-center gap-2">
              <SidebarTrigger aria-label="הצג או הסתר תפריט צד" />
              <Separator orientation="vertical" className="h-4" />
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem className="hidden sm:inline-flex">
                    <BreadcrumbLink render={<Link to="/" />}>
                      FamFin
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden sm:inline-flex" />
                  <BreadcrumbItem>
                    <BreadcrumbPage>{getPageLabel(pathname)}</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="החלפת ערכת נושא"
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
          </header>

          <div className="flex flex-1 flex-col gap-6 p-4 md:p-6">
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
