import {
  Outlet,
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import { AppShell } from '~/components/AppShell'
import { DashboardPage } from '~/routes/DashboardPage'
import { ProviderPage } from '~/routes/ProviderPage'
import { SettingsPage } from '~/routes/SettingsPage'

export interface RouterContext {
  queryClient: QueryClient
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  notFoundComponent: () => (
    <div className="py-10 text-center text-sm text-muted-foreground">
      העמוד המבוקש לא נמצא.
    </div>
  ),
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: DashboardPage,
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
})

const providerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/providers/$providerId',
  component: function ProviderRouteComponent() {
    const { providerId } = providerRoute.useParams()
    return <ProviderPage providerId={providerId} />
  },
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  settingsRoute,
  providerRoute,
])

export function createCompanionRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    history: createHashHistory(),
    context: { queryClient },
    defaultPreload: 'intent',
  })
}

export type CompanionRouter = ReturnType<typeof createCompanionRouter>

declare module '@tanstack/react-router' {
  interface Register {
    router: CompanionRouter
  }
}
