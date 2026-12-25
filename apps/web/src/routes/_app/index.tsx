import { createFileRoute } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { OverviewView } from '~/components/OverviewView'
import { api } from '../../../../../convex/_generated/api'

export const Route = createFileRoute('/_app/')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void Promise.all([
      context.queryClient
        .query({
          ...convexQuery(api.ledger.listAccounts, {}),
          staleTime: 'static',
        })
        .catch(noop),
      context.queryClient
        .query({
          ...convexQuery(api.ledger.getTransactionStats, {}),
          staleTime: 'static',
        })
        .catch(noop),
      context.queryClient
        .query({
          ...convexQuery(api.ledger.listTransactions, { limit: 150 }),
          staleTime: 'static',
        })
        .catch(noop),
      context.queryClient
        .query({
          ...convexQuery(api.investments.getPortfolioOverview, {}),
          staleTime: 'static',
        })
        .catch(noop),
    ])
  },
  component: OverviewView,
})
