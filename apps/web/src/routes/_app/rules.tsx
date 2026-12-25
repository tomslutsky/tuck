import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { CategoryRulesView } from '~/components/CategoryRulesView'
import { api } from '../../../../../convex/_generated/api'

export const Route = createFileRoute('/_app/rules')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void context.queryClient
      .query({
        ...convexQuery(api.ledger.listCategoryRules, {}),
        staleTime: 'static',
      })
      .catch(noop)
  },
  component: RulesRoutePage,
})

function RulesRoutePage() {
  const navigate = useNavigate()
  return (
    <CategoryRulesView
      onNavigateToLedger={() => void navigate({ to: '/transactions' })}
    />
  )
}
