import { useEffect } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { TRPCClientError, createTRPCClient } from '@trpc/client'
import { observable } from '@trpc/server/observable'
import type { TRPCLink } from '@trpc/client'
import type { inferRouterOutputs } from '@trpc/server'
import type {
  AccountSummaryDto,
  AppRouter,
  CategoryRuleDto,
  IbkrConnectionDto,
  LiveQuerySnapshot,
  TransactionItemDto,
  TransactionPageCursor,
} from '@famfin/backend'
import type { RawIngestionProvider } from '@famfin/shared'

export type RouterOutputs = inferRouterOutputs<AppRouter>
export type PortfolioOverviewData =
  RouterOutputs['investments']['getPortfolioOverview']

interface FamFinTrpcBridge {
  request: (payload: {
    type: 'query' | 'mutation'
    path: string
    input: unknown
  }) => Promise<
    | { ok: true; data: unknown }
    | { ok: false; code: string; message: string }
  >
  subscribe: (payload: { id: string; path: string; input: unknown }) => void
  unsubscribe: (id: string) => void
  onSubscriptionEvent: (
    cb: (
      event:
        | { id: string; kind: 'data'; data: unknown }
        | { id: string; kind: 'error'; message: string; code: string }
        | { id: string; kind: 'complete' },
    ) => void,
  ) => () => void
}

function getTrpcBridge(): FamFinTrpcBridge {
  const bridge = (window as unknown as { famfinTrpc?: FamFinTrpcBridge })
    .famfinTrpc
  if (!bridge) {
    throw new Error('FamFin tRPC IPC bridge is not available')
  }
  return bridge
}

let nextSubSeq = 1
const subHandlers = new Map<
  string,
  {
    onData: (data: unknown) => void
    onError: (err: Error) => void
    onComplete: () => void
  }
>()
let listenerRegistered = false

function ensureSubscriptionListener() {
  if (listenerRegistered) return
  listenerRegistered = true
  getTrpcBridge().onSubscriptionEvent((event) => {
    const handler = subHandlers.get(event.id)
    if (!handler) return
    if (event.kind === 'data') {
      handler.onData(event.data)
    } else if (event.kind === 'error') {
      subHandlers.delete(event.id)
      handler.onError(new TRPCClientError(event.message))
    } else {
      subHandlers.delete(event.id)
      handler.onComplete()
    }
  })
}

function electronIpcLink(): TRPCLink<AppRouter> {
  return () =>
    ({ op }) =>
      observable((observer) => {
        const bridge = getTrpcBridge()

        if (op.type === 'subscription') {
          ensureSubscriptionListener()
          const id = `sub_${nextSubSeq++}`
          subHandlers.set(id, {
            onData: (data) => {
              observer.next({ result: { type: 'data', data } })
            },
            onError: (err) => {
              observer.error(TRPCClientError.from(err))
            },
            onComplete: () => {
              observer.complete()
            },
          })
          bridge.subscribe({ id, path: op.path, input: op.input })
          return () => {
            subHandlers.delete(id)
            bridge.unsubscribe(id)
          }
        }

        let cancelled = false
        void bridge
          .request({
            type: op.type,
            path: op.path,
            input: op.input,
          })
          .then((res) => {
            if (cancelled) return
            if (res.ok) {
              observer.next({ result: { type: 'data', data: res.data } })
              observer.complete()
            } else {
              observer.error(new TRPCClientError(res.message))
            }
          })
          .catch((err) => {
            if (cancelled) return
            observer.error(
              TRPCClientError.from(
                err instanceof Error ? err : new Error(String(err)),
              ),
            )
          })

        return () => {
          cancelled = true
        }
      })
}

export const trpc = createTRPCClient<AppRouter>({
  links: [electronIpcLink()],
})

export const backendKeys = {
  all: ['backend'] as const,
  accounts: ['backend', 'accounts'] as const,
  transactions: (params: Record<string, unknown>) =>
    ['backend', 'transactions', params] as const,
  transactionsPage: (params: Record<string, unknown>) =>
    ['backend', 'transactionsPage', params] as const,
  stats: (params: Record<string, unknown>) =>
    ['backend', 'stats', params] as const,
  rules: ['backend', 'rules'] as const,
  portfolio: ['backend', 'portfolio'] as const,
  ibkrConnection: ['backend', 'ibkrConnection'] as const,
}

export function useAccounts() {
  const queryClient = useQueryClient()
  const query = useQuery<Array<AccountSummaryDto>>({
    queryKey: backendKeys.accounts,
    queryFn: () => trpc.ledger.listAccounts.query(),
    staleTime: Infinity,
  })

  useEffect(() => {
    const sub = trpc.ledger.liveAccounts.subscribe(undefined, {
      onData(snapshot: LiveQuerySnapshot<Array<AccountSummaryDto>>) {
        queryClient.setQueryData(backendKeys.accounts, snapshot.data)
      },
    })
    return () => sub.unsubscribe()
  }, [queryClient])

  return query
}

export function useTransactions(
  params: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
    category?: string
    search?: string
    limit?: number
  } = {},
) {
  const queryClient = useQueryClient()
  const key = backendKeys.transactions(params)
  const serialized = JSON.stringify(params)

  const query = useQuery<Array<TransactionItemDto>>({
    queryKey: key,
    queryFn: () => trpc.ledger.listTransactions.query(params),
    staleTime: Infinity,
  })

  useEffect(() => {
    const parsed = JSON.parse(serialized) as typeof params
    const sub = trpc.ledger.liveTransactions.subscribe(parsed, {
      onData(snapshot: LiveQuerySnapshot<Array<TransactionItemDto>>) {
        queryClient.setQueryData(backendKeys.transactions(parsed), snapshot.data)
      },
    })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized, queryClient])

  return query
}

