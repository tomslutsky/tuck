import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { context as esbuildContext } from 'esbuild'
import { copyMigrations, getElectronBuildConfigs } from './build-electron.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const companionDir = path.resolve(__dirname, '..')
const workspaceRoot = path.resolve(companionDir, '..', '..')
const rendererUrl = process.env.ELECTRON_RENDERER_URL || 'http://127.0.0.1:5174'
const isPosix = process.platform !== 'win32'

function resolveBin(name) {
  const ext = process.platform === 'win32' ? '.cmd' : ''
  const candidates = [
    path.join(companionDir, 'node_modules', '.bin', `${name}${ext}`),
    path.join(workspaceRoot, 'node_modules', '.bin', `${name}${ext}`),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return name
}

function spawnManaged(command, args, options = {}) {
  return spawn(command, args, {
    cwd: companionDir,
    stdio: 'inherit',
    detached: isPosix,
    ...options,
  })
}

function killTree(child, signal = 'SIGTERM') {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  try {
    if (isPosix && child.pid) {
      process.kill(-child.pid, signal)
    } else {
      child.kill(signal)
    }
  } catch {
    // Process already exited.
  }
}

async function stopChild(child, timeoutMs = 2_500) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  await new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    child.once('exit', finish)
    killTree(child, 'SIGTERM')
    const timer = setTimeout(() => {
      killTree(child, 'SIGKILL')
      finish()
    }, timeoutMs)
  })
}

async function waitForServer(url, timeoutMs = 30_000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const req = http.get(url, (res) => {
        res.resume()
        resolve(res.statusCode !== undefined && res.statusCode < 500)
      })
      req.on('error', () => resolve(false))
      req.setTimeout(1_000, () => {
        req.destroy()
        resolve(false)
      })
    })
    if (ok) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`)
}

const viteBin = resolveBin('vite')
const electronBin = resolveBin('electron')

let viteProc = null
let electronProc = null
let mainCtx = null
let preloadCtx = null
let mcpCtx = null
let shuttingDown = false
let electronReadyToLaunch = false
let restartingElectron = false
let restartTimer = null

async function shutdown(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  if (restartTimer) clearTimeout(restartTimer)

  await Promise.allSettled([
    mainCtx?.dispose(),
    preloadCtx?.dispose(),
    mcpCtx?.dispose(),
    stopChild(electronProc),
    stopChild(viteProc),
  ])
  process.exit(exitCode)
}

function launchElectron() {
  if (shuttingDown) return
  electronProc = spawnManaged(electronBin, ['.'], {
    env: {
      ...process.env,
      ELECTRON_RENDERER_URL: rendererUrl,
    },
  })

  const current = electronProc
  current.on('exit', (code) => {
    if (electronProc === current) {
      electronProc = null
    }
    if (shuttingDown || restartingElectron) return
    void shutdown(code ?? 0)
  })
}

function scheduleElectronRestart(label) {
  if (!electronReadyToLaunch || shuttingDown) return
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = setTimeout(async () => {
    restartTimer = null
    if (shuttingDown) return
    console.log(`[electron] Rebuilt ${label}; restarting Electron...`)
    copyMigrations(companionDir)
    restartingElectron = true
    try {
      await stopChild(electronProc)
    } finally {
      restartingElectron = false
    }
    launchElectron()
  }, 150)
}

function createWatchPlugin(label) {
  let resolveInitialBuild
  let rejectInitialBuild
  const initialBuildPromise = new Promise((resolve, reject) => {
    resolveInitialBuild = resolve
    rejectInitialBuild = reject
  })
  let initialBuildSettled = false

  return {
    initialBuildPromise,
    plugin: {
      name: `watch-restart-${label}`,
      setup(build) {
        build.onEnd((result) => {
          if (!initialBuildSettled) {
            initialBuildSettled = true
            if (result.errors.length > 0) {
              rejectInitialBuild(new Error(`Initial ${label} build failed`))
            } else {
              resolveInitialBuild()
            }
            return
          }
          if (result.errors.length > 0) {
            console.error(
              `[electron] ${label} rebuild failed; keeping current Electron process.`,
            )
            return
          }
          scheduleElectronRestart(label)
        })
      },
    },
  }
}

process.on('SIGINT', () => void shutdown(0))
process.on('SIGTERM', () => void shutdown(0))

try {
  // 1. Start Vite renderer dev server and esbuild watch contexts in parallel
  viteProc = spawnManaged(viteBin, ['--host', '127.0.0.1', '--port', '5174', '--strictPort'])
  viteProc.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[vite] Exited unexpectedly (code ${code ?? 'unknown'}).`)
      void shutdown(code ?? 1)
    }
  })

  const configs = getElectronBuildConfigs(companionDir)
  copyMigrations(companionDir)
  const mainWatch = createWatchPlugin('main')
  const preloadWatch = createWatchPlugin('preload')
  const mcpWatch = createWatchPlugin('mcp')

  ;[mainCtx, preloadCtx, mcpCtx] = await Promise.all([
    esbuildContext({
      ...configs.main,
      plugins: [mainWatch.plugin],
    }),
    esbuildContext({
      ...configs.preload,
      plugins: [preloadWatch.plugin],
    }),
    esbuildContext({
      ...configs.mcp,
      plugins: [mcpWatch.plugin],
    }),
  ])

  // Start watching (esbuild runs the initial build immediately) and wait for Vite simultaneously
  await Promise.all([mainCtx.watch(), preloadCtx.watch(), mcpCtx.watch()])
  await Promise.all([
    mainWatch.initialBuildPromise,
    preloadWatch.initialBuildPromise,
    mcpWatch.initialBuildPromise,
    waitForServer(rendererUrl),
  ])

  console.log('[electron] Main & preload watch active. Launching Electron...')
  electronReadyToLaunch = true
  launchElectron()
} catch (err) {
  console.error('[electron] Failed to start:', err instanceof Error ? err.message : String(err))
  await shutdown(1)
}
