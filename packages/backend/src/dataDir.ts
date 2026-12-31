import os from 'node:os'
import path from 'node:path'

export const TUCK_DB_FILENAME = 'tuck.db'

export interface ResolveTuckDataDirOptions {
  platform?: NodeJS.Platform
  homeDir?: string
  appDataDir?: string
}

/**
 * Resolves the unified Tuck local data directory consistently across
 * packaged Electron (`Tuck.app`), dev mode, `@tuck/cli`, and standalone
 * `@tuck/mcp`.
 */
export function resolveTuckDataDir(options: ResolveTuckDataDirOptions = {}) {
  const platform = options.platform ?? process.platform
  const homeDir = options.homeDir ?? os.homedir()

  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'Tuck')
  }

  if (platform === 'win32') {
    const appData =
      options.appDataDir ??
      process.env.APPDATA ??
      path.join(homeDir, 'AppData', 'Roaming')
    return path.join(appData, 'Tuck')
  }

  return path.join(homeDir, '.tuck')
}

export function resolveTuckDbPath(options: ResolveTuckDataDirOptions = {}) {
  return path.join(resolveTuckDataDir(options), TUCK_DB_FILENAME)
}
