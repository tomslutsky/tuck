import { createFileRoute } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { EquityView } from '~/components/EquityView'
import { api } from '../../../../../convex/_generated/api'

export const Route = createFileRoute('/_app/equity')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void context.queryClient
      .query({
        ...convexQuery(api.investments.getPortfolioOverview, {}),
        staleTime: 'static',
      })
      .catch(noop)
  },
  component: EquityView,
})
