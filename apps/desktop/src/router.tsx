import {
  Outlet,
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  useNavigate,
} from '@tanstack/react-router'
import { AccountsView } from '~/components/AccountsView'
import { AppErrorFallback } from '~/components/AppErrorBoundary'
import { CashFlowView } from '~/components/CashFlowView'
import { CategoryRulesView } from '~/components/CategoryRulesView'
import { EquityView } from '~/components/EquityView'
import { LedgerView } from '~/components/LedgerView'
import { OverviewView } from '~/components/OverviewView'
import { PensionView } from '~/components/PensionView'
import { PortfolioView } from '~/components/PortfolioView'
import { RecurringView } from '~/components/RecurringView'
import { SourcesView } from '~/components/SourcesView'
import { WorkspaceShell } from '~/components/WorkspaceShell'
import { ConnectionPage } from '~/routes/ConnectionPage'
import { OnboardingPage } from '~/routes/OnboardingPage'
import { ProviderPage } from '~/routes/ProviderPage'
import { SettingsPage } from '~/routes/SettingsPage'
import { parseOnboardingStep } from '~/lib/onboarding'
import type { QueryClient } from '@tanstack/react-query'

export interface RouterContext {
  queryClient: QueryClient
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <WorkspaceShell>
      <Outlet />
    </WorkspaceShell>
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
  component: OverviewView,
})

const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/onboarding',
  validateSearch: (search: Record<string, unknown>) => {
    const step = parseOnboardingStep(search.step)
    return step ? { step } : {}
  },
  component: function OnboardingRouteComponent() {
    const { step } = onboardingRoute.useSearch()
    return <OnboardingPage initialStep={step} />
  },
})

const cashflowRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cashflow',
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.month === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month)
      ? { month: search.month }
      : {},
  component: function CashflowRouteComponent() {
    const { month } = cashflowRoute.useSearch()
    const navigate = useNavigate()
    return (
      <CashFlowView
        month={month}
        onMonthChange={(nextMonth) =>
          void navigate({
            to: '/cashflow',
            search: { month: nextMonth },
            replace: true,
          })
        }
      />
    )
  },
})

const transactionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transactions',
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.account === 'string' ? { account: search.account } : {}),
    ...(typeof search.category === 'string'
      ? { category: search.category }
      : {}),
    ...(typeof search.search === 'string' && search.search.trim()
      ? { search: search.search }
      : {}),
    ...(typeof search.fromCashflow === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(search.fromCashflow)
      ? { fromCashflow: search.fromCashflow }
      : {}),
  }),
  component: function TransactionsRouteComponent() {
    const { account, category, search, fromCashflow } =
      transactionsRoute.useSearch()
    const navigate = useNavigate()
    return (
      <LedgerView
        initialAccountKey={account}
        initialCategory={category}
        initialSearch={search}
        fromCashflowMonth={fromCashflow}
        onBackToCashflow={
          fromCashflow
            ? () =>
                void navigate({
                  to: '/cashflow',
                  search: { month: fromCashflow },
                })
            : undefined
        }
      />
    )
  },
})

const accountsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accounts',
  component: function AccountsRouteComponent() {
    const navigate = useNavigate()
    return (
      <AccountsView
        onSelectAccount={(accountKey) =>
          void navigate({
            to: '/transactions',
            search: { account: accountKey },
          })
        }
      />
    )
  },
})

const recurringRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/recurring',
  component: RecurringView,
})

const rulesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/rules',
  component: function RulesRouteComponent() {
    const navigate = useNavigate()
    return (
      <CategoryRulesView
        onNavigateToLedger={() => void navigate({ to: '/transactions' })}
      />
    )
  },
})

const investmentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/investments',
  component: PortfolioView,
})

const equityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/equity',
  component: EquityView,
})

const pensionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pension',
  component: PensionView,
})

const sourcesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sources',
  validateSearch: (search: Record<string, unknown>) =>
    search.add === true || search.add === '1' || search.add === 'true'
      ? { add: true as const }
      : {},
  component: function SourcesRouteComponent() {
    const { add } = sourcesRoute.useSearch()
    return <SourcesView initialAddSourceOpen={Boolean(add)} />
  },
})

const providerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/providers/$providerId',
  component: function ProviderRouteComponent() {
    const { providerId } = providerRoute.useParams()
    return <ProviderPage providerId={providerId} />
  },
})

const connectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/connections/$connectionId',
  component: function ConnectionRouteComponent() {
    const { connectionId } = connectionRoute.useParams()
    return <ConnectionPage connectionId={connectionId} />
  },
})

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  onboardingRoute,
  cashflowRoute,
  transactionsRoute,
  recurringRoute,
  accountsRoute,
  rulesRoute,
  investmentsRoute,
  equityRoute,
  pensionRoute,
  sourcesRoute,
  providerRoute,
  connectionRoute,
  settingsRoute,
])

export function createDesktopRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    history: createHashHistory(),
    context: { queryClient },
    defaultPreload: 'intent',
    defaultErrorComponent: ({ error, reset }) => (
      <AppErrorFallback error={error} onReset={reset} />
    ),
  })
}

export type DesktopRouter = ReturnType<typeof createDesktopRouter>

declare module '@tanstack/react-router' {
  interface Register {
    router: DesktopRouter
  }
}
