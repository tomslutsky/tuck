import { Outlet, createFileRoute } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { AuthLoading, Authenticated, Unauthenticated } from 'convex/react'
import { AuthGateCard } from '~/components/AuthGateCard'
import { WorkspaceShell } from '~/components/WorkspaceShell'
import { Skeleton } from '~/components/ui/skeleton'
import { api } from '../../../../convex/_generated/api'

export const Route = createFileRoute('/_app')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void context.queryClient
      .query({ ...convexQuery(api.users.currentUser, {}), staleTime: 'static' })
      .catch(noop)
    void context.queryClient
      .query({
        ...convexQuery(api.ledger.listCategoryRules, {}),
        staleTime: 'static',
      })
      .catch(noop)
  },
  component: AppLayoutRoute,
})

function AppLayoutRoute() {
  return (
    <>
      <AuthLoading>
        <div className="flex min-h-screen bg-muted/30">
          <aside className="hidden w-64 shrink-0 flex-col gap-4 border-e bg-sidebar p-4 md:flex">
            <Skeleton className="h-10 w-full rounded-lg" />
            <div className="flex flex-col gap-2 pt-2">
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-full rounded-md" />
              <Skeleton className="h-8 w-full rounded-md" />
            </div>
          </aside>
          <main className="flex flex-1 flex-col gap-4 p-4 md:p-6">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-96 w-full rounded-xl" />
          </main>
        </div>
      </AuthLoading>

      <Unauthenticated>
        <AuthGateCard />
      </Unauthenticated>

      <Authenticated>
        <WorkspaceShell>
          <Outlet />
        </WorkspaceShell>
      </Authenticated>
    </>
  )
}
