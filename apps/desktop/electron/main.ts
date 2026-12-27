import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createLocalBackend } from '@famfin/backend'
import { MacOsKeychainStore, createCollector } from '@famfin/collector'
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  ipcMain,
  nativeImage,
  session,
} from 'electron'
import { IPC_CHANNELS } from './ipc.ts'
import { createCompanionScheduler } from './scheduler.ts'
import { registerTrpcIpcHandler } from './trpcIpc.ts'
import type { LocalBackend } from '@famfin/backend'
import type {
  CollectorApi,
  RawIngestionProvider,
  SyncProgressEvent,
} from '@famfin/collector'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import type { RendererRunSyncOptions, ScheduleConfig } from './ipc.ts'
import type { CompanionScheduler } from './scheduler.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL
const isDev = Boolean(RENDERER_DEV_URL)

// 16x16 monochrome template PNG for macOS menu bar tray
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAO0lEQVR4nGNgGKzgPw5MtkaiDcKniKABxNiAVw02CWLFsErg8jf9DCDbC2QHIiEFJKcDshISIYMGIQAAhdVTrTSpkR8AAAAASUVORK5CYII='

let collectorInstance: CollectorApi | null = null
let schedulerInstance: CompanionScheduler | null = null
let localBackendInstance: LocalBackend | null = null
let disposeTrpcIpc: (() => void) | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

const secretStore = new MacOsKeychainStore()

const rendererFile = path.join(__dirname, '../renderer/index.html')

function isRendererUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (RENDERER_DEV_URL) return url.origin === new URL(RENDERER_DEV_URL).origin
    url.hash = ''
    return url.href === pathToFileURL(rendererFile).href
  } catch {
    return false
  }
}

function isAuthorizedSender(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return event.sender === mainWindow?.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    isRendererUrl(event.senderFrame.url)
}

function assertAuthorizedSender(event: IpcMainInvokeEvent) {
  if (!isAuthorizedSender(event)) {
    throw new Error('Unauthorized IPC sender')
  }
}

function getLocalBackend(): LocalBackend {
  if (!localBackendInstance) {
    const dbPath = path.join(app.getPath('userData'), 'famfin.db')
    const migrationsFolder = path.join(__dirname, 'drizzle')
    localBackendInstance = createLocalBackend({
      dbPath,
      migrationsFolder,
      secretStore,
    })
    disposeTrpcIpc = registerTrpcIpcHandler({
      router: localBackendInstance.router,
      createContext: () => localBackendInstance!.createContext(),
      allow: (event) => isAuthorizedSender(event),
    })
  }
  return localBackendInstance
}

function getCollector(): CollectorApi {
  if (!collectorInstance) {
    const backend = getLocalBackend()
    collectorInstance = createCollector({
      secretStore,
      localSyncTarget: {
        computeSyncPlan: (provider) =>
          backend.syncPlan.computeSyncPlan(provider ? [provider] : undefined),
        ingestBankBatch: (payload) =>
          backend.reconciliation.ingestRawBankPayload(payload, {
            transport: 'local-collector',
          }),
      },
    })
  }
  return collectorInstance
}

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

function getScheduler(): CompanionScheduler {
  if (!schedulerInstance) {
    schedulerInstance = createCompanionScheduler({
      getCollector,
      onPostBankSync: async () => {
        const backend = getLocalBackend()
        await Promise.allSettled([
          backend.fxRates.syncBoiRates(),
          backend.fxRates.syncSymbolPrices(),
          backend.ibkrFlex.syncIbkrConnection({ force: false }),
        ])
      },
      onSyncProgress: (progressEvent) => {
        broadcastToWindows(IPC_CHANNELS.syncProgress, progressEvent)
      },
      onScheduleUpdated: (status) => {
        broadcastToWindows(IPC_CHANNELS.scheduleUpdated, status)
      },
    })
  }
  return schedulerInstance
}

function showMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    return mainWindow
  }
  return createMainWindow()
}

