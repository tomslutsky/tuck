import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { LedgerView } from '~/components/LedgerView'
import { api } from '../../../../../convex/_generated/api'

interface TransactionsSearch {
  account?: string
}

export const Route = createFileRoute('/_app/transactions')({
  validateSearch: (search: Record<string, unknown>): TransactionsSearch => ({
    account:
      typeof search.account === 'string' && search.account.trim()
        ? search.account.trim()
        : undefined,
  }),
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
    ])
  },
  component: TransactionsRoutePage,
})

function TransactionsRoutePage() {
  const { account } = Route.useSearch()
  const navigate = useNavigate()

  return (
    <LedgerView
      initialAccountKey={account}
      onOpenAccounts={() => void navigate({ to: '/accounts' })}
    />
  )
}
