import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { convexQuery } from '@convex-dev/react-query'
import { noop } from '@tanstack/react-query'
import { AccountsView } from '~/components/AccountsView'
import { api } from '../../../../../convex/_generated/api'

export const Route = createFileRoute('/_app/accounts')({
  loader: async ({ context }) => {
    if (typeof window === 'undefined') return
    void context.queryClient
      .query({
        ...convexQuery(api.ledger.listAccounts, {}),
        staleTime: 'static',
      })
      .catch(noop)
  },
  component: AccountsRoutePage,
})

function AccountsRoutePage() {
  const navigate = useNavigate()

  return (
    <AccountsView
      onSelectAccount={(accountKey) =>
        void navigate({ to: '/transactions', search: { account: accountKey } })
      }
    />
  )
}
