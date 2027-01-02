import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import {
  bootstrapLegacyKeychainConnections,
  createLocalBackend,
  deleteConnection,
  exportDatabaseBackup,
  getConnection,
  listAutoBackups,
  listConnections,
  listIbkrConnectionRecords,
  resolveTuckDataDir,
  updateConnectionSyncState,
  validateBackupFile,
} from '@tuck/backend'
import {
  MacOsKeychainStore,
  createCollector,
  resetProfileDir,
  resolveBrowserExecutablePath,
} from '@tuck/collector'
import { buildMobileSnapshot } from '@tuck/mcp'
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  safeStorage,
  session,
  shell,
} from 'electron'
import { createClaudeCliDriver, findClaudeBinary } from './claudeDriver.ts'
import { createCodexCliDriver, findCodexBinary } from './codexDriver.ts'
import { createCrashLogger } from './crashLog.ts'
import { IPC_CHANNELS } from './ipc.ts'
import { createMobilePublisher } from './mobilePublisher.ts'
import { resolveUnpackedElectronAsset } from './packagedPaths.ts'
import { createRelayPublisher } from './relayPublisher.ts'
import { ElectronSafeStorageSecretStore } from './safeStorageSecretStore.ts'
import { createCompanionScheduler } from './scheduler.ts'
import { registerTrpcIpcHandler } from './trpcIpc.ts'
import {
  checkGitHubReleaseUpdate,
  isAllowedGitHubReleaseUrl,
  resolveRunningAppBundlePath,
} from './updateChecker.ts'
import { installMacOtaUpdate } from './updateInstaller.ts'
import type { AppUpdateInfo, LocalAgentDriver } from './agentTypes.ts'
import type { LocalBackend } from '@tuck/backend'
import type {
  CollectorApi,
  RawIngestionProvider,
  SecretStore,
  SyncProgressEvent,
} from '@tuck/collector'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import type {
  AgentProvider,
  AssistantSendInput,
  AssistantStatus,
  AssistantStatusOptions,
  BrowserStatus,
  NativeThemeMode,
  RelayDeployInput,
  RelaySaveConfigInput,
  RendererRunSyncOptions,
  ScheduleConfig,
} from './ipc.ts'
import type { CompanionScheduler } from './scheduler.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const execFileAsync = promisify(execFile)
const RENDERER_DEV_URL = process.env.ELECTRON_RENDERER_URL
const isDev = Boolean(RENDERER_DEV_URL)

app.setName('Tuck')

// Keep a single unified data directory across Tuck.app, dev mode, CLI, and standalone MCP.
app.setPath('userData', resolveTuckDataDir())

const crashLogger = createCrashLogger(path.join(app.getPath('userData'), 'logs'))

process.on('uncaughtException', (error) => {
  crashLogger.logError('uncaughtException', error)
})

process.on('unhandledRejection', (reason) => {
  crashLogger.logError('unhandledRejection', reason)
})

const AGENT_INSTALL_COMMANDS: Record<AgentProvider, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code && claude login',
  codex: 'npm install -g @openai/codex && codex login',
}

interface AgentConfig {
  codexPath?: string
  claudePath?: string
}

function assertAgentProvider(value: unknown): AgentProvider {
  if (value === 'codex' || value === 'claude') return value
  throw new Error('Invalid agent provider')
}

function getAgentConfigPath() {
  return path.join(app.getPath('userData'), 'agent-config.json')
}

function loadAgentConfig(): AgentConfig {
  try {
    const raw = fs.readFileSync(getAgentConfigPath(), 'utf8')
    const parsed = JSON.parse(raw) as {
      codexPath?: unknown
      claudePath?: unknown
    }
    const codexPath =
      typeof parsed.codexPath === 'string' && parsed.codexPath.trim().length > 0
        ? parsed.codexPath.trim()
        : undefined
    const claudePath =
      typeof parsed.claudePath === 'string' &&
      parsed.claudePath.trim().length > 0
        ? parsed.claudePath.trim()
        : undefined
    return { codexPath, claudePath }
  } catch {
    return {}
  }
}

function saveAgentConfig(config: AgentConfig) {
  const configPath = getAgentConfigPath()
  const cleaned: AgentConfig = {
    ...(config.codexPath?.trim() ? { codexPath: config.codexPath.trim() } : {}),
    ...(config.claudePath?.trim()
      ? { claudePath: config.claudePath.trim() }
      : {}),
  }
  if (!cleaned.codexPath && !cleaned.claudePath) {
    try {
      fs.rmSync(configPath, { force: true })
    } catch {
      // Ignore cleanup errors.
    }
    return
  }
  fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 })
  fs.writeFileSync(configPath, JSON.stringify(cleaned, null, 2), {
    mode: 0o600,
  })
}