function createTray() {
  if (tray) return tray
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL)
  if (process.platform === 'darwin') {
    icon.setTemplateImage(true)
  }

  tray = new Tray(icon)
  tray.setToolTip('FamFin · ניהול משק בית מקומי')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'פתח את FamFin',
      click: () => {
        showMainWindow()
      },
    },
    {
      label: 'סנכרן עכשיו',
      click: () => {
        void getScheduler()
          .runNow()
          .catch(() => {
            // Errors are surfaced via notification & schedule summary.
          })
      },
    },
    { type: 'separator' },
    {
      label: 'יציאה',
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ])

  tray.setContextMenu(contextMenu)
  return tray
}

function registerIpcHandlers() {
  ipcMain.handle(IPC_CHANNELS.listProviders, async (event) => {
    assertAuthorizedSender(event)
    return getCollector().listProviders()
  })

  ipcMain.handle(IPC_CHANNELS.getConfigStatus, async (event) => {
    assertAuthorizedSender(event)
    return await getCollector().getConfigStatus()
  })

  ipcMain.handle(
    IPC_CHANNELS.saveProviderCredentials,
    async (
      event,
      provider: RawIngestionProvider,
      credentials: Record<string, string>,
    ) => {
      assertAuthorizedSender(event)
      await getCollector().saveProviderCredentials(provider, credentials)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.testProviderCredentials,
    async (
      event,
      provider: RawIngestionProvider,
      credentials: Record<string, string>,
    ) => {
      assertAuthorizedSender(event)
      return await getCollector().testProviderCredentials(provider, credentials)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.deleteProviderCredentials,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      await getCollector().deleteProviderCredentials(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.getBrowserSessionStatus,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      return await getCollector().getBrowserSessionStatus(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.resetBrowserSession,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      await getCollector().resetBrowserSession(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.fetchSyncPlan,
    async (event, provider?: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      return await getCollector().fetchSyncPlan(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.runSync,
    async (event, options: RendererRunSyncOptions) => {
      assertAuthorizedSender(event)
      const collector = getCollector()
      const scheduler = getScheduler()
      return await scheduler.runWithSyncLock(async () => {
        return await collector.runSync({
          ...options,
          onProgress: (progressEvent: SyncProgressEvent) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send(IPC_CHANNELS.syncProgress, progressEvent)
            }
          },
        })
      })
    },
  )

  ipcMain.handle(IPC_CHANNELS.getScheduleStatus, async (event) => {
    assertAuthorizedSender(event)
    return getScheduler().getStatus()
  })

  ipcMain.handle(
    IPC_CHANNELS.updateScheduleConfig,
    async (event, patch: Partial<ScheduleConfig>) => {
      assertAuthorizedSender(event)
      return await getScheduler().updateConfig(patch)
    },
  )

  ipcMain.handle(IPC_CHANNELS.runScheduledSyncNow, async (event) => {
    assertAuthorizedSender(event)
    return await getScheduler().runNow()
  })
}

function configureContentSecurityPolicy() {
  const csp = isDev
    ? "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self' http://127.0.0.1:5174 ws://127.0.0.1:5174 http://localhost:5174 ws://localhost:5174;"
    : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self';"

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    })
  })
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'FamFin · ניהול משק בית',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isRendererUrl(targetUrl)) event.preventDefault()
  })

  if (isDev && RENDERER_DEV_URL) {
    void win.loadURL(RENDERER_DEV_URL)
  } else {
    void win.loadFile(rendererFile)
  }

  win.on('close', (event) => {
    if (
      !isQuitting &&
      process.platform === 'darwin' &&
      getScheduler().getStatus().config.enabled
    ) {
      event.preventDefault()
      win.hide()
    }
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  mainWindow = win
  return win
}

app.on('before-quit', () => {
  isQuitting = true
  schedulerInstance?.stop()
  disposeTrpcIpc?.()
  disposeTrpcIpc = null
  localBackendInstance?.close()
  localBackendInstance = null
})

app.whenReady().then(async () => {
  configureContentSecurityPolicy()
  const backend = getLocalBackend()
  registerIpcHandlers()
  await getScheduler().start()
  createTray()
  createMainWindow()

  // Best-effort startup BOI FX & stock quote refresh so ILS net worth & RSUs are up to date.
  void Promise.allSettled([
    backend.fxRates.syncBoiRates(),
    backend.fxRates.syncSymbolPrices(),
  ])

  app.on('activate', () => {
    showMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
