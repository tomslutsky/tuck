import { EventEmitter } from 'node:events'
import { TRPCError, initTRPC } from '@trpc/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron'

const mockIpc = vi.hoisted(() => {
  const handlers = new Map<string, (...args: Array<unknown>) => unknown>()
  const listeners = new Map<string, Set<(...args: Array<unknown>) => void>>()
  return {
    handlers,
    listeners,
    ipcMain: {
      handle: (channel: string, fn: (...args: Array<unknown>) => unknown) => {
        handlers.set(channel, fn)
      },
      removeHandler: (channel: string) => {
        handlers.delete(channel)
      },
      on: (channel: string, fn: (...args: Array<unknown>) => void) => {
        let set = listeners.get(channel)
        if (!set) {
          set = new Set()
          listeners.set(channel, set)
        }
        set.add(fn)
      },
      removeListener: (
        channel: string,
        fn: (...args: Array<unknown>) => void,
      ) => {
        listeners.get(channel)?.delete(fn)
      },
    },
  }
})

vi.mock('electron', () => ({
  ipcMain: mockIpc.ipcMain,
}))

import { TRPC_IPC_CHANNELS, registerTrpcIpcHandler } from './trpcIpc.ts'

function createFakeWebContents(id = 1) {
  const emitter = new EventEmitter()
  let destroyed = false
  const sent: Array<{ channel: string; payload: unknown }> = []

  const wc = Object.assign(emitter, {
    id,
    isDestroyed: () => destroyed,
    send: (channel: string, payload: unknown) => {
      sent.push({ channel, payload })
    },
    destroy: () => {
      destroyed = true
      emitter.emit('destroyed')
    },
  })

  return { wc: wc as unknown as WebContents & EventEmitter & { destroy: () => void }, sent }
}

describe('registerTrpcIpcHandler', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    for (const dispose of cleanups.splice(0)) {
      dispose()
    }
    mockIpc.handlers.clear()
    mockIpc.listeners.clear()
  })

  it('keeps live subscriptions alive on same-document hash and subframe navigations, and aborts on main-frame document navigations', async () => {
    const t = initTRPC.create()
    let pushValue: ((val: number) => void) | null = null
    let aborted = false

    const testRouter = t.router({
      stream: t.procedure.subscription(({ signal }) => ({
        [Symbol.asyncIterator]() {
          const queue: Array<number> = []
          let wake: (() => void) | null = null
          const onAbort = () => {
            aborted = true
            wake?.()
          }
          signal?.addEventListener('abort', onAbort, { once: true })
          pushValue = (val: number) => {
            queue.push(val)
            const w = wake
            wake = null
            w?.()
          }
          return {
            async next() {
              while (queue.length === 0) {
                if (signal?.aborted) {
                  return { value: undefined, done: true as const }
                }
                await new Promise<void>((resolve) => {
                  wake = resolve
                })
              }
              return { value: queue.shift()!, done: false as const }
            },
            return() {
              signal?.removeEventListener('abort', onAbort)
              return Promise.resolve({ value: undefined, done: true as const })
            },
          }
        },
      })),
    })

    const dispose = registerTrpcIpcHandler({
      router: testRouter,
      createContext: () => ({}),
      allow: (_ev: IpcMainInvokeEvent | IpcMainEvent) => true,
    })
    cleanups.push(dispose)

    const { wc, sent } = createFakeWebContents(42)
    const subscribeListeners = mockIpc.listeners.get(TRPC_IPC_CHANNELS.subscribe)
    expect(subscribeListeners?.size).toBe(1)
    const onSubscribe = [...subscribeListeners!][0]

    onSubscribe(
      { sender: wc } as unknown as IpcMainEvent,
      { id: 'sub-1', path: 'stream', input: undefined },
    )

    // Let subscription iterator start
    await new Promise((r) => setTimeout(r, 15))
    expect(pushValue).not.toBeNull()

    // 1. SPA hash navigation (same-document main frame) MUST NOT abort subscription
    wc.emit('did-start-navigation', {
      url: 'file:///index.html#/cashflow',
      isSameDocument: true,
      isMainFrame: true,
    })
    expect(aborted).toBe(false)

    // 2. Subframe navigation MUST NOT abort subscription
    wc.emit('did-start-navigation', {
      url: 'https://example.invalid/frame',
      isSameDocument: false,
      isMainFrame: false,
    })
    expect(aborted).toBe(false)

    // Events still flow through live subscription
    pushValue!(7)
    await new Promise((r) => setTimeout(r, 15))
    expect(sent).toEqual([
      {
        channel: TRPC_IPC_CHANNELS.subscriptionEvent,
        payload: { id: 'sub-1', kind: 'data', data: 7 },
      },
    ])

    // 3. Full main-frame reload / document navigation MUST abort subscription
    wc.emit('did-start-navigation', {
      url: 'file:///index.html',
      isSameDocument: false,
      isMainFrame: true,
    })
    expect(aborted).toBe(true)
  })

  it('preserves TRPCError code and message on request failures', async () => {
    const t = initTRPC.create()
    const testRouter = t.router({
      missing: t.procedure.query(() => {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Entity not found',
        })
      }),
      conflict: t.procedure.mutation(() => {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Already undone',
        })
      }),
    })

    const dispose = registerTrpcIpcHandler({
      router: testRouter,
      createContext: () => ({}),
      allow: () => true,
    })
    cleanups.push(dispose)

    const requestHandler = mockIpc.handlers.get(TRPC_IPC_CHANNELS.request)
    expect(requestHandler).toBeDefined()

    const notFoundRes = await requestHandler!(
      {} as IpcMainInvokeEvent,
      { type: 'query', path: 'missing', input: undefined },
    )
    expect(notFoundRes).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      message: 'Entity not found',
    })

    const conflictRes = await requestHandler!(
      {} as IpcMainInvokeEvent,
      { type: 'mutation', path: 'conflict', input: undefined },
    )
    expect(conflictRes).toEqual({
      ok: false,
      code: 'CONFLICT',
      message: 'Already undone',
    })
  })
})
