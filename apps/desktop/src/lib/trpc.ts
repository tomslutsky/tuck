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
  TRPC_ERROR_CODE_KEY,
  TRPC_ERROR_CODE_NUMBER,
} from '@trpc/server/rpc'
import type {
  AccountSummaryDto,
  AppRouter,
  CardSettlementDiscrepanciesDto,
  CategoryRuleDto,
  CommitDomain,
  CommitEvent,
  CompareScenariosInput,
  DataSourceSummaryDto,
  IbkrConnectionDto,
  ManualAssetsListDto,
  MonthlyCashFlowDto,
  MonthlySpendingSummaryDto,
  NetWealthBreakdownDto,
  NetWealthInput,
  PensionOverviewDto,
  PlanningProfileDto,
  ProviderConnectionDto,
  RecurringChargesResultDto,
  ScenarioComparisonDto,
  ScenarioDto,
  SetupHealthCheckDto,
  SimulateTaxInput,
  TaxEarnerDto,
  TransactionItemDto,
  TransactionPageCursor,
  VisitDiffDto,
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
    { ok: true; data: unknown } | { ok: false; code: string; message: string }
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

function getTrpcBridge() {
  const bridge = (window as unknown as { famfinTrpc?: FamFinTrpcBridge })
    .famfinTrpc
  if (!bridge) {
    throw new Error('Tuck tRPC IPC bridge is not available')
  }
  return bridge
}

const TRPC_ERROR_META_BY_CODE: Partial<
  Record<
    TRPC_ERROR_CODE_KEY,
    { jsonRpcCode: TRPC_ERROR_CODE_NUMBER; httpStatus: number }
  >
> = {
  BAD_REQUEST: { jsonRpcCode: -32600, httpStatus: 400 },
  UNAUTHORIZED: { jsonRpcCode: -32001, httpStatus: 401 },
  FORBIDDEN: { jsonRpcCode: -32003, httpStatus: 403 },
  NOT_FOUND: { jsonRpcCode: -32004, httpStatus: 404 },
  TIMEOUT: { jsonRpcCode: -32008, httpStatus: 408 },
  CONFLICT: { jsonRpcCode: -32009, httpStatus: 409 },
  PRECONDITION_FAILED: { jsonRpcCode: -32012, httpStatus: 412 },
  PAYLOAD_TOO_LARGE: { jsonRpcCode: -32013, httpStatus: 413 },
  UNPROCESSABLE_CONTENT: { jsonRpcCode: -32022, httpStatus: 422 },
  TOO_MANY_REQUESTS: { jsonRpcCode: -32029, httpStatus: 429 },
  INTERNAL_SERVER_ERROR: { jsonRpcCode: -32603, httpStatus: 500 },
  BAD_GATEWAY: { jsonRpcCode: -32603, httpStatus: 502 },
  SERVICE_UNAVAILABLE: { jsonRpcCode: -32603, httpStatus: 503 },
}

function createTrpcClientError(message: string, code: string, path?: string) {
  const errorCode = code as TRPC_ERROR_CODE_KEY
  const meta = TRPC_ERROR_META_BY_CODE[errorCode] ?? {
    jsonRpcCode: -32603 as TRPC_ERROR_CODE_NUMBER,
    httpStatus: 500,
  }
  return new TRPCClientError<AppRouter>(message, {
    result: {
      error: {
        code: meta.jsonRpcCode,
        message,
        data: {
          code: errorCode,
          httpStatus: meta.httpStatus,
          path,
        },
      },
    },
  })
}

let nextSubSeq = 1
const subHandlers = new Map<
  string,
  {
    path: string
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
      handler.onError(
        createTrpcClientError(event.message, event.code, handler.path),
      )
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
            path: op.path,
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
              observer.error(
                createTrpcClientError(res.message, res.code, op.path),
              )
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
  recurring: ['backend', 'recurring'] as const,
  manualAssets: ['backend', 'manualAssets'] as const,
  portfolio: ['backend', 'portfolio'] as const,
  ibkrConnection: ['backend', 'ibkrConnection'] as const,
  pension: ['backend', 'pension'] as const,
  monthlySpending: (month?: string) =>
    ['backend', 'monthlySpending', month ?? 'current'] as const,
  monthlyCashFlow: (month?: string) =>
    ['backend', 'monthlyCashFlow', month ?? 'current'] as const,
  cardDiscrepancies: (month?: string) =>
    ['backend', 'cardDiscrepancies', month ?? 'rolling'] as const,
  cashflowEarmarks: ['backend', 'cashflowEarmarks'] as const,
  planningProfile: ['backend', 'planningProfile'] as const,
  taxEarners: ['backend', 'taxEarners'] as const,
  netWealth: (params?: NetWealthInput) =>
    ['backend', 'netWealth', params ?? {}] as const,
  simulateTax: (params?: SimulateTaxInput) =>
    ['backend', 'simulateTax', params ?? {}] as const,
  scenarios: ['backend', 'scenarios'] as const,
  scenarioComparison: (params?: CompareScenariosInput) =>
    ['backend', 'scenarioComparison', params ?? {}] as const,
  assistantThreads: ['backend', 'assistantThreads'] as const,
  assistantThread: (threadId: string) =>
    ['backend', 'assistantThread', threadId] as const,
  visitDiff: ['backend', 'visitDiff'] as const,
  dataSources: ['backend', 'dataSources'] as const,
  connections: ['backend', 'connections'] as const,
  connection: (connectionId: string) =>
    ['backend', 'connection', connectionId] as const,
  setupHealthCheck: ['backend', 'setupHealthCheck'] as const,
}

const DOMAIN_QUERY_KEYS: Record<
  CommitDomain,
  ReadonlyArray<ReadonlyArray<unknown>>
> = {
  assistant: [
    ['backend', 'assistantThreads'],
    ['backend', 'assistantThread'],
  ],
  ledger: [
    ['backend', 'accounts'],
    ['backend', 'transactions'],
    ['backend', 'transactionsPage'],
    ['backend', 'stats'],
    ['backend', 'rules'],
    ['backend', 'recurring'],
    ['backend', 'manualAssets'],
    ['backend', 'monthlySpending'],
    ['backend', 'monthlyCashFlow'],
    ['backend', 'cardDiscrepancies'],
    ['backend', 'netWealth'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
    ['backend', 'setupHealthCheck'],
  ],
  cashflow: [
    ['backend', 'monthlyCashFlow'],
    ['backend', 'cardDiscrepancies'],
    ['backend', 'cashflowEarmarks'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
    ['backend', 'setupHealthCheck'],
  ],
  investments: [
    ['backend', 'portfolio'],
    ['backend', 'ibkrConnection'],
    ['backend', 'netWealth'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
    ['backend', 'setupHealthCheck'],
  ],
  pension: [
    ['backend', 'pension'],
    ['backend', 'netWealth'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
    ['backend', 'setupHealthCheck'],
  ],
  planning: [
    ['backend', 'planningProfile'],
    ['backend', 'taxEarners'],
    ['backend', 'simulateTax'],
    ['backend', 'netWealth'],
    ['backend', 'scenarios'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
  ],
  fx: [
    ['backend', 'portfolio'],
    ['backend', 'recurring'],
    ['backend', 'manualAssets'],
    ['backend', 'netWealth'],
    ['backend', 'scenarioComparison'],
    ['backend', 'visitDiff'],
    ['backend', 'setupHealthCheck'],
  ],
  visitDiff: [['backend', 'visitDiff']],
  sync: [backendKeys.all],
}

const RESUBSCRIBE_BASE_MS = 250
const RESUBSCRIBE_MAX_MS = 5000

/**
 * Opens one global subscription to `sync.onRevision` with automatic backoff
 * resubscription on error/complete and domain-scoped TanStack Query invalidation.
 */
export function useBackendSync() {
  const queryClient = useQueryClient()

  useEffect(() => {
    let disposed = false
    let lastRevision = -1
    let retryAttempt = 0
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let currentSub: { unsubscribe: () => void } | null = null

    const invalidateForDomains = (domains?: ReadonlyArray<CommitDomain>) => {
      if (!domains || domains.length === 0) {
        void queryClient.invalidateQueries({ queryKey: backendKeys.all })
        return
      }
      const keysToInvalidate: Array<ReadonlyArray<unknown>> = []
      const seen = new Set<string>()
      for (const domain of domains) {
        const mapped = DOMAIN_QUERY_KEYS[domain]
        if (!mapped) {
          void queryClient.invalidateQueries({ queryKey: backendKeys.all })
          return
        }
        for (const key of mapped) {
          const serialized = JSON.stringify(key)
          if (!seen.has(serialized)) {
            seen.add(serialized)
            keysToInvalidate.push(key)
          }
        }
      }
      for (const queryKey of keysToInvalidate) {
        void queryClient.invalidateQueries({ queryKey })
      }
    }

    const scheduleResubscribe = () => {
      if (disposed || retryTimer !== null) return
      const delay = Math.min(
        RESUBSCRIBE_MAX_MS,
        RESUBSCRIBE_BASE_MS * 2 ** retryAttempt,
      )
      retryAttempt += 1
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (disposed) return
        if (lastRevision >= 0) {
          void queryClient.invalidateQueries({ queryKey: backendKeys.all })
        }
        connect()
      }, delay)
    }

    const connect = () => {
      if (disposed) return
      currentSub = trpc.sync.onRevision.subscribe(undefined, {
        onData(event: CommitEvent) {
          retryAttempt = 0
          if (event.revision > lastRevision) {
            lastRevision = event.revision
            invalidateForDomains(event.domains)
          }
        },
        onError() {
          currentSub = null
          scheduleResubscribe()
        },
        onComplete() {
          currentSub = null
          scheduleResubscribe()
        },
      })
    }

    connect()

    return () => {
      disposed = true
      if (retryTimer !== null) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
      currentSub?.unsubscribe()
      currentSub = null
    }
  }, [queryClient])
}

export function BackendLiveSync() {
  useBackendSync()
  return null
}

export function useAccounts() {
  return useQuery<Array<AccountSummaryDto>>({
    queryKey: backendKeys.accounts,
    queryFn: () => trpc.ledger.listAccounts.query(),
    staleTime: Infinity,
  })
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
  return useQuery<Array<TransactionItemDto>>({
    queryKey: backendKeys.transactions(params),
    queryFn: () => trpc.ledger.listTransactions.query(params),
    staleTime: Infinity,
  })
}

export function useTransactionStats(
  params: {
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
  } = {},
) {
  return useQuery<{ totalCount: number }>({
    queryKey: backendKeys.stats(params),
    queryFn: () => trpc.ledger.getTransactionStats.query(params),
    staleTime: Infinity,
  })
}

export function useCategoryRules() {
  return useQuery<Array<CategoryRuleDto>>({
    queryKey: backendKeys.rules,
    queryFn: () => trpc.ledger.listCategoryRules.query(),
    staleTime: Infinity,
  })
}

export function useRecurringCharges() {
  return useQuery<RecurringChargesResultDto>({
    queryKey: backendKeys.recurring,
    queryFn: () => trpc.ledger.listRecurring.query(),
    staleTime: Infinity,
  })
}

export function useSetRecurringOverride() {
  return useMutation({
    mutationFn: (input: {
      merchantKey: string
      kindOverride?: 'subscription' | 'fixed_bill' | null
      dismissed?: boolean
    }) => trpc.ledger.setRecurringOverride.mutate(input),
  })
}

export function useRestoreDismissedRecurring() {
  return useMutation({
    mutationFn: () => trpc.ledger.restoreDismissedRecurring.mutate(),
  })
}

export function useManualAssets() {
  return useQuery<ManualAssetsListDto>({
    queryKey: backendKeys.manualAssets,
    queryFn: () => trpc.ledger.listManualAssets.query(),
    staleTime: Infinity,
  })
}

export function useUpsertManualAsset() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.ledger.upsertManualAsset.mutate>[0],
    ) => trpc.ledger.upsertManualAsset.mutate(input),
  })
}

