import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const FAMFIN_DB_FILENAME = 'famfin.db'

export interface ResolveFamFinDataDirOptions {
  platform?: NodeJS.Platform
  homeDir?: string
  appDataDir?: string
  existsSync?: (targetPath: string) => boolean
}

/**
 * Resolves the unified FamFin local data directory consistently across
 * packaged Electron (`FamFin.app`), dev mode, `@famfin/cli`, and standalone
 * `@famfin/mcp`.
 *
 * Safe fallback: if the canonical `FamFin/famfin.db` does not exist yet while
 * the legacy `@famfin/desktop/famfin.db` does exist, returns the legacy
 * directory so existing users never silently open a blank database.
 */
export function resolveFamFinDataDir(
  options: ResolveFamFinDataDirOptions = {},
) {
  const platform = options.platform ?? process.platform
  const homeDir = options.homeDir ?? os.homedir()
  const existsSync = options.existsSync ?? fs.existsSync

  let canonicalDir: string
  let legacyDir: string

  if (platform === 'darwin') {
    const appSupport = path.join(homeDir, 'Library', 'Application Support')
    canonicalDir = path.join(appSupport, 'FamFin')
    legacyDir = path.join(appSupport, '@famfin', 'desktop')
  } else if (platform === 'win32') {
    const appData =
      options.appDataDir ??
      process.env.APPDATA ??
      path.join(homeDir, 'AppData', 'Roaming')
    canonicalDir = path.join(appData, 'FamFin')
    legacyDir = path.join(appData, '@famfin', 'desktop')
  } else {
    canonicalDir = path.join(homeDir, '.famfin')
    legacyDir = path.join(homeDir, '.config', '@famfin', 'desktop')
  }

  const canonicalDbPath = path.join(canonicalDir, FAMFIN_DB_FILENAME)
  if (!existsSync(canonicalDbPath)) {
    const legacyDbPath = path.join(legacyDir, FAMFIN_DB_FILENAME)
    if (existsSync(legacyDbPath)) {
      return legacyDir
    }
  }

  return canonicalDir
}

export function resolveFamFinDbPath(
  options: ResolveFamFinDataDirOptions = {},
) {
  return path.join(resolveFamFinDataDir(options), FAMFIN_DB_FILENAME)
}
