import { createFileRoute } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { SourcesView } from '~/components/SourcesView'
import { api } from '../../../../../convex/_generated/api'

export const Route = createFileRoute('/_app/sources')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void Promise.all([
      context.queryClient
        .query({
          ...convexQuery(api.investments.getPortfolioOverview, {}),
          staleTime: 'static',
        })
        .catch(noop),
      context.queryClient
        .query({
          ...convexQuery(api.investments.getIbkrConnection, {}),
          staleTime: 'static',
        })
        .catch(noop),
    ])
  },
  component: SourcesView,
})
