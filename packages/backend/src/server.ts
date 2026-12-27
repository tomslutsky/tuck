import { initTRPC } from '@trpc/server'
import type { BlobStore } from './blobStore.ts'
import type { BackendDatabase, BackendDrizzleDb, CommitListener } from './db.ts'
import type { BackendSecretStore } from './secretStore.ts'

export type ReadOnlyDrizzleDb = Pick<
  BackendDrizzleDb,
  'select' | 'selectDistinct' | 'query' | '$with'
>

export interface QueryCtx {
  readonly db: ReadOnlyDrizzleDb
  readonly householdId: string
}

export interface MutationCtx {
  readonly db: BackendDrizzleDb
  readonly householdId: string
  readonly blobs: BlobStore
}

export interface ActionCtx {
  readonly fetch: typeof fetch
  readonly secrets: BackendSecretStore
  readonly blobs: BlobStore
}

export interface QueryDef<TInput, TOutput> {
  readonly kind: 'query'
  readonly handler: (ctx: QueryCtx, input: TInput) => TOutput
}

export interface MutationDef<TInput, TOutput> {
  readonly kind: 'mutation'
  readonly handler: (ctx: MutationCtx, input: TInput) => TOutput
}

export interface ActionDef<TInput, TOutput> {
  readonly kind: 'action'
  readonly handler: (ctx: ActionCtx, input: TInput) => Promise<TOutput>
}

export type RunQueryFn = <TInput, TOutput>(
  def: QueryDef<TInput, TOutput>,
  ...args: undefined extends TInput ? [input?: TInput] : [input: TInput]
) => TOutput

export type RunMutationFn = <TInput, TOutput>(
  def: MutationDef<TInput, TOutput>,
  ...args: undefined extends TInput ? [input?: TInput] : [input: TInput]
) => TOutput

export type RunActionFn = <TInput, TOutput>(
  def: ActionDef<TInput, TOutput>,
  ...args: undefined extends TInput ? [input?: TInput] : [input: TInput]
) => Promise<TOutput>

export interface EndpointContext {
  readonly runQuery: RunQueryFn
  readonly runMutation: RunMutationFn
  readonly runAction: RunActionFn
}

const ON_COMMIT = Symbol('famfin.onCommit')