export function useDeleteManualAsset() {
  return useMutation({
    mutationFn: (id: string) => trpc.ledger.deleteManualAsset.mutate({ id }),
  })
}

export function usePortfolioOverview() {
  return useQuery<PortfolioOverviewData>({
    queryKey: backendKeys.portfolio,
    queryFn: () => trpc.investments.getPortfolioOverview.query(),
    staleTime: Infinity,
  })
}

export function useIbkrConnection() {
  return useQuery<IbkrConnectionDto | null>({
    queryKey: backendKeys.ibkrConnection,
    queryFn: () => trpc.investments.getIbkrConnection.query(),
    staleTime: Infinity,
  })
}

export function usePaginatedTransactions(
  params: {
    month?: string
    provider?: RawIngestionProvider
    accountNumber?: string
    status?: 'completed' | 'pending'
    category?: string
    search?: string
  },
  initialNumItems = 50,
) {
  const infinite = useInfiniteQuery({
    queryKey: backendKeys.transactionsPage(params),
    initialPageParam: null as TransactionPageCursor | null,
    queryFn: ({ pageParam }) =>
      trpc.ledger.listTransactionsPage.query({
        ...params,
        cursor: pageParam,
        limit: initialNumItems,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.isDone ? undefined : lastPage.nextCursor,
    staleTime: Infinity,
  })

  const results: Array<TransactionItemDto> =
    infinite.data?.pages.flatMap((p) => p.page) ?? []

  const status:
    'LoadingFirstPage' | 'CanLoadMore' | 'LoadingMore' | 'Exhausted' =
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

export function usePensionOverview() {
  return useQuery<PensionOverviewDto>({
    queryKey: backendKeys.pension,
    queryFn: () => trpc.pension.getOverview.query(),
    staleTime: Infinity,
  })
}

export function useMonthlySpendingSummary(month?: string) {
  return useQuery<MonthlySpendingSummaryDto>({
    queryKey: backendKeys.monthlySpending(month),
    queryFn: () => trpc.ledger.getMonthlySpendingSummary.query({ month }),
    staleTime: Infinity,
  })
}

export function useMonthlyCashFlow(month?: string) {
  return useQuery<MonthlyCashFlowDto>({
    queryKey: backendKeys.monthlyCashFlow(month),
    queryFn: () => trpc.cashflow.getMonthlyCashFlow.query({ month }),
    staleTime: Infinity,
  })
}

export function useCardDiscrepancies(month?: string) {
  return useQuery<CardSettlementDiscrepanciesDto>({
    queryKey: backendKeys.cardDiscrepancies(month),
    queryFn: () =>
      trpc.cashflow.getCardDiscrepancies.query(month ? { month } : undefined),
    staleTime: Infinity,
  })
}

export function useCashflowEarmarks() {
  return useQuery({
    queryKey: backendKeys.cashflowEarmarks,
    queryFn: () => trpc.cashflow.listEarmarks.query(),
    staleTime: Infinity,
  })
}

export function usePlanningProfile() {
  return useQuery<PlanningProfileDto>({
    queryKey: backendKeys.planningProfile,
    queryFn: () => trpc.planning.getProfile.query(),
    staleTime: Infinity,
  })
}

export function useUpdatePlanningProfile() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.planning.updateProfile.mutate>[0],
    ) => trpc.planning.updateProfile.mutate(input),
  })
}

