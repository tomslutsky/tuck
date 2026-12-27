import { initTRPC } from '@trpc/server'
import type { z } from 'zod'
import type { BlobStore } from './blobStore.ts'
import type { BackendDatabase, BackendDrizzleDb } from './db.ts'
import type { FxRatesService } from './fxRatesService.ts'
import type { HouseholdService } from './householdService.ts'
import type { IbkrFlexService } from './ibkrFlexService.ts'
import type { InvestmentsService } from './investmentsService.ts'
import type { LedgerService } from './ledgerService.ts'
import type { PensionService } from './pensionService.ts'
import type { ReconciliationService } from './reconciliationService.ts'
import type { BackendSecretStore } from './secretStore.ts'
import type { SyncPlanService } from './syncPlanService.ts'

export interface BackendContext {
  backendDb: BackendDatabase
  blobs: BlobStore
  secrets: BackendSecretStore
  fetch: typeof fetch
  household: HouseholdService
  ledger: LedgerService
  reconciliation: ReconciliationService
  syncPlan: SyncPlanService
  investments: InvestmentsService
  fxRates: FxRatesService
  ibkrFlex: IbkrFlexService
  pension: PensionService
}

export type ReadOnlyDrizzleDb = Pick<
  BackendDrizzleDb,
  'select' | 'selectDistinct' | 'query' | '$with'
>

export interface QueryCtx {
  readonly db: ReadOnlyDrizzleDb
  readonly householdId: string
  readonly household: Pick<
    HouseholdService,
    'ensureLocalHousehold' | 'getHouseholdId'
  >
  readonly ledger: Pick<
    LedgerService,
    | 'listAccounts'
    | 'listTransactions'
    | 'listTransactionsPage'
    | 'getTransactionStats'
    | 'getMonthlySpendingSummary'
    | 'listCategoryRules'
  >
  readonly investments: Pick<
    InvestmentsService,
    'getPortfolioOverview' | 'getIbkrConnection'
  >
  readonly pension: Pick<PensionService, 'getOverview'>
  readonly syncPlan: Pick<SyncPlanService, 'computeSyncPlan'>
}

export interface MutationCtx {
  readonly db: BackendDrizzleDb
  readonly householdId: string
  readonly blobs: BlobStore
  readonly household: HouseholdService
  readonly ledger: LedgerService
  readonly reconciliation: ReconciliationService
  readonly syncPlan: SyncPlanService
  readonly investments: Omit<InvestmentsService, 'saveIbkrConnection'>
  readonly pension: PensionService
}

export interface ActionCtx {
  readonly fetch: typeof fetch
  readonly secrets: BackendSecretStore
  readonly blobs: BlobStore
  readonly householdId: string
  readonly ibkrFlex: IbkrFlexService
  readonly fxRates: FxRatesService
  readonly investments: Pick<InvestmentsService, 'saveIbkrConnection'>
  readonly runQuery: <T>(fn: (ctx: QueryCtx) => T) => T
  readonly runMutation: <T>(
    fn: (ctx: MutationCtx) => T extends PromiseLike<unknown> ? never : T,
  ) => T
}

const FORBIDDEN_READ_ONLY_DB_PROPS = new Set<string | symbol>([
  'insert',
  'update',
  'delete',
  'transaction',
  'run',
  'batch',
  'execute',
])

function createReadOnlyDb(db: BackendDrizzleDb): ReadOnlyDrizzleDb {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (FORBIDDEN_READ_ONLY_DB_PROPS.has(prop)) {
        throw new Error(
          `Write operation "${String(prop)}" is not permitted inside a query context`,
        )
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  }) as unknown as ReadOnlyDrizzleDb
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

function assertSyncMutationResult(value: unknown): void {
  if (isPromiseLike(value)) {
    throw new Error(
      'Mutation handlers must be synchronous so SQLite write locks are never held across async I/O. Use action() for async external I/O.',
    )
  }
}

export function createQueryCtx(ctx: BackendContext): QueryCtx {
  return {
    db: createReadOnlyDb(ctx.backendDb.db),
    householdId: ctx.household.getHouseholdId(),
    household: {
      ensureLocalHousehold: ctx.household.ensureLocalHousehold,
      getHouseholdId: ctx.household.getHouseholdId,
    },
    ledger: {
      listAccounts: ctx.ledger.listAccounts,
      listTransactions: ctx.ledger.listTransactions,
      listTransactionsPage: ctx.ledger.listTransactionsPage,
      getTransactionStats: ctx.ledger.getTransactionStats,
      getMonthlySpendingSummary: ctx.ledger.getMonthlySpendingSummary,
      listCategoryRules: ctx.ledger.listCategoryRules,
    },
    investments: {
      getPortfolioOverview: ctx.investments.getPortfolioOverview,
      getIbkrConnection: ctx.investments.getIbkrConnection,
    },
    pension: {
      getOverview: ctx.pension.getOverview,
    },
    syncPlan: {
      computeSyncPlan: ctx.syncPlan.computeSyncPlan,
    },
  }
}

export function createMutationCtx(
  ctx: BackendContext,
  txDb: BackendDrizzleDb,
): MutationCtx {
  const { saveIbkrConnection: _omitted, ...dbInvestments } = ctx.investments
  return {
    db: txDb,
    householdId: ctx.household.getHouseholdId(),
    blobs: ctx.blobs,
    household: ctx.household,
    ledger: ctx.ledger,
    reconciliation: ctx.reconciliation,
    syncPlan: ctx.syncPlan,
    investments: dbInvestments,
    pension: ctx.pension,
  }
}