export interface BackendContext extends EndpointContext {
  readonly [ON_COMMIT]: (listener: CommitListener) => () => void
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

function assertSyncQueryResult(value: unknown): void {
  if (isPromiseLike(value)) {
    throw new Error(
      'Query handlers must be synchronous. Use defineAction() for async external I/O.',
    )
  }
}

function assertSyncMutationResult(value: unknown): void {
  if (isPromiseLike(value)) {
    throw new Error(
      'Mutation handlers must be synchronous so SQLite write locks are never held across async I/O. Use defineAction() for async external I/O.',
    )
  }
}

type AssertSync<TOutput, TMessage extends string> = [
  Extract<TOutput, PromiseLike<unknown>>,
] extends [never]
  ? []
  : [TMessage]

/**
 * Defines a synchronous, read-only database query.
 * Receives `{ db: ReadOnlyDrizzleDb, householdId }` and has no access to
 * write methods, `fetch`, or `secrets`.
 */
export function defineQuery<TInput = void, TOutput = unknown>(
  handler: (ctx: QueryCtx, input: TInput) => TOutput,
  ..._assertSync: AssertSync<
    TOutput,
    'Query handlers must be synchronous; use defineAction for async I/O'
  >
): QueryDef<TInput, TOutput> {
  return Object.freeze({ kind: 'query' as const, handler })
}

/**
 * Defines a synchronous, transactional database mutation.
 * Executed inside `backendDb.writeTransaction(...)` by `runMutation`.
 * Receives `{ db, householdId, blobs }`, rejects Promises at compile time and
 * runtime, rolls back atomically on throw, and notifies `onCommit` on commit.
 */
export function defineMutation<TInput = void, TOutput = unknown>(
  handler: (ctx: MutationCtx, input: TInput) => TOutput,
  ..._assertSync: AssertSync<
    TOutput,
    'Mutation handlers must be synchronous; use defineAction for async I/O'
  >
): MutationDef<TInput, TOutput> {
  return Object.freeze({ kind: 'mutation' as const, handler })
}

/**
 * Defines an asynchronous external I/O action.
 * Receives `{ fetch, secrets, blobs }` with NO database access so network and
 * Keychain I/O are never performed inside SQLite transactions.
 */
export function defineAction<TInput = void, TOutput = unknown>(
  handler: (ctx: ActionCtx, input: TInput) => Promise<TOutput>,
): ActionDef<TInput, TOutput> {
  return Object.freeze({ kind: 'action' as const, handler })
}

export interface BackendRunnerDeps {
  readonly backendDb: BackendDatabase
  readonly blobs: BlobStore
  readonly secrets: BackendSecretStore
  readonly fetch: typeof fetch
  readonly getHouseholdId: () => string
}

export interface BackendRunner {
  readonly runQuery: RunQueryFn
  readonly runMutation: RunMutationFn
  readonly runAction: RunActionFn
  readonly createContext: () => BackendContext
}

export function createBackendRunner(deps: BackendRunnerDeps): BackendRunner {
  const readOnlyDb = createReadOnlyDb(deps.backendDb.db)

  const runQuery: RunQueryFn = (def, ...args) => {
    if (def.kind !== 'query') {
      throw new Error('runQuery expects a QueryDef created with defineQuery()')
    }
    const qCtx: QueryCtx = {
      db: readOnlyDb,
      householdId: deps.getHouseholdId(),
    }
    const result = def.handler(qCtx, args[0] as never)
    assertSyncQueryResult(result)
    return result
  }

  const runMutation: RunMutationFn = (def, ...args) => {
    if (def.kind !== 'mutation') {
      throw new Error(
        'runMutation expects a MutationDef created with defineMutation()',
      )
    }
    return deps.backendDb.writeTransaction((txDb) => {
      const mCtx: MutationCtx = {
        db: txDb,
        householdId: deps.getHouseholdId(),
        blobs: deps.blobs,
      }
      const result = def.handler(mCtx, args[0] as never)
      assertSyncMutationResult(result)
      return result
    })
  }

  const runAction: RunActionFn = async (def, ...args) => {
    if (def.kind !== 'action') {
      throw new Error(
        'runAction expects an ActionDef created with defineAction()',
      )
    }
    const aCtx: ActionCtx = {
      fetch: deps.fetch,
      secrets: deps.secrets,
      blobs: deps.blobs,
    }
    return await def.handler(aCtx, args[0] as never)
  }

  const context: BackendContext = Object.freeze({
    runQuery,
    runMutation,
    runAction,
    [ON_COMMIT]: deps.backendDb.onCommit,
  })

  return {
    runQuery,
    runMutation,
    runAction,
    createContext: () => context,
  }
}

function createRevisionStream(
  onCommit: (listener: CommitListener) => () => void,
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
        : onCommit((revision) => {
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
 * Orchestrator procedure builder for all API endpoints.
 * Strips internal transport hooks so endpoint handlers strictly see ONLY
 * `{ runQuery, runMutation, runAction }` — never direct `db`, `fetch`, or `secrets`.
 */
export const endpoint = t.procedure.use(({ ctx, next }) =>
  next({
    ctx: {
      runQuery: ctx.runQuery,
      runMutation: ctx.runMutation,
      runAction: ctx.runAction,
    } satisfies EndpointContext,
  }),
)

/**
 * Single lightweight database revision stream powered directly by
 * `backendDb.onCommit(...)`. Emits the integer revision number whenever a
 * write transaction commits, with zero query re-execution inside the backend.
 */
export const revisionSubscription = t.procedure.subscription(
  ({ ctx, signal }) => createRevisionStream(ctx[ON_COMMIT], signal),
)
