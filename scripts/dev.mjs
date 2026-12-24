#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

function readSiteUrl() {
  const envPath = path.join(rootDir, '.env.local')
  if (!existsSync(envPath)) return 'http://127.0.0.1:3211'
  const match = readFileSync(envPath, 'utf8').match(/^VITE_CONVEX_SITE_URL=(.+)$/m)
  return (match?.[1]?.trim() || 'http://127.0.0.1:3211').replace(/\/$/, '')
}

async function waitForHttp(url, timeoutMs = 45_000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2_000) })
      return true
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
  return false
}

const children = []
let shuttingDown = false

function startProcess(label, command, args) {
  const child = spawn(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
  })
  children.push(child)
  child.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`[${label}] exited with code ${code}`)
    }
  })
  return child
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM')
    }
  }
  process.exit(exitCode)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

// 1. Start Convex + Web workspace
const convexProc = startProcess('convex+web', 'npx', [
  'convex',
  'dev',
  '--start',
  'npm -w @famfin/web run dev',
])

convexProc.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 1)
})

// 2. Wait for local Convex HTTP endpoint, then sync local dev tokens via doctor --fix
const siteUrl = readSiteUrl()
const ready = await waitForHttp(`${siteUrl}/api/v1/sync-plan`)
if (ready) {
  const doctorProc = spawn(process.execPath, ['scripts/doctor.mjs', '--fix'], {
    cwd: rootDir,
    stdio: 'inherit',
  })
  await new Promise((resolve) => doctorProc.on('close', resolve))
} else {
  console.warn(`[dev] Convex HTTP endpoint (${siteUrl}) did not respond in time; starting companion anyway.`)
}

// 3. Start Electron Companion
startProcess('companion', 'npm', ['-w', '@famfin/companion', 'run', 'dev'])