export function useNetWealthBreakdown(params?: NetWealthInput) {
  return useQuery<NetWealthBreakdownDto>({
    queryKey: backendKeys.netWealth(params),
    queryFn: () => trpc.planning.getNetWealth.query(params),
    staleTime: Infinity,
  })
}

export function useSimulateTax(params?: SimulateTaxInput, enabled = true) {
  return useQuery({
    queryKey: backendKeys.simulateTax(params),
    queryFn: () => trpc.planning.simulateTax.query(params),
    enabled,
    staleTime: Infinity,
  })
}

export function useTaxEarners() {
  return useQuery<Array<TaxEarnerDto>>({
    queryKey: backendKeys.taxEarners,
    queryFn: () => trpc.planning.listTaxEarners.query(),
    staleTime: Infinity,
  })
}

export function useUpsertTaxEarner() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.planning.upsertTaxEarner.mutate>[0],
    ) => trpc.planning.upsertTaxEarner.mutate(input),
  })
}

export function useDeleteTaxEarner() {
  return useMutation({
    mutationFn: (id: string) => trpc.planning.deleteTaxEarner.mutate({ id }),
  })
}

export function useParsePayslipPdf() {
  return useMutation({
    mutationFn: (base64Pdf: string) =>
      trpc.planning.parsePayslipPdf.mutate({ base64Pdf }),
  })
}

