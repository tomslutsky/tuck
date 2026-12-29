import { callTRPCProcedure, getTRPCErrorFromUnknown } from '@trpc/server'
import { ipcMain } from 'electron'
import type { AnyTRPCRouter } from '@trpc/server'
import type {
  Event as ElectronEvent,
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents,
  WebContentsDidStartNavigationEventParams,
} from 'electron'

export const TRPC_IPC_CHANNELS = {
  request: 'famfin:trpc:request',
  subscribe: 'famfin:trpc:subscribe',
  unsubscribe: 'famfin:trpc:unsubscribe',
  subscriptionEvent: 'famfin:trpc:sub-event',
} as const

export interface TrpcRequestPayload {
  type: 'query' | 'mutation'
  path: string
  input: unknown
}

export interface TrpcSubscribePayload {
  id: string
  path: string
  input: unknown
}

export type TrpcSubscriptionEvent =
  | { id: string; kind: 'data'; data: unknown }
  | { id: string; kind: 'error'; message: string; code: string }
  | { id: string; kind: 'complete' }

export interface RegisterTrpcIpcOptions<TRouter extends AnyTRPCRouter> {
  router: TRouter
  createContext: () => unknown
  allow: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Symbol.asyncIterator in value &&
    typeof (value as Record<symbol, unknown>)[Symbol.asyncIterator] ===
      'function'
  )
}

/**
 * Minimal, sandbox-safe tRPC v11 Electron IPC handler supporting queries,
 * mutations, and async-generator subscriptions with automatic cleanup on
 * unsubscribe, renderer reload (`did-start-navigation`), and window close.
 */
export function registerTrpcIpcHandler<TRouter extends AnyTRPCRouter>(
  options: RegisterTrpcIpcOptions<TRouter>,
) {
  const activeSubs = new Map<string, AbortController>()
  const webContentsSubs = new Map<number, Set<string>>()
  const hookedWebContents = new Set<number>()

  const cleanupSub = (key: string, wcId?: number) => {
    const controller = activeSubs.get(key)
    if (controller) {
      activeSubs.delete(key)
      controller.abort()
    }
    if (wcId !== undefined) {
      const set = webContentsSubs.get(wcId)
      if (set) {
        set.delete(key)
        if (set.size === 0) {
          webContentsSubs.delete(wcId)
        }
      }
    }
  }

  const cleanupAllForWebContents = (wcId: number) => {
    const keys = webContentsSubs.get(wcId)
    if (!keys) return
    for (const key of [...keys]) {
      cleanupSub(key, wcId)
    }
  }

  const ensureWebContentsLifecycleHooks = (wc: WebContents) => {
    if (hookedWebContents.has(wc.id)) return
    hookedWebContents.add(wc.id)

    const onReset = (
      details: ElectronEvent<WebContentsDidStartNavigationEventParams>,
    ) => {
      if (details.isSameDocument || !details.isMainFrame) return
      cleanupAllForWebContents(wc.id)
    }
    const onDestroyed = () => {
      cleanupAllForWebContents(wc.id)
      hookedWebContents.delete(wc.id)
    }

    // Abort all subscriptions on full main-frame reload / navigation so no
    // backend live queries leak, while keeping subscriptions alive across SPA
    // hash / same-document navigations.
    wc.on('did-start-navigation', onReset)
    wc.once('destroyed', onDestroyed)
  }

  const sendEvent = (wc: WebContents, payload: TrpcSubscriptionEvent) => {
    if (!wc.isDestroyed()) {
      wc.send(TRPC_IPC_CHANNELS.subscriptionEvent, payload)
    }
  }

  const handleRequest = async (
    event: IpcMainInvokeEvent,
    payload: TrpcRequestPayload,
  ) => {
    if (!options.allow(event)) {
      return {
        ok: false as const,
        code: 'FORBIDDEN',
        message: 'Unauthorized IPC sender',
      }
    }
    try {
      const result = await callTRPCProcedure({
        router: options.router,
        path: payload.path,
        getRawInput: async () => payload.input,
        ctx: options.createContext(),
        type: payload.type,
        signal: undefined,
        batchIndex: 0,
      })
      return { ok: true as const, data: result }
    } catch (err) {
      const trpcErr = getTRPCErrorFromUnknown(err)
      return {
        ok: false as const,
        code: trpcErr.code,
        message: trpcErr.message,
      }
    }
  }

  const handleSubscribe = (
    event: IpcMainEvent,
    payload: TrpcSubscribePayload,
  ) => {
    const wc = event.sender
    if (!options.allow(event)) {
      sendEvent(wc, {
        id: payload.id,
        kind: 'error',
        code: 'FORBIDDEN',
        message: 'Unauthorized IPC sender',
      })
      return
    }

    ensureWebContentsLifecycleHooks(wc)
    const subKey = `${wc.id}:${payload.id}`
    cleanupSub(subKey, wc.id)

    const controller = new AbortController()
    activeSubs.set(subKey, controller)
    let wcSet = webContentsSubs.get(wc.id)
    if (!wcSet) {
      wcSet = new Set()
      webContentsSubs.set(wc.id, wcSet)
    }
    wcSet.add(subKey)

    void (async () => {
      try {
        const result = await callTRPCProcedure({
          router: options.router,
          path: payload.path,
          getRawInput: async () => payload.input,
          ctx: options.createContext(),
          type: 'subscription',
          signal: controller.signal,
          batchIndex: 0,
        })

        if (!isAsyncIterable(result)) {
          throw new Error(
            `Procedure "${payload.path}" did not return an async iterable`,
          )
        }

        for await (const value of result) {
          if (controller.signal.aborted || wc.isDestroyed()) {
            break
          }
          sendEvent(wc, { id: payload.id, kind: 'data', data: value })
        }

        if (!controller.signal.aborted && !wc.isDestroyed()) {
          sendEvent(wc, { id: payload.id, kind: 'complete' })
        }
      } catch (err) {
        if (!controller.signal.aborted && !wc.isDestroyed()) {
          const trpcErr = getTRPCErrorFromUnknown(err)
          sendEvent(wc, {
            id: payload.id,
            kind: 'error',
            code: trpcErr.code,
            message: trpcErr.message,
          })
        }
      } finally {
        cleanupSub(subKey, wc.id)
      }
    })()
  }

  const handleUnsubscribe = (event: IpcMainEvent, id: string) => {
    if (!options.allow(event)) return
    cleanupSub(`${event.sender.id}:${id}`, event.sender.id)
  }

  ipcMain.handle(TRPC_IPC_CHANNELS.request, handleRequest)
  ipcMain.on(TRPC_IPC_CHANNELS.subscribe, handleSubscribe)
  ipcMain.on(TRPC_IPC_CHANNELS.unsubscribe, handleUnsubscribe)

  return () => {
    ipcMain.removeHandler(TRPC_IPC_CHANNELS.request)
    ipcMain.removeListener(TRPC_IPC_CHANNELS.subscribe, handleSubscribe)
    ipcMain.removeListener(TRPC_IPC_CHANNELS.unsubscribe, handleUnsubscribe)
    for (const controller of activeSubs.values()) {
      controller.abort()
    }
    activeSubs.clear()
    webContentsSubs.clear()
    hookedWebContents.clear()
  }
}