function setCustomAgentBinaryPath(
  provider: AgentProvider,
  binaryPath: string | undefined,
) {
  const current = loadAgentConfig()
  const next: AgentConfig =
    provider === 'claude'
      ? { ...current, claudePath: binaryPath }
      : { ...current, codexPath: binaryPath }
  saveAgentConfig(next)
}

function resetAgentDriver(provider: AgentProvider) {
  if (provider === 'claude') {
    claudeDriverInstance?.dispose()
    claudeDriverInstance = null
  } else {
    codexDriverInstance?.dispose()
    codexDriverInstance = null
  }
}

function shellQuote(arg: string) {
  return `'${arg.replace(/'/g, "'\\''")}'`
}

async function openMacOsTerminalWithCommand(command: string) {
  await execFileAsync('osascript', [
    '-e',
    'on run argv',
    '-e',
    'tell application "Terminal"',
    '-e',
    'activate',
    '-e',
    'do script (item 1 of argv)',
    '-e',
    'end tell',
    '-e',
    'end run',
    '--',
    command,
  ])
}

function openWindowsTerminalWithCommand(command: string) {
  const proc = spawn('cmd.exe', ['/c', 'start', 'cmd.exe', '/k', command], {
    detached: true,
    stdio: 'ignore',
  })
  proc.unref()
}

const WINDOW_BG_LIGHT = '#ffffff'
const WINDOW_BG_DARK = '#0d1012'

function getWindowBackgroundColor() {
  return nativeTheme.shouldUseDarkColors ? WINDOW_BG_DARK : WINDOW_BG_LIGHT
}

function syncWindowBackgroundColors() {
  const bg = getWindowBackgroundColor()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.setBackgroundColor(bg)
    }
  }
}

let collectorInstance: CollectorApi | null = null
let schedulerInstance: CompanionScheduler | null = null
let localBackendInstance: LocalBackend | null = null
let codexDriverInstance: LocalAgentDriver | null = null
let claudeDriverInstance: LocalAgentDriver | null = null
const activeRunProviders = new Map<string, AgentProvider>()
let disposeTrpcIpc: (() => void) | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let latestUpdateInfo: AppUpdateInfo | null = null
let isInstallingUpdate = false

function getOtaAppBundlePath() {
  if (process.platform !== 'darwin' || !app.isPackaged) {
    return null
  }
  return resolveRunningAppBundlePath(process.execPath)
}

function resolveCloudflareRelayDir() {
  const candidates = [
    ...(app.isPackaged
      ? [
          path.join(
            process.resourcesPath,
            'app.asar.unpacked',
            'dist',
            'electron',
            'mcp-relay',
          ),
        ]
      : []),
    path.resolve(app.getAppPath(), '..', 'mcp-relay'),
    path.resolve(process.cwd(), 'apps', 'mcp-relay'),
    path.join(__dirname, 'mcp-relay'),
  ]
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'scripts', 'deploy-cloudflare.mjs'))
    ) {
      return candidate
    }
  }
  return null
}

const secretStore: SecretStore =
  process.platform === 'darwin'
    ? new MacOsKeychainStore()
    : new ElectronSafeStorageSecretStore({
        filePath: path.join(app.getPath('userData'), 'secrets.enc.json'),
        safeStorage,
      })
const mobilePublisher = createMobilePublisher({
  file: path.join(app.getPath('userData'), 'mobile-sync.enc'),
  storage: {
    encryptString(value) {
      if (
        !safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' &&
          safeStorage.getSelectedStorageBackend() === 'basic_text')
      ) {
        throw new Error('Secure storage unavailable')
      }
      return safeStorage.encryptString(value)
    },
    decryptString: (value) => safeStorage.decryptString(value),
  },
  snapshot: () => buildMobileSnapshot(getLocalBackend()),
})
const relayPublisher = createRelayPublisher({
  getConfigPath: () => path.join(app.getPath('userData'), 'relay-config.json'),
  secretStore,
  getLocalBackend,
  getCloudflareRelayDir: resolveCloudflareRelayDir,
  getCloudflareConfigDir: () =>
    path.join(app.getPath('userData'), 'cloudflare-relay'),
})

const rendererFile = path.join(__dirname, '../renderer/index.html')

function isRendererUrl(value: string) {
  try {
    const url = new URL(value)
    if (RENDERER_DEV_URL) return url.origin === new URL(RENDERER_DEV_URL).origin
    url.hash = ''
    return url.href === pathToFileURL(rendererFile).href
  } catch {
    return false
  }
}

function isAuthorizedSender(event: IpcMainInvokeEvent | IpcMainEvent) {
  return event.sender === mainWindow?.webContents &&
    event.senderFrame === event.sender.mainFrame &&
    isRendererUrl(event.senderFrame.url)
}

function assertAuthorizedSender(event: IpcMainInvokeEvent) {
  if (!isAuthorizedSender(event)) {
    throw new Error('Unauthorized IPC sender')
  }
}