export function useScenarios() {
  return useQuery<Array<ScenarioDto>>({
    queryKey: backendKeys.scenarios,
    queryFn: () => trpc.planning.listScenarios.query(),
    staleTime: Infinity,
  })
}

export function useScenarioComparison(params?: CompareScenariosInput) {
  return useQuery<ScenarioComparisonDto>({
    queryKey: backendKeys.scenarioComparison(params),
    queryFn: () => trpc.planning.compareScenarios.query(params),
    staleTime: Infinity,
  })
}

export function useUpsertScenario() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.planning.upsertScenario.mutate>[0],
    ) => trpc.planning.upsertScenario.mutate(input),
  })
}

export function useDeleteScenario() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.planning.deleteScenario.mutate>[0],
    ) => trpc.planning.deleteScenario.mutate(input),
  })
}

export function useUpdateCashflowSettings() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.cashflow.updateSettings.mutate>[0],
    ) => trpc.cashflow.updateSettings.mutate(input),
  })
}

export function useSetCategoryTarget() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.cashflow.setCategoryTarget.mutate>[0],
    ) => trpc.cashflow.setCategoryTarget.mutate(input),
  })
}

export function useUpsertCashflowEarmark() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.cashflow.upsertEarmark.mutate>[0],
    ) => trpc.cashflow.upsertEarmark.mutate(input),
  })
}

