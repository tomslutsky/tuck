import { createFileRoute } from '@tanstack/react-router'
import { AuthLoading, Authenticated, Unauthenticated } from 'convex/react'
import { AuthGateCard } from '~/components/AuthGateCard'
import { LedgerView } from '~/components/LedgerView'
import { Skeleton } from '~/components/ui/skeleton'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return (
    <>
      <AuthLoading>
        <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 px-4 py-12">
          <Skeleton className="h-12 w-full rounded-xl" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
        </main>
      </AuthLoading>

      <Unauthenticated>
        <AuthGateCard />
      </Unauthenticated>

      <Authenticated>
        <LedgerView />
      </Authenticated>
    </>
  )
}