function getAgentDriver(provider: AgentProvider): LocalAgentDriver {
  const dbPath = path.join(app.getPath('userData'), 'tuck.db')
  const mcpEntrypoint = resolveUnpackedElectronAsset(
    __dirname,
    'tuck-mcp.mjs',
    app.isPackaged,
  )

  if (provider === 'claude') {
    if (!claudeDriverInstance) {
      claudeDriverInstance = createClaudeCliDriver({
        dbPath,
        mcpEntrypoint,
        useElectronAsNode: true,
        getCustomBinaryPath: () => loadAgentConfig().claudePath,
      })
    }
    return claudeDriverInstance
  }

  if (!codexDriverInstance) {
    codexDriverInstance = createCodexCliDriver({
      dbPath,
      mcpEntrypoint,
      useElectronAsNode: true,
      getCustomBinaryPath: () => loadAgentConfig().codexPath,
    })
  }
  return codexDriverInstance
}

async function getCombinedAssistantStatus(
  options?: AssistantStatusOptions,
): Promise<AssistantStatus> {
  const [codex, claude] = await Promise.all([
    getAgentDriver('codex').checkStatus(options),
    getAgentDriver('claude').checkStatus(options),
  ])

  const recommendedProvider: AgentProvider | undefined = codex.available
    ? 'codex'
    : claude.available
      ? 'claude'
      : undefined
  const activeDriver: AgentProvider = recommendedProvider ?? 'codex'
  const activeStatus = activeDriver === 'claude' ? claude : codex

  return {
    available: codex.available || claude.available,
    driver: activeDriver,
    transport: activeStatus.transport,
    cliPath: activeStatus.cliPath,
    cliVersion: activeStatus.cliVersion,
    accountSummary: activeStatus.accountSummary,
    models: activeStatus.models,
    error:
      codex.available || claude.available
        ? undefined
        : 'לא זוהה ספק עוזר מקומי מחובר (Claude Code או Codex).',
    recommendedProvider,
    providers: {
      codex,
      claude,
    },
  }
}

function inferBrowserName(executablePath: string): string {
  const lower = executablePath.toLowerCase()
  if (
    lower.includes('google chrome') ||
    lower.includes('google-chrome') ||
    lower.endsWith('chrome.exe')
  ) {
    return 'Google Chrome'
  }
  if (lower.includes('brave')) return 'Brave Browser'
  if (lower.includes('microsoft edge') || lower.endsWith('msedge.exe')) {
    return 'Microsoft Edge'
  }
  if (lower.includes('arc.app') || lower.includes('/arc')) return 'Arc'
  if (lower.includes('chromium')) return 'Chromium'
  return path.basename(executablePath)
}

function getBrowserConfigPath() {
  return path.join(app.getPath('userData'), 'browser-config.json')
}

function loadCustomBrowserPath(): string | undefined {
  try {
    const raw = fs.readFileSync(getBrowserConfigPath(), 'utf8')
    const parsed = JSON.parse(raw) as { executablePath?: unknown }
    if (
      typeof parsed.executablePath === 'string' &&
      parsed.executablePath.trim().length > 0
    ) {
      return parsed.executablePath.trim()
    }
  } catch {
    // Missing or unreadable config falls back to auto-detection.
  }
  return undefined
}

function saveCustomBrowserPath(executablePath: string | undefined) {
  const configPath = getBrowserConfigPath()
  if (!executablePath) {
    try {
      fs.rmSync(configPath, { force: true })
    } catch {
      // Ignore cleanup errors.
    }
    return
  }
  fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 })
  fs.writeFileSync(
    configPath,
    JSON.stringify({ executablePath }, null, 2),
    { mode: 0o600 },
  )
}

function detectBrowserStatus(): BrowserStatus {
  const customPath = loadCustomBrowserPath()
  const executablePath = resolveBrowserExecutablePath({ customPath })
  if (!executablePath) {
    return { found: false, isCustom: Boolean(customPath) }
  }
  const resolvedCustom = customPath
    ? resolveBrowserExecutablePath({
        customPath,
        existsSync: (p) => fs.existsSync(p),
      })
    : undefined
  return {
    found: true,
    name: inferBrowserName(executablePath),
    path: executablePath,
    isCustom: Boolean(customPath && resolvedCustom === executablePath),
  }
}

function getDbPath() {
  return path.join(app.getPath('userData'), 'tuck.db')
}