export function createActionCtx(ctx: BackendContext): ActionCtx {
  return {
    fetch: ctx.fetch,
    secrets: ctx.secrets,
    blobs: ctx.blobs,
    householdId: ctx.household.getHouseholdId(),
    ibkrFlex: ctx.ibkrFlex,
    fxRates: ctx.fxRates,
    investments: {
      saveIbkrConnection: ctx.investments.saveIbkrConnection,
    },
    runQuery<T>(fn: (q: QueryCtx) => T): T {
      return fn(createQueryCtx(ctx))
    },
    runMutation<T>(
      fn: (m: MutationCtx) => T extends PromiseLike<unknown> ? never : T,
    ): T {
      return ctx.backendDb.writeTransaction((txDb) => {
        const result = fn(createMutationCtx(ctx, txDb))
        assertSyncMutationResult(result)
        return result
      })
    },
  }
}

function createRevisionStream(
  backendDb: BackendDatabase,
  signal?: AbortSignal,
): AsyncIterable<number> {
  return {
    [Symbol.asyncIterator](): AsyncIterator<number> {
      const queue: Array<number> = []
      let wake: (() => void) | null = null
      let closed = Boolean(signal?.aborted)

      const notify = () => {
        if (wake) {
          const resolve = wake
          wake = null
          resolve()
        }
      }

      const close = () => {
        if (closed) return
        closed = true
        unsub()
        signal?.removeEventListener('abort', close)
        notify()
      }

      const unsub = closed
        ? () => {}
        : backendDb.onCommit((revision) => {
            queue.push(revision)
            notify()
          })

      if (!closed) {
        signal?.addEventListener('abort', close, { once: true })
      }

      return {
        async next(): Promise<IteratorResult<number>> {
          while (queue.length === 0) {
            if (closed) {
              return { value: undefined, done: true }
            }
            await new Promise<void>((resolve) => {
              wake = resolve
            })
          }
          return { value: queue.shift()!, done: false }
        },
        return(): Promise<IteratorResult<number>> {
          close()
          return Promise.resolve({ value: undefined, done: true })
        },
      }
    },
  }
}

const t = initTRPC.context<BackendContext>().create()

export const router = t.router

/**
 * Read-only query builder.
 * Exposes read-only `db`, `householdId`, and read-only service access.
 * Never opens a write transaction and never exposes `fetch` or `secrets`.
 */
export const query = {
  input<TSchema extends z.ZodType>(schema: TSchema) {
    return {
      handler<TOutput>(
        fn: (opts: { ctx: QueryCtx; input: z.infer<TSchema> }) => TOutput,
      ) {
        return t.procedure
          .input(schema)
          .query(({ ctx, input }) =>
            fn({ ctx: createQueryCtx(ctx), input: input as z.infer<TSchema> }),
          )
      },
    }
  },
  handler<TOutput>(fn: (opts: { ctx: QueryCtx }) => TOutput) {
    return t.procedure.query(({ ctx }) => fn({ ctx: createQueryCtx(ctx) }))
  },
}

/**
 * Transactional mutation builder.
 * Automatically executes inside `backendDb.writeTransaction(...)`, exposes
 * transactional `db`, `householdId`, and `blobs`, and emits a DB revision on
 * commit. Intentionally omits `fetch` and `secrets` and rejects async handlers
 * so SQLite write locks are never held across external I/O.
 */
export const mutation = {
  input<TSchema extends z.ZodType>(schema: TSchema) {
    return {
      handler<TOutput>(
        fn: (opts: {
          ctx: MutationCtx
          input: z.infer<TSchema>
        }) => TOutput extends PromiseLike<unknown> ? never : TOutput,
      ) {
        return t.procedure.input(schema).mutation(({ ctx, input }) =>
          ctx.backendDb.writeTransaction((txDb) => {
            const result = fn({
              ctx: createMutationCtx(ctx, txDb),
              input: input as z.infer<TSchema>,
            })
            assertSyncMutationResult(result)
            return result
          }),
        )
      },
    }
  },
  handler<TOutput>(
    fn: (opts: {
      ctx: MutationCtx
    }) => TOutput extends PromiseLike<unknown> ? never : TOutput,
  ) {
    return t.procedure.mutation(({ ctx }) =>
      ctx.backendDb.writeTransaction((txDb) => {
        const result = fn({ ctx: createMutationCtx(ctx, txDb) })
        assertSyncMutationResult(result)
        return result
      }),
    )
  },
}

/**
 * External I/O action builder.
 * Exposes `fetch`, `secrets`, `blobs`, external-I/O services, and composable
 * `runQuery(...)` / `runMutation(...)` helpers. Intentionally omits direct `db`
 * access so network and Keychain I/O stay outside SQLite write transactions.
 */
export const action = {
  input<TSchema extends z.ZodType>(schema: TSchema) {
    return {
      handler<TOutput>(
        fn: (opts: { ctx: ActionCtx; input: z.infer<TSchema> }) => TOutput,
      ) {
        return t.procedure
          .input(schema)
          .mutation(({ ctx, input }) =>
            fn({ ctx: createActionCtx(ctx), input: input as z.infer<TSchema> }),
          )
      },
    }
  },
  handler<TOutput>(fn: (opts: { ctx: ActionCtx }) => TOutput) {
    return t.procedure.mutation(({ ctx }) =>
      fn({ ctx: createActionCtx(ctx) }),
    )
  },
}

/**
 * Single lightweight database revision stream powered directly by
 * `backendDb.onCommit(...)`. Emits the integer revision number whenever a
 * write transaction commits, with zero query re-execution inside the backend.
 */
export const revisionSubscription = t.procedure.subscription(
  ({ ctx, signal }) => createRevisionStream(ctx.backendDb, signal),
)