export function useSetEarmarkMonthOverride() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.cashflow.setEarmarkMonthOverride.mutate>[0],
    ) => trpc.cashflow.setEarmarkMonthOverride.mutate(input),
  })
}

export function useDeleteCashflowEarmark() {
  return useMutation({
    mutationFn: (earmarkId: string) =>
      trpc.cashflow.deleteEarmark.mutate({ earmarkId }),
  })
}

export function useUpdateTransactionHousehold() {
  return useMutation({
    mutationFn: (input: {
      transactionId: string
      category?: string
      notes?: string
      excluded?: boolean
      oneOff?: boolean
      earmarkId?: string | null
      applyToSimilar?: boolean
    }) => trpc.ledger.updateTransactionHousehold.mutate(input),
  })
}

export function useBatchUpdateTransactions() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.ledger.batchUpdateTransactions.mutate>[0],
    ) => trpc.ledger.batchUpdateTransactions.mutate(input),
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

export function useRefreshMarketData() {
  return useMutation({
    mutationFn: async () => {
      const [fx, quotes] = await Promise.all([
        trpc.fx.syncBoiRates.mutate(),
        trpc.fx.syncSymbolPrices.mutate(),
      ])
      return { fx, quotes }
    },
  })
}

export function useUploadMasleka() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.pension.uploadMasleka.mutate>[0],
    ) => trpc.pension.uploadMasleka.mutate(input),
  })
}

export function useIngestFamfinBatch() {
  return useMutation({
    mutationFn: (batch: Parameters<typeof trpc.sync.ingestBatch.mutate>[0]) =>
      trpc.sync.ingestBatch.mutate(batch),
  })
}

export function useParseXlsxTable() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.sync.parseXlsxTable.mutate>[0],
    ) => trpc.sync.parseXlsxTable.mutate(input),
  })
}