function getLocalBackend() {
  if (!localBackendInstance) {
    const dbPath = getDbPath()
    const migrationsFolder = resolveUnpackedElectronAsset(
      __dirname,
      'drizzle',
      app.isPackaged,
    )
    localBackendInstance = createLocalBackend({
      dbPath,
      migrationsFolder,
      secretStore,
    })
    localBackendInstance.backendDb.onCommit(({ domains }) => {
      if (!domains || domains.some((domain) => domain !== 'assistant')) {
        mobilePublisher.changed()
      }
    })
    void bootstrapLegacyKeychainConnections(localBackendInstance).catch(
      (err) => {
        crashLogger.logError('bootstrapLegacyKeychainConnections', err)
      },
    )
    disposeTrpcIpc = registerTrpcIpcHandler({
      router: localBackendInstance.router,
      createContext: () => localBackendInstance!.createContext(),
      allow: (event) => isAuthorizedSender(event),
    })
  }
  return localBackendInstance
}

function resolveConnectionTarget(
  provider: RawIngestionProvider,
  connectionId?: string,
) {
  const backend = getLocalBackend()
  if (connectionId) {
    const conn = backend.runQuery(getConnection, { connectionId })
    if (!conn) {
      throw new Error('החיבור המבוקש לא נמצא.')
    }
    return {
      connectionId: conn.id,
      provider: conn.provider as RawIngestionProvider,
      secretKey: conn.secretKey,
      sessionProfileKey: conn.sessionProfileKey ?? undefined,
    }
  }

  const matches = backend.runQuery(listConnections, { provider })
  if (matches.length === 1) {
    const conn = matches[0]
    return {
      connectionId: conn.id,
      provider: conn.provider as RawIngestionProvider,
      secretKey: conn.secretKey,
      sessionProfileKey: conn.sessionProfileKey ?? undefined,
    }
  }

  return {
    connectionId: undefined,
    provider,
    secretKey: undefined,
    sessionProfileKey: provider === 'hapoalim' ? 'hapoalim' : undefined,
  }
}

function getCollector() {
  if (!collectorInstance) {
    collectorInstance = createCollector({
      secretStore,
      getBrowserExecutablePath: () =>
        resolveBrowserExecutablePath({ customPath: loadCustomBrowserPath() }),
      localSyncTarget: {
        computeSyncPlan: (provider, connectionId) =>
          getLocalBackend()
            .createCaller()
            .sync.computePlan(
              provider || connectionId ? { provider, connectionId } : undefined,
            ),
        ingestBankBatch: (payload, connectionId) =>
          getLocalBackend()
            .createCaller()
            .sync.ingestBankBatch(
              connectionId ? { payload, connectionId } : payload,
            ),
      },
    })
  }
  return collectorInstance
}

function broadcastToWindows(channel: string, payload: unknown) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

