export function canonicalSerialize(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      const entry = record[key]
      if (entry !== undefined) {
        sorted[key] = canonicalize(entry)
      }
    }
    return sorted
  }
  return value
}

export interface LiveQuerySnapshot<T> {
  revision: number
  data: T
}

export interface LiveQueryCallbacks<T> {
  onData: (snapshot: LiveQuerySnapshot<T>) => void
  onError: (error: Error) => void
}

interface ActiveQueryEntry<T = unknown> {
  key: string
  execute: () => T
  lastSerialized: string | null
  lastData: T | undefined
  lastRevision: number
  subscribers: Set<LiveQueryCallbacks<T>>
}

export interface LiveQueryMetrics {
  activeQueryCount: number
  totalSubscriberCount: number
  invalidationCycles: number
  queryExecutions: number
  notificationsEmitted: number
  notificationsSkippedUnchanged: number
}

export interface LiveQueryRegistryOptions {
  getRevision: () => number
  /**
   * Optional batching window in ms. Default `0` uses `queueMicrotask` so
   * synchronous/rapid writes in the same tick coalesce into one invalidation cycle.
   */
  coalesceMs?: number
}

/**
 * Lightweight, Electron-free backend-driven reactive query engine.
 *
 * Guarantees:
 * - Deduplicates concurrent subscribers sharing `(queryName, canonicalInput)`.
 * - Captures `(revision, snapshot)` atomically on subscribe so initial snapshots
 *   never race with subsequent invalidations.
 * - Coalesces bursts of commits into a single invalidation cycle.
 * - Suppresses emissions when a re-executed query returns an identical result.
 * - Cleans up entries automatically when the last subscriber unsubscribes.
 */
export class LiveQueryRegistry {
  private readonly getRevision: () => number
  private readonly coalesceMs: number
  private readonly entries = new Map<string, ActiveQueryEntry>()

  private flushScheduled = false
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private pendingRevision = 0

  private invalidationCycles = 0
  private queryExecutions = 0
  private notificationsEmitted = 0
  private notificationsSkippedUnchanged = 0

  constructor(options: LiveQueryRegistryOptions) {
    this.getRevision = options.getRevision
    this.coalesceMs = options.coalesceMs ?? 0
  }

  subscribe<T>(
    queryName: string,
    input: unknown,
    execute: () => T,
    callbacks: LiveQueryCallbacks<T>,
  ): () => void {
    const key = `${queryName}:${canonicalSerialize(input ?? null)}`
    let entry = this.entries.get(key) as ActiveQueryEntry<T> | undefined

    if (!entry) {
      entry = {
        key,
        execute,
        lastSerialized: null,
        lastData: undefined,
        lastRevision: -1,
        subscribers: new Set(),
      }
      this.entries.set(key, entry as ActiveQueryEntry)
    }

    // Register BEFORE executing so no commit occurring during/after execution is missed.
    entry.subscribers.add(callbacks)

    try {
      const currentRev = this.getRevision()
      if (entry.lastSerialized === null || entry.lastRevision < currentRev) {
        const data = entry.execute()
        this.queryExecutions += 1
        entry.lastData = data
        entry.lastSerialized = canonicalSerialize(data)
        entry.lastRevision = currentRev
      }

      callbacks.onData({
        revision: entry.lastRevision,
        data: entry.lastData as T,
      })
      this.notificationsEmitted += 1
    } catch (err) {
      callbacks.onError(err instanceof Error ? err : new Error(String(err)))
    }

    let unsubscribed = false
    return () => {
      if (unsubscribed) return
      unsubscribed = true
      const current = this.entries.get(key)
      if (!current) return
      current.subscribers.delete(callbacks as LiveQueryCallbacks<unknown>)
      if (current.subscribers.size === 0) {
        this.entries.delete(key)
      }
    }
  }

  /**
   * Called after a write transaction commits. Coalesces multiple commits into
   * a single invalidation cycle.
   */
  notifyWriteCommitted(revision = this.getRevision()): void {
    if (revision > this.pendingRevision) {
      this.pendingRevision = revision
    }
    if (this.entries.size === 0 || this.flushScheduled) {
      return
    }

    this.flushScheduled = true
    if (this.coalesceMs > 0) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null
        this.flushNow()
      }, this.coalesceMs)
    } else {
      queueMicrotask(() => {
        this.flushNow()
      })
    }
  }

  /** Immediately executes any pending invalidation cycle (useful in tests). */
  flushNow(): void {
    if (!this.flushScheduled) return
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.flushScheduled = false

    const targetRev = Math.max(this.pendingRevision, this.getRevision())
    if (this.entries.size === 0) return

    this.invalidationCycles += 1

    for (const entry of [...this.entries.values()]) {
      if (entry.subscribers.size === 0) {
        this.entries.delete(entry.key)
        continue
      }
      if (entry.lastRevision >= targetRev) {
        continue
      }

      try {
        const nextData = entry.execute()
        this.queryExecutions += 1
        const nextSerialized = canonicalSerialize(nextData)
        entry.lastRevision = targetRev

        if (nextSerialized === entry.lastSerialized) {
          this.notificationsSkippedUnchanged += 1
          continue
        }

        entry.lastData = nextData
        entry.lastSerialized = nextSerialized

        for (const sub of [...entry.subscribers]) {
          sub.onData({ revision: targetRev, data: nextData })
          this.notificationsEmitted += 1
        }
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err))
        for (const sub of [...entry.subscribers]) {
          sub.onError(error)
        }
      }
    }
  }

  /**
   * Async generator adapter for tRPC v11 `.subscription()` procedures.
   * Respects `signal` for clean teardown on unmount, reload, or window close.
   */
  async *observe<T>(
    queryName: string,
    input: unknown,
    execute: () => T,
    signal?: AbortSignal,
  ): AsyncGenerator<LiveQuerySnapshot<T>, void, void> {
    if (signal?.aborted) return

    const queue: Array<
      | { kind: 'data'; snapshot: LiveQuerySnapshot<T> }
      | { kind: 'error'; error: Error }
    > = []
    let wake: (() => void) | null = null
    let done = false

    const notifyWake = () => {
      if (wake) {
        const fn = wake
        wake = null
        fn()
      }
    }

    const unsubscribe = this.subscribe(queryName, input, execute, {
      onData: (snapshot) => {
        queue.push({ kind: 'data', snapshot })
        notifyWake()
      },
      onError: (error) => {
        queue.push({ kind: 'error', error })
        notifyWake()
      },
    })

    const onAbort = () => {
      done = true
      unsubscribe()
      notifyWake()
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      while (true) {
        while (queue.length > 0) {
          const item = queue.shift()!
          if (item.kind === 'error') {
            throw item.error
          }
          yield item.snapshot
        }
        if (done) break
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    } finally {
      done = true
      signal?.removeEventListener('abort', onAbort)
      unsubscribe()
    }
  }

  getMetrics(): LiveQueryMetrics {
    let totalSubscriberCount = 0
    for (const entry of this.entries.values()) {
      totalSubscriberCount += entry.subscribers.size
    }
    return {
      activeQueryCount: this.entries.size,
      totalSubscriberCount,
      invalidationCycles: this.invalidationCycles,
      queryExecutions: this.queryExecutions,
      notificationsEmitted: this.notificationsEmitted,
      notificationsSkippedUnchanged: this.notificationsSkippedUnchanged,
    }
  }

  dispose(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.flushScheduled = false
    this.entries.clear()
  }
}
