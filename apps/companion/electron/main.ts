import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, app, ipcMain, session } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { createCollector } from '@famfin/collector'
import type {
  CollectorApi,
  RawIngestionProvider,
  SyncProgressEvent,
} from '@famfin/collector'
import { IPC_CHANNELS } from './ipc.ts'
import type { RendererRunSyncOptions } from './ipc.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL
const isDev = Boolean(RENDERER_DEV_URL)

let collectorInstance: CollectorApi | null = null

function getCollector(): CollectorApi {
  if (!collectorInstance) {
    collectorInstance = createCollector()
  }
  return collectorInstance
}

function assertAuthorizedSender(event: IpcMainInvokeEvent) {
  const senderUrl = event.senderFrame?.url
  if (!senderUrl) {
    throw new Error('Unauthorized IPC sender')
  }
  if (isDev && RENDERER_DEV_URL) {
    const expectedOrigin = new URL(RENDERER_DEV_URL).origin
    if (new URL(senderUrl).origin !== expectedOrigin) {
      throw new Error('Unauthorized IPC sender origin')
    }
    return
  }
  if (!senderUrl.startsWith('file://')) {
    throw new Error('Unauthorized IPC sender protocol')
  }
}

function registerIpcHandlers() {
  ipcMain.handle(IPC_CHANNELS.listProviders, async (event) => {
    assertAuthorizedSender(event)
    const collector = await getCollector()
    return collector.listProviders()
  })

  ipcMain.handle(IPC_CHANNELS.getConfigStatus, async (event) => {
    assertAuthorizedSender(event)
    const collector = await getCollector()
    return await collector.getConfigStatus()
  })

  ipcMain.handle(
    IPC_CHANNELS.saveIngestConfig,
    async (event, config: { token: string; url: string }) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      await collector.saveIngestConfig({
        token: config.token,
        url: config.url,
      })
    },
  )

  ipcMain.handle(IPC_CHANNELS.deleteIngestConfig, async (event) => {
    assertAuthorizedSender(event)
    const collector = await getCollector()
    await collector.deleteIngestConfig()
  })

  ipcMain.handle(
    IPC_CHANNELS.saveProviderCredentials,
    async (
      event,
      provider: RawIngestionProvider,
      credentials: Record<string, string>,
    ) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      await collector.saveProviderCredentials(provider, credentials)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.deleteProviderCredentials,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      await collector.deleteProviderCredentials(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.getBrowserSessionStatus,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      return await collector.getBrowserSessionStatus(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.resetBrowserSession,
    async (event, provider: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      await collector.resetBrowserSession(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.fetchSyncPlan,
    async (event, provider?: RawIngestionProvider) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      return await collector.fetchSyncPlan(provider)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.runSync,
    async (event, options: RendererRunSyncOptions) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      return await collector.runSync({
        ...options,
        onProgress: (progressEvent: SyncProgressEvent) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send(IPC_CHANNELS.syncProgress, progressEvent)
          }
        },
      })
    },
  )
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
    width: 1120,
    height: 780,
    minWidth: 880,
    minHeight: 620,
    title: 'FamFin · סנכרון מקומי',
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
    if (isDev && RENDERER_DEV_URL) {
      if (new URL(targetUrl).origin !== new URL(RENDERER_DEV_URL).origin) {
        event.preventDefault()
      }
      return
    }
    if (!targetUrl.startsWith('file://')) {
      event.preventDefault()
    }
  })

  if (isDev && RENDERER_DEV_URL) {
    void win.loadURL(RENDERER_DEV_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.whenReady().then(() => {
  configureContentSecurityPolicy()
  registerIpcHandlers()
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