function getScheduler() {
  if (!schedulerInstance) {
    schedulerInstance = createCompanionScheduler({
      getCollector,
      getConnectionsToSync: async () => {
        const backend = getLocalBackend()
        await bootstrapLegacyKeychainConnections(backend).catch(() => {})
        const accounts = new Set(await secretStore.listAccounts())
        const enabledConns = backend.runQuery(listConnections, {
          enabledOnly: true,
        })
        return enabledConns
          .filter(
            (conn) =>
              conn.provider !== 'ibkr' && accounts.has(conn.secretKey),
          )
          .map((conn) => ({
            connectionId: conn.id,
            provider: conn.provider as RawIngestionProvider,
            secretKey: conn.secretKey,
            sessionProfileKey: conn.sessionProfileKey ?? undefined,
            label: conn.label || undefined,
          }))
      },
      onConnectionSyncState: (connectionId, status, lastError) => {
        try {
          getLocalBackend().runMutation(updateConnectionSyncState, {
            connectionId,
            status,
            lastError: lastError ?? null,
          })
        } catch {
          // Best-effort status update.
        }
      },
      onPostBankSync: async () => {
        const backend = getLocalBackend()
        const caller = backend.createCaller()
        const ibkrConns = backend
          .runQuery(listIbkrConnectionRecords)
          .filter((c) => c.enabled)
        const ibkrTasks =
          ibkrConns.length > 0
            ? ibkrConns.map((c) =>
                caller.investments.triggerIbkrSync({
                  force: false,
                  connectionId: c.id,
                }),
              )
            : [caller.investments.triggerIbkrSync({ force: false })]
        await Promise.allSettled([
          caller.fx.syncBoiRates(),
          caller.fx.syncSymbolPrices(),
          ...ibkrTasks,
        ])
        mobilePublisher.changed()
        const relayStatus = await relayPublisher.getStatus()
        if (relayStatus.configured && relayStatus.autoPublish) {
          await Promise.allSettled([relayPublisher.publishNow()])
        }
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

function showMainWindow() {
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
  const iconDir = app.isPackaged
    ? process.resourcesPath
    : path.join(app.getAppPath(), 'build')
  // Electron loads the adjacent trayTemplate@2x.png for Retina displays.
  const icon = nativeImage.createFromPath(path.join(iconDir, 'trayTemplate.png'))
  if (process.platform === 'darwin') {
    icon.setTemplateImage(true)
  }

  tray = new Tray(icon)
  tray.setToolTip('Tuck')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'פתח את Tuck',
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
      connectionId?: string,
    ) => {
      assertAuthorizedSender(event)
      const target = resolveConnectionTarget(provider, connectionId)
      await getCollector().saveProviderCredentials(
        target.provider,
        credentials,
        target.secretKey,
      )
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
    async (event, provider: RawIngestionProvider, connectionId?: string) => {
      assertAuthorizedSender(event)
      const target = resolveConnectionTarget(provider, connectionId)
      await getCollector().deleteProviderCredentials(
        target.provider,
        target.secretKey,
      )
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.deleteConnection,
    async (event, connectionId: string, deleteData?: boolean) => {
      assertAuthorizedSender(event)
      return await deleteConnection(
        getLocalBackend(),
        { connectionId, deleteData },
        {
          onResetSession: async (profileKey) => {
            await resetProfileDir(profileKey)
          },
        },
      )
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.getBrowserSessionStatus,
    async (event, provider: RawIngestionProvider, connectionId?: string) => {
      assertAuthorizedSender(event)
      const target = resolveConnectionTarget(provider, connectionId)
      return await getCollector().getBrowserSessionStatus(
        target.provider,
        target.sessionProfileKey,
      )
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.resetBrowserSession,
    async (event, provider: RawIngestionProvider, connectionId?: string) => {
      assertAuthorizedSender(event)
      const target = resolveConnectionTarget(provider, connectionId)
      await getCollector().resetBrowserSession(
        target.provider,
        target.sessionProfileKey,
      )
    },
  )

  ipcMain.handle(IPC_CHANNELS.getBrowserStatus, (event) => {
    assertAuthorizedSender(event)
    return detectBrowserStatus()
  })

  ipcMain.handle(IPC_CHANNELS.pickBrowserExecutable, async (event) => {
    assertAuthorizedSender(event)
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'בחירת דפדפן לסנכרון בנקים',
      defaultPath: process.platform === 'darwin' ? '/Applications' : undefined,
      properties: ['openFile'],
      filters:
        process.platform === 'darwin'
          ? [{ name: 'Applications', extensions: ['app'] }]
          : undefined,
    }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts)
    if (!result.canceled && result.filePaths[0]) {
      saveCustomBrowserPath(result.filePaths[0])
    }
    return detectBrowserStatus()
  })

  ipcMain.handle(IPC_CHANNELS.resetBrowserExecutable, (event) => {
    assertAuthorizedSender(event)
    saveCustomBrowserPath(undefined)
    return detectBrowserStatus()
  })

  ipcMain.handle(
    IPC_CHANNELS.fetchSyncPlan,
    async (event, provider?: RawIngestionProvider, connectionId?: string) => {
      assertAuthorizedSender(event)
      return await getCollector().fetchSyncPlan(provider, connectionId)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.runSync,
    async (event, options: RendererRunSyncOptions) => {
      assertAuthorizedSender(event)
      const collector = getCollector()
      const scheduler = getScheduler()
      const target = resolveConnectionTarget(
        options.provider,
        options.connectionId,
      )
      return await scheduler.runWithSyncLock(async () => {
        if (target.connectionId) {
          try {
            getLocalBackend().runMutation(updateConnectionSyncState, {
              connectionId: target.connectionId,
              status: 'running',
            })
          } catch {
            // Best-effort status update.
          }
        }
        try {
          const result = await collector.runSync({
            ...options,
            provider: target.provider,
            connectionId: target.connectionId,
            secretKey: target.secretKey,
            sessionProfileKey: target.sessionProfileKey,
            onProgress: (progressEvent: SyncProgressEvent) => {
              if (!event.sender.isDestroyed()) {
                event.sender.send(IPC_CHANNELS.syncProgress, progressEvent)
              }
            },
          })
          mobilePublisher.changed()
          return result
        } catch (err) {
          if (target.connectionId) {
            try {
              getLocalBackend().runMutation(updateConnectionSyncState, {
                connectionId: target.connectionId,
                status: 'error',
                lastError:
                  err instanceof Error ? err.message : 'Unexpected sync error',
              })
            } catch {
              // Best-effort status update.
            }
          }
          throw err
        }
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

  ipcMain.handle(
    IPC_CHANNELS.setNativeTheme,
    (event, theme: NativeThemeMode) => {
      assertAuthorizedSender(event)
      if (theme === 'system' || theme === 'light' || theme === 'dark') {
        nativeTheme.themeSource = theme
        syncWindowBackgroundColors()
      }
    },
  )

  ipcMain.handle(IPC_CHANNELS.getWindowChromeState, (event) => {
    assertAuthorizedSender(event)
    const win = BrowserWindow.fromWebContents(event.sender)
    return {
      platform: process.platform,
      isFullScreen: win ? win.isFullScreen() : false,
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.assistantGetStatus,
    async (event, options?: AssistantStatusOptions) => {
      assertAuthorizedSender(event)
      return await getCombinedAssistantStatus(options)
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.assistantPickBinary,
    async (event, rawProvider: AgentProvider) => {
      assertAuthorizedSender(event)
      const provider = assertAgentProvider(rawProvider)
      const dialogOpts: Electron.OpenDialogOptions = {
        title:
          provider === 'claude'
            ? 'בחירת קובץ הפעלה של Claude Code'
            : 'בחירת קובץ הפעלה של Codex',
        defaultPath: process.platform === 'darwin' ? os.homedir() : undefined,
        properties: ['openFile', 'showHiddenFiles'],
      }
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts)
      if (!result.canceled && result.filePaths[0]) {
        setCustomAgentBinaryPath(provider, result.filePaths[0])
        resetAgentDriver(provider)
        return await getCombinedAssistantStatus({ forceRefresh: true })
      }
      return await getCombinedAssistantStatus()
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.assistantResetBinary,
    async (event, rawProvider: AgentProvider) => {
      assertAuthorizedSender(event)
      const provider = assertAgentProvider(rawProvider)
      setCustomAgentBinaryPath(provider, undefined)
      resetAgentDriver(provider)
      return await getCombinedAssistantStatus({ forceRefresh: true })
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.assistantRunLogin,
    async (event, rawProvider: AgentProvider) => {
      assertAuthorizedSender(event)
      const provider = assertAgentProvider(rawProvider)
      const config = loadAgentConfig()
      const binaryPath =
        provider === 'claude'
          ? findClaudeBinary({ customPath: config.claudePath })
          : findCodexBinary({ customPath: config.codexPath })

      if (binaryPath) {
        if (process.platform === 'darwin') {
          await openMacOsTerminalWithCommand(`${shellQuote(binaryPath)} login`)
        } else if (process.platform === 'win32') {
          openWindowsTerminalWithCommand(
            `"${binaryPath.replace(/"/g, '""')}" login`,
          )
        } else {
          const proc = spawn(binaryPath, ['login'], {
            detached: true,
            stdio: 'ignore',
          })
          proc.unref()
        }
      }

      return await getCombinedAssistantStatus({ forceRefresh: true })
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.assistantOpenInstallTerminal,
    async (event, rawProvider: AgentProvider) => {
      assertAuthorizedSender(event)
      const provider = assertAgentProvider(rawProvider)
      const command = AGENT_INSTALL_COMMANDS[provider]
      if (process.platform === 'darwin') {
        await openMacOsTerminalWithCommand(command)
      } else if (process.platform === 'win32') {
        openWindowsTerminalWithCommand(command)
      }
    },
  )

  ipcMain.handle(
    IPC_CHANNELS.assistantSendMessage,
    async (event, input: AssistantSendInput) => {
      assertAuthorizedSender(event)

      const emit = (assistantEvent: Parameters<LocalAgentDriver['runTurn']>[1] extends (e: infer E) => void ? E : never) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.assistantEvent, assistantEvent)
        }
      }

      const status = await getCombinedAssistantStatus()
      let chosenProvider: AgentProvider | undefined
      if (input.provider && status.providers[input.provider].available) {
        chosenProvider = input.provider
      } else if (status.recommendedProvider) {
        chosenProvider = status.recommendedProvider
      } else if (status.providers.claude.available) {
        chosenProvider = 'claude'
      } else if (status.providers.codex.available) {
        chosenProvider = 'codex'
      }

      if (!chosenProvider) {
        emit({
          type: 'turn_failed',
          runId: input.runId,
          error:
            'לא נמצא ספק עוזר זמין. התקינו והתחברו ל-Claude Code או ל-Codex.',
        })
        return
      }

      activeRunProviders.set(input.runId, chosenProvider)
      try {
        await getAgentDriver(chosenProvider).runTurn(
          { ...input, provider: chosenProvider },
          emit,
        )
      } finally {
        activeRunProviders.delete(input.runId)
      }
    },
  )

  ipcMain.handle(IPC_CHANNELS.assistantAbort, (event, runId: string) => {
    assertAuthorizedSender(event)
    const provider = activeRunProviders.get(runId)
    if (provider) {
      getAgentDriver(provider).abort(runId)
      return
    }
    codexDriverInstance?.abort(runId)
    claudeDriverInstance?.abort(runId)
  })

  ipcMain.handle(
    IPC_CHANNELS.assistantDeleteSession,
    async (event, sessionId: string) => {
      assertAuthorizedSender(event)
      await Promise.allSettled([
        codexDriverInstance?.deleteSession(sessionId),
        claudeDriverInstance?.deleteSession(sessionId),
      ])
    },
  )

  ipcMain.handle(IPC_CHANNELS.mobileSync, async (event, command: unknown) => {
    assertAuthorizedSender(event)
    try {
      return await mobilePublisher.execute(command)
    } catch {
      throw new Error('לא ניתן לעדכן את הסנכרון. יש לבדוק את ההגדרות ואת הגישה לאחסון המאובטח.')
    }
  })

  ipcMain.handle(IPC_CHANNELS.relayGetStatus, async (event) => {
    assertAuthorizedSender(event)
    return await relayPublisher.getStatus()
  })

  ipcMain.handle(
    IPC_CHANNELS.relaySaveConfig,
    async (event, input: RelaySaveConfigInput) => {
      assertAuthorizedSender(event)
      return await relayPublisher.saveConfig(input)
    },
  )

  ipcMain.handle(IPC_CHANNELS.relayClearConfig, async (event) => {
    assertAuthorizedSender(event)
    return await relayPublisher.clearConfig()
  })

  ipcMain.handle(IPC_CHANNELS.relayPublishNow, async (event) => {
    assertAuthorizedSender(event)
    return await relayPublisher.publishNow()
  })

  ipcMain.handle(IPC_CHANNELS.relayCheckHealth, async (event) => {
    assertAuthorizedSender(event)
    return await relayPublisher.checkHealth()
  })

  ipcMain.handle(
    IPC_CHANNELS.relayDeployCloudflare,
    async (event, input?: RelayDeployInput) => {
      assertAuthorizedSender(event)
      return await relayPublisher.deployCloudflare(input, (step) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.relayDeployProgress, step)
        }
      })
    },
  )

  ipcMain.handle(IPC_CHANNELS.backupGetInfo, (event) => {
    assertAuthorizedSender(event)
    const dbPath = getDbPath()
    let dbSizeBytes = 0
    try {
      dbSizeBytes = fs.statSync(dbPath).size
    } catch {
      dbSizeBytes = 0
    }
    return {
      dbPath,
      dbSizeBytes,
      autoBackups: listAutoBackups(dbPath),
    }
  })

  ipcMain.handle(IPC_CHANNELS.backupExport, async (event) => {
    assertAuthorizedSender(event)
    const today = new Date().toISOString().slice(0, 10)
    const defaultPath = path.join(
      app.getPath('downloads'),
      `Tuck-backup-${today}.db`,
    )
    const dialogOpts: Electron.SaveDialogOptions = {
      title: 'שמירת גיבוי מקומי של Tuck',
      defaultPath,
      filters: [{ name: 'Tuck Backup', extensions: ['db'] }],
    }
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts)

    if (result.canceled || !result.filePath) {
      return { cancelled: true }
    }

    const exported = exportDatabaseBackup(
      getLocalBackend().backendDb,
      result.filePath,
    )
    return {
      cancelled: false,
      path: exported.path,
      sizeBytes: exported.sizeBytes,
    }
  })

  ipcMain.handle(IPC_CHANNELS.backupRestore, async (event) => {
    assertAuthorizedSender(event)
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'בחירת קובץ גיבוי לשחזור',
      defaultPath: app.getPath('downloads'),
      properties: ['openFile'],
      filters: [{ name: 'Tuck Backup', extensions: ['db', 'bak'] }],
    }
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts)

    if (result.canceled || !result.filePaths[0]) {
      return { cancelled: true }
    }

    const sourcePath = result.filePaths[0]
    const dbPath = getDbPath()

    if (path.resolve(sourcePath) === path.resolve(dbPath)) {
      throw new Error('לא ניתן לשחזר מתוך קובץ מסד הנתונים הפעיל.')
    }

    const validation = validateBackupFile(sourcePath)
    if (!validation.ok) {
      throw new Error(validation.error)
    }

    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const safetyBackupPath = path.join(
      path.dirname(dbPath),
      `${path.basename(dbPath)}.pre-restore-${ts}.bak`,
    )

    await getScheduler().runWithSyncLock(async () => {
      exportDatabaseBackup(getLocalBackend().backendDb, safetyBackupPath)

      // Cleanly close active backend & tRPC IPC before replacing the DB file.
      disposeTrpcIpc?.()
      disposeTrpcIpc = null
      localBackendInstance?.close()
      localBackendInstance = null
      collectorInstance = null

      try {
        fs.copyFileSync(sourcePath, dbPath)
        try {
          fs.chmodSync(dbPath, 0o600)
        } catch {
          // Best-effort permission tightening.
        }
        fs.rmSync(`${dbPath}-wal`, { force: true })
        fs.rmSync(`${dbPath}-shm`, { force: true })

        // Re-open backend (automatically runs any pending Drizzle migrations & re-registers tRPC IPC).
        getLocalBackend()
        mobilePublisher.changed()
      } catch (error) {
        // Roll back to the automatic safety backup so the app stays operational.
        try {
          fs.copyFileSync(safetyBackupPath, dbPath)
          fs.rmSync(`${dbPath}-wal`, { force: true })
          fs.rmSync(`${dbPath}-shm`, { force: true })
          getLocalBackend()
        } catch {
          // Ignore secondary rollback failure; surface original error.
        }
        throw new Error(
          error instanceof Error
            ? `שחזור הגיבוי נכשל (${error.message}). הנתונים הקודמים נשמרו.`
            : 'שחזור הגיבוי נכשל. הנתונים הקודמים נשמרו.',
        )
      }
    })

    return {
      cancelled: false,
      restoredFrom: sourcePath,
      safetyBackupPath,
      summary: validation.summary,
    }
  })

  ipcMain.handle(IPC_CHANNELS.openLogsFolder, async (event) => {
    assertAuthorizedSender(event)
    crashLogger.ensureDir()
    await shell.openPath(crashLogger.logsDir)
  })

  ipcMain.handle(IPC_CHANNELS.appCheckForUpdates, async (event) => {
    assertAuthorizedSender(event)
    const canInstallOta = getOtaAppBundlePath() !== null
    const info = await checkGitHubReleaseUpdate({
      currentVersion: app.getVersion(),
      canInstallOta,
    })
    latestUpdateInfo = info
    return info
  })

  ipcMain.handle(
    IPC_CHANNELS.appOpenUpdateUrl,
    async (event, url: string) => {
      assertAuthorizedSender(event)
      if (typeof url !== 'string' || !isAllowedGitHubReleaseUrl(url)) {
        throw new Error('Invalid update URL')
      }
      await shell.openExternal(url)
    },
  )

  ipcMain.handle(IPC_CHANNELS.appInstallUpdate, async (event) => {
    assertAuthorizedSender(event)
    if (isInstallingUpdate) {
      throw new Error('העדכון כבר נמצא בתהליך התקנה.')
    }

    const appBundlePath = getOtaAppBundlePath()
    if (!appBundlePath) {
      throw new Error('התקנה אוטומטית זמינה רק בגרסת macOS ארוזה.')
    }

    const updateInfo =
      latestUpdateInfo?.updateAvailable && latestUpdateInfo.canInstallOta
        ? latestUpdateInfo
        : await checkGitHubReleaseUpdate({
            currentVersion: app.getVersion(),
            canInstallOta: true,
          })
    latestUpdateInfo = updateInfo

    if (!updateInfo.updateAvailable || !updateInfo.canInstallOta) {
      throw new Error('לא נמצא עדכון אוטומטי זמין להתקנה.')
    }

    isInstallingUpdate = true
    try {
      await installMacOtaUpdate({
        updateInfo,
        appBundlePath,
        pid: process.pid,
        onProgress: (progress) => {
          broadcastToWindows(IPC_CHANNELS.appUpdateProgress, progress)
        },
        onBeforeQuit: () => {
          isQuitting = true
        },
      })
      setTimeout(() => {
        app.quit()
      }, 150)
    } catch (error) {
      isInstallingUpdate = false
      throw error
    }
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
  const isMac = process.platform === 'darwin'
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Tuck · ניהול משק בית',
    backgroundColor: getWindowBackgroundColor(),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 18, y: 18 },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  win.on('enter-full-screen', () => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.fullScreenChanged, true)
    }
  })

  win.on('leave-full-screen', () => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.fullScreenChanged, false)
    }
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isRendererUrl(targetUrl)) event.preventDefault()
  })

  win.webContents.on('render-process-gone', (_event, details) => {
    crashLogger.logError(
      'render-process-gone',
      `reason=${details.reason} exitCode=${details.exitCode}`,
    )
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
  codexDriverInstance?.dispose()
  codexDriverInstance = null
  claudeDriverInstance?.dispose()
  claudeDriverInstance = null
  schedulerInstance?.stop()
  disposeTrpcIpc?.()
  disposeTrpcIpc = null
  localBackendInstance?.close()
  localBackendInstance = null
})

app.whenReady().then(async () => {
  if (!app.isPackaged && process.platform === 'darwin') {
    app.dock?.setIcon(path.join(app.getAppPath(), 'build', 'icon.png'))
  }
  nativeTheme.on('updated', () => {
    syncWindowBackgroundColors()
  })
  configureContentSecurityPolicy()
  const backend = getLocalBackend()
  registerIpcHandlers()
  void mobilePublisher.retry(true)
  setInterval(() => void mobilePublisher.retry(), 60_000).unref()
  await getScheduler().start()
  createTray()
  createMainWindow()

  // Best-effort startup BOI FX, stock quote, and local agent warm-up.
  const caller = backend.createCaller()
  void Promise.allSettled([
    caller.fx.syncBoiRates(),
    caller.fx.syncSymbolPrices(),
    getCombinedAssistantStatus(),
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
