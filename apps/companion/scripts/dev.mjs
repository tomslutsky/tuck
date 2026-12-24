import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const rendererUrl = process.env.ELECTRON_RENDERER_URL || 'http://127.0.0.1:5174'

function runCommand(command, args, options = {}) {
  return spawn(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
    ...options,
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
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`)
}

// 1. Build Electron main + preload bundles first
const buildProc = runCommand(process.execPath, ['scripts/build-electron.mjs'])
await new Promise((resolve, reject) => {
  buildProc.on('exit', (code) =>
    code === 0
      ? resolve()
      : reject(new Error(`Electron build failed with code ${code}`)),
  )
})

// 2. Start Vite dev server
const viteProc = runCommand('npx', ['vite', '--host', '127.0.0.1', '--port', '5174'])

let electronProc = null
let shuttingDown = false

function shutdown(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  if (electronProc && !electronProc.killed) {
    electronProc.kill('SIGTERM')
  }
  if (viteProc && !viteProc.killed) {
    viteProc.kill('SIGTERM')
  }
  process.exit(exitCode)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

viteProc.on('exit', (code) => {
  if (!shuttingDown) {
    shutdown(code ?? 1)
  }
})

await waitForServer(rendererUrl)

// 3. Launch Electron pointed at the Vite dev server
electronProc = runCommand('npx', ['electron', '.'], {
  env: {
    ...process.env,
    ELECTRON_RENDERER_URL: rendererUrl,
  },
})

electronProc.on('exit', (code) => {
  shutdown(code ?? 0)
})
