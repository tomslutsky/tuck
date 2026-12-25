import { randomBytes } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  ipcMain,
  nativeImage,
  session,
  shell,
} from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { createCollector } from '@famfin/collector'
import type {
  CollectorApi,
  RawIngestionProvider,
  SignInAndProvisionOptions,
  SignInAndProvisionResult,
  SyncProgressEvent,
} from '@famfin/collector'
import { IPC_CHANNELS } from './ipc.ts'
import type {
  ConnectViaBrowserOptions,
  RendererRunSyncOptions,
  ScheduleConfig,
} from './ipc.ts'
import { createCompanionScheduler } from './scheduler.ts'
import type { CompanionScheduler } from './scheduler.ts'

const DEFAULT_WEB_APP_URL =
  process.env.FAMFIN_WEB_URL?.trim() || 'http://localhost:3000'

function startBrowserConnectFlow(
  collector: CollectorApi,
  options: ConnectViaBrowserOptions | undefined,
  focusWindow: () => void,
): Promise<SignInAndProvisionResult> {
  const baseAppUrl = (options?.appUrl?.trim() || DEFAULT_WEB_APP_URL).replace(
    /\/+$/,
    '',
  )
  const deviceLabel =
    options?.deviceLabel?.trim() || `${os.hostname()} · Companion`
  const expectedState = randomBytes(24).toString('hex')

  return new Promise((resolve, reject) => {
    let settled = false
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null

    const finish = (
      fn: () => void,
    ) => {
      if (settled) return
      settled = true
      if (timeoutHandle) clearTimeout(timeoutHandle)
      server.close()
      fn()
    }

    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
        if (reqUrl.pathname !== '/callback') {
          res.writeHead(404)
          res.end('Not found')
          return
        }

        const state = reqUrl.searchParams.get('state')
        const code = reqUrl.searchParams.get('code')
        const siteUrl = reqUrl.searchParams.get('siteUrl')

        if (!state || state !== expectedState || !code || !siteUrl) {
          res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
          res.end(
            '<html lang="he" dir="rtl"><body style="font-family:system-ui;padding:2rem;text-align:center"><h2>קישור חיבור לא תקין</h2><p>אפשר לסגור חלון זה ולנסות שוב מתוך FamFin Companion.</p></body></html>',
          )
          finish(() => reject(new Error('אימות החיבור בדפדפן נכשל.')))
          return
        }

        const provisioned = await collector.exchangeLinkCodeAndSave({
          siteUrl,
          code,
          deviceLabel,
        })

        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(
          '<html lang="he" dir="rtl"><body style="font-family:system-ui;padding:2rem;text-align:center"><h2>החיבור הושלם בהצלחה</h2><p>אפשר לסגור לשונית זו ולחזור ל־FamFin Companion.</p><script>window.close()</script></body></html>',
        )
        focusWindow()
        finish(() => resolve(provisioned))
      } catch (err) {
        res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' })
        res.end(
          '<html lang="he" dir="rtl"><body style="font-family:system-ui;padding:2rem;text-align:center"><h2>אירעה שגיאה בהשלמת החיבור</h2><p>נסו שוב מתוך FamFin Companion.</p></body></html>',
        )
        finish(() =>
          reject(
            err instanceof Error ? err : new Error('השלמת החיבור נכשלה.'),
          ),
        )
      }
    })

    server.on('error', (err) => {
      finish(() => reject(err))
    })

    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        finish(() => reject(new Error('לא ניתן לפתוח מאזין מקומי לחיבור.')))
        return
      }

      const connectUrl = new URL('/connect-companion', baseAppUrl)
      connectUrl.searchParams.set('port', String(address.port))
      connectUrl.searchParams.set('state', expectedState)
      connectUrl.searchParams.set('device', deviceLabel)

      timeoutHandle = setTimeout(() => {
        finish(() =>
          reject(new Error('תם הזמן להשלמת האישור בדפדפן. נסו שוב.')),
        )
      }, 3 * 60 * 1000)

      void shell.openExternal(connectUrl.toString()).catch((err) => {
        finish(() => reject(err))
      })
    })
  })
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL
const isDev = Boolean(RENDERER_DEV_URL)

// 16x16 monochrome template PNG for macOS menu bar tray
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAO0lEQVR4nGNgGKzgPw5MtkaiDcKniKABxNiAVw02CWLFsErg8jf9DCDbC2QHIiEFJKcDshISIYMGIQAAhdVTrTSpkR8AAAAASUVORK5CYII='

let collectorInstance: CollectorApi | null = null
let schedulerInstance: CompanionScheduler | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

function getCollector(): CollectorApi {
  if (!collectorInstance) {
    collectorInstance = createCollector()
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
  tray.setToolTip('FamFin · סנכרון מקומי')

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

  ipcMain.handle(
    IPC_CHANNELS.signInAndProvisionKey,
    async (event, options: SignInAndProvisionOptions) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      return await collector.signInAndProvisionKey(options)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.connectViaBrowser,
    async (event, options?: ConnectViaBrowserOptions) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      const win = BrowserWindow.fromWebContents(event.sender)
      return await startBrowserConnectFlow(collector, options, () => {
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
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
    IPC_CHANNELS.testProviderCredentials,
    async (
      event,
      provider: RawIngestionProvider,
      credentials: Record<string, string>,
    ) => {
      assertAuthorizedSender(event)
      const collector = await getCollector()
      return await collector.testProviderCredentials(provider, credentials)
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
})

app.whenReady().then(async () => {
  configureContentSecurityPolicy()
  registerIpcHandlers()
  await getScheduler().start()
  createTray()
  createMainWindow()

  app.on('activate', () => {
    showMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