export function useTransactionStats(
  params: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
  } = {},
) {
  const queryClient = useQueryClient()
  const key = backendKeys.stats(params)
  const serialized = JSON.stringify(params)

  const query = useQuery<{ totalCount: number }>({
    queryKey: key,
    queryFn: () => trpc.ledger.getTransactionStats.query(params),
    staleTime: Infinity,
  })

  useEffect(() => {
    const parsed = JSON.parse(serialized) as typeof params
    const sub = trpc.ledger.liveTransactionStats.subscribe(parsed, {
      onData(snapshot: LiveQuerySnapshot<{ totalCount: number }>) {
        queryClient.setQueryData(backendKeys.stats(parsed), snapshot.data)
      },
    })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized, queryClient])

  return query
}

export function useCategoryRules() {
  const queryClient = useQueryClient()
  const query = useQuery<Array<CategoryRuleDto>>({
    queryKey: backendKeys.rules,
    queryFn: () => trpc.ledger.listCategoryRules.query(),
    staleTime: Infinity,
  })

  useEffect(() => {
    const sub = trpc.ledger.liveCategoryRules.subscribe(undefined, {
      onData(snapshot: LiveQuerySnapshot<Array<CategoryRuleDto>>) {
        queryClient.setQueryData(backendKeys.rules, snapshot.data)
      },
    })
    return () => sub.unsubscribe()
  }, [queryClient])

  return query
}

export function usePortfolioOverview() {
  const queryClient = useQueryClient()
  const query = useQuery<PortfolioOverviewData>({
    queryKey: backendKeys.portfolio,
    queryFn: () => trpc.investments.getPortfolioOverview.query(),
    staleTime: Infinity,
  })

  useEffect(() => {
    const sub = trpc.investments.livePortfolioOverview.subscribe(undefined, {
      onData(snapshot) {
        queryClient.setQueryData(backendKeys.portfolio, snapshot.data)
      },
    })
    return () => sub.unsubscribe()
  }, [queryClient])

  return query
}

export function useIbkrConnection() {
  const queryClient = useQueryClient()
  const query = useQuery<IbkrConnectionDto | null>({
    queryKey: backendKeys.ibkrConnection,
    queryFn: () => trpc.investments.getIbkrConnection.query(),
    staleTime: Infinity,
  })

  useEffect(() => {
    const sub = trpc.investments.liveIbkrConnection.subscribe(undefined, {
      onData(snapshot: LiveQuerySnapshot<IbkrConnectionDto | null>) {
        queryClient.setQueryData(backendKeys.ibkrConnection, snapshot.data)
      },
    })
    return () => sub.unsubscribe()
  }, [queryClient])

  return query
}

/**
 * Live keyset-paginated transactions hook powered by TanStack Query's
 * useInfiniteQuery + backend revision subscription for automatic refresh.
 */
export function usePaginatedTransactions(
  params: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
    category?: string
    search?: string
  },
  initialNumItems = 50,
) {
  const queryClient = useQueryClient()
  const key = backendKeys.transactionsPage(params)

  const infinite = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as TransactionPageCursor | null,
    queryFn: ({ pageParam }) =>
      trpc.ledger.listTransactionsPage.query({
        ...params,
        cursor: pageParam,
        limit: initialNumItems,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.isDone ? undefined : lastPage.nextCursor,
  })

  // Refresh paginated pages whenever any backend write transaction commits.
  useEffect(() => {
    let seenInitial = false
    const sub = trpc.ledger.onRevision.subscribe(undefined, {
      onData() {
        if (!seenInitial) {
          seenInitial = true
          return
        }
        void queryClient.invalidateQueries({ queryKey: key })
      },
    })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(params), queryClient])

  const results: Array<TransactionItemDto> =
    infinite.data?.pages.flatMap((p) => p.page) ?? []

  const status: 'LoadingFirstPage' | 'CanLoadMore' | 'LoadingMore' | 'Exhausted' =
    infinite.isLoading
      ? 'LoadingFirstPage'
      : infinite.isFetchingNextPage
        ? 'LoadingMore'
        : infinite.hasNextPage
          ? 'CanLoadMore'
          : 'Exhausted'

  return {
    results,
    status,
    loadMore: () => {
      if (infinite.hasNextPage && !infinite.isFetchingNextPage) {
        void infinite.fetchNextPage()
      }
    },
  }
}

export function useUpdateTransactionHousehold() {
  return useMutation({
    mutationFn: (input: {
      transactionId: string
      category?: string
      notes?: string
      excluded?: boolean
      applyToSimilar?: boolean
    }) => trpc.ledger.updateTransactionHousehold.mutate(input),
  })
}

export function useReclassifyTransactions() {
  return useMutation({
    mutationFn: () => trpc.ledger.reclassifyHouseholdTransactions.mutate(),
  })
}

export function useDeleteCategoryRule() {
  return useMutation({
    mutationFn: (ruleId: string) =>
      trpc.ledger.deleteCategoryRule.mutate({ ruleId }),
  })
}

export function useUpsertEquityGrant() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.investments.upsertEquityGrant.mutate>[0],
    ) => trpc.investments.upsertEquityGrant.mutate(input),
  })
}

export function useSaveIbkrConnection() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.investments.saveIbkrConnection.mutate>[0],
    ) => trpc.investments.saveIbkrConnection.mutate(input),
  })
}

export function useTriggerIbkrSync() {
  return useMutation({
    mutationFn: () => trpc.investments.triggerIbkrSync.mutate(),
  })
}

export function useUploadInvestmentExport() {
  return useMutation({
    mutationFn: (
      input: Parameters<
        typeof trpc.investments.uploadInvestmentExport.mutate
      >[0],
    ) => trpc.investments.uploadInvestmentExport.mutate(input),
  })
}
