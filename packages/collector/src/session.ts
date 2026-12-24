import { chmod, mkdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RAW_INGESTION_PROVIDERS } from '@famfin/shared'
import type { RawIngestionPayload } from '@famfin/shared'

type RawIngestionProvider = RawIngestionPayload['source']['provider']

const VALID_PROVIDER_SET = new Set<string>(RAW_INGESTION_PROVIDERS)

export interface BrowserSessionStatus {
  provider: RawIngestionProvider
  profileDir: string
  exists: boolean
}

export function assertValidProvider(
  provider: string,
): asserts provider is RawIngestionProvider {
  if (!VALID_PROVIDER_SET.has(provider)) {
    throw new Error(`Unsupported provider "${provider}"`)
  }
}

export function getDefaultProfileBaseDir(
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
): string {
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'FamFin', 'profiles')
  }
  return path.join(homeDir, '.config', 'famfin', 'profiles')
}

export function getProviderProfileDir(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
): string {
  assertValidProvider(provider)
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(resolvedBase, provider)
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Resolved profile directory escapes base directory')
  }
  return resolvedTarget
}

export async function ensureProviderProfileDir(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
): Promise<string> {
  const profileDir = getProviderProfileDir(provider, baseDir)
  await mkdir(profileDir, { recursive: true, mode: 0o700 })
  await chmod(profileDir, 0o700)
  return profileDir
}

export async function getBrowserSessionStatus(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
): Promise<BrowserSessionStatus> {
  const profileDir = getProviderProfileDir(provider, baseDir)
  let exists = false
  try {
    const info = await stat(profileDir)
    exists = info.isDirectory()
  } catch {
    exists = false
  }
  return {
    provider,
    profileDir,
    exists,
  }
}

export async function resetBrowserSession(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
): Promise<void> {
  const profileDir = getProviderProfileDir(provider, baseDir)
  await rm(profileDir, { recursive: true, force: true })
}