export function useAssistantThreads() {
  return useQuery({
    queryKey: backendKeys.assistantThreads,
    queryFn: () => trpc.assistant.listThreads.query(),
    staleTime: Infinity,
  })
}

export function useAssistantThread(threadId: string | null) {
  return useQuery({
    queryKey: threadId
      ? backendKeys.assistantThread(threadId)
      : (['backend', 'assistantThread', 'none'] as const),
    queryFn: () =>
      threadId ? trpc.assistant.getThread.query({ threadId }) : null,
    enabled: Boolean(threadId),
    staleTime: Infinity,
  })
}

export function useAppendAssistantTurn() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.assistant.appendTurn.mutate>[0],
    ) => trpc.assistant.appendTurn.mutate(input),
  })
}

export function useFinalizeAssistantMessage() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.assistant.finalizeMessage.mutate>[0],
    ) => trpc.assistant.finalizeMessage.mutate(input),
  })
}

export function useDeleteAssistantThread() {
  return useMutation({
    mutationFn: (threadId: string) =>
      trpc.assistant.deleteThread.mutate({ threadId }),
  })
}

export function useUpdateProposalResolution() {
  return useMutation({
    mutationFn: (
      input: Parameters<
        typeof trpc.assistant.updateProposalResolution.mutate
      >[0],
    ) => trpc.assistant.updateProposalResolution.mutate(input),
  })
}

export function useApplyProposal() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.proposals.execute.mutate>[0],
    ) => trpc.proposals.execute.mutate(input),
  })
}

export function useUndoProposal() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.proposals.undo.mutate>[0],
    ) => trpc.proposals.undo.mutate(input),
  })
}

export function useVisitDiff() {
  return useQuery<VisitDiffDto>({
    queryKey: backendKeys.visitDiff,
    queryFn: () => trpc.visitDiff.get.query(),
    staleTime: Infinity,
  })
}

export function useAcknowledgeVisitDiff() {
  return useMutation({
    mutationFn: () => trpc.visitDiff.acknowledge.mutate(),
  })
}

export function useDataSources() {
  return useQuery<Array<DataSourceSummaryDto>>({
    queryKey: backendKeys.dataSources,
    queryFn: () => trpc.sources.list.query(),
    staleTime: Infinity,
  })
}

export function useRemoveDataSource() {
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.sources.removeSource.mutate>[0],
    ) => trpc.sources.removeSource.mutate(input),
  })
}

export function useDeleteIngestionBatch() {
  return useMutation({
    mutationFn: (batchRowId: string) =>
      trpc.sources.deleteBatch.mutate({ batchRowId }),
  })
}

export function useSetupHealthCheck() {
  return useQuery<SetupHealthCheckDto>({
    queryKey: backendKeys.setupHealthCheck,
    queryFn: () => trpc.healthCheck.get.query(),
    staleTime: Infinity,
  })
}

export function useProviderConnections(input?: {
  provider?: string
  enabledOnly?: boolean
}) {
  return useQuery<Array<ProviderConnectionDto>>({
    queryKey: input
      ? [...backendKeys.connections, input]
      : backendKeys.connections,
    queryFn: () => trpc.connections.list.query(input),
    staleTime: Infinity,
  })
}

export function useProviderConnection(connectionId: string) {
  return useQuery<ProviderConnectionDto | null>({
    queryKey: backendKeys.connection(connectionId),
    queryFn: () => trpc.connections.get.query({ connectionId }),
    staleTime: Infinity,
    enabled: connectionId.length > 0,
  })
}

export function useCreateConnection() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.connections.create.mutate>[0],
    ) => trpc.connections.create.mutate(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: backendKeys.connections })
    },
  })
}

export function useUpdateConnection() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.connections.update.mutate>[0],
    ) => trpc.connections.update.mutate(input),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: backendKeys.connections })
      void queryClient.invalidateQueries({
        queryKey: backendKeys.connection(updated.id),
      })
    },
  })
}
