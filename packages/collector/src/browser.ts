import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MACOS_BROWSER_CANDIDATES = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'Arc.app/Contents/MacOS/Arc',
  'Chromium.app/Contents/MacOS/Chromium',
]

const LINUX_BROWSER_CANDIDATES = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/brave-browser',
]

export interface ResolveBrowserOptions {
  customPath?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  homeDir?: string
  existsSync?: (filePath: string) => boolean
}

function resolveMacAppBundle(
  candidate: string,
  exists: (filePath: string) => boolean,
) {
  if (!candidate.endsWith('.app')) return candidate
  const appName = path.basename(candidate, '.app')
  const macOsBinary = path.join(candidate, 'Contents', 'MacOS', appName)
  if (exists(macOsBinary)) return macOsBinary
  const macOsDir = path.join(candidate, 'Contents', 'MacOS')
  try {
    const entries = fs.readdirSync(macOsDir)
    if (entries[0]) return path.join(macOsDir, entries[0])
  } catch {
    // Fall through to original candidate
  }
  return candidate
}

/**
 * Resolves a locally installed Chromium-based browser executable so bank
 * scraping works out of the box without a separate Puppeteer Chromium download.
 * Returns `undefined` if none is found (allowing Puppeteer's bundled cache if present).
 */
export function resolveBrowserExecutablePath(
  options: ResolveBrowserOptions = {},
) {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const homeDir = options.homeDir ?? os.homedir()
  const exists = options.existsSync ?? fs.existsSync

  const custom = options.customPath?.trim()
  if (custom) {
    const resolvedCustom =
      platform === 'darwin' ? resolveMacAppBundle(custom, exists) : custom
    if (exists(resolvedCustom)) return resolvedCustom
  }

  const explicit = env.TUCK_CHROME_PATH?.trim() || env.PUPPETEER_EXECUTABLE_PATH?.trim()
  if (explicit) {
    const resolvedExplicit =
      platform === 'darwin' ? resolveMacAppBundle(explicit, exists) : explicit
    if (exists(resolvedExplicit)) return resolvedExplicit
  }

  const candidates: Array<string> = []
  if (platform === 'darwin') {
    for (const rel of MACOS_BROWSER_CANDIDATES) {
      candidates.push(path.join('/Applications', rel))
      candidates.push(path.join(homeDir, 'Applications', rel))
    }
  } else if (platform === 'linux') {
    candidates.push(...LINUX_BROWSER_CANDIDATES)
  } else if (platform === 'win32') {
    const localAppData =
      env.LOCALAPPDATA ?? path.win32.join(homeDir, 'AppData', 'Local')
    const programFiles = env.PROGRAMFILES ?? 'C:\\Program Files'
    const programFilesX86 =
      env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)'
    candidates.push(
      path.win32.join(
        localAppData,
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      path.win32.join(
        programFiles,
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      path.win32.join(
        programFilesX86,
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      path.win32.join(
        programFilesX86,
        'Microsoft',
        'Edge',
        'Application',
        'msedge.exe',
      ),
      path.win32.join(
        programFiles,
        'Microsoft',
        'Edge',
        'Application',
        'msedge.exe',
      ),
      path.win32.join(
        localAppData,
        'BraveSoftware',
        'Brave-Browser',
        'Application',
        'brave.exe',
      ),
      path.win32.join(
        programFiles,
        'BraveSoftware',
        'Brave-Browser',
        'Application',
        'brave.exe',
      ),
    )
  }

  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate
    }
  }

  return undefined
}
