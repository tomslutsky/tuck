import { chmod, mkdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RAW_INGESTION_PROVIDERS } from '@famfin/shared'
import type { RawIngestionPayload } from '@famfin/shared'

type RawIngestionProvider = RawIngestionPayload['source']['provider']

const VALID_PROVIDER_SET = new Set<string>(RAW_INGESTION_PROVIDERS)
const SAFE_PROFILE_KEY_RE = /^[A-Za-z0-9._-]+$/

export interface BrowserSessionStatus {
  provider: RawIngestionProvider
  profileKey?: string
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

export function assertValidProfileKey(profileKey: string) {
  if (
    !profileKey ||
    profileKey === '.' ||
    profileKey === '..' ||
    !SAFE_PROFILE_KEY_RE.test(profileKey)
  ) {
    throw new Error(`Invalid browser profile key "${profileKey}"`)
  }
}

export function getDefaultProfileBaseDir(
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
) {
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'FamFin', 'profiles')
  }
  return path.join(homeDir, '.config', 'famfin', 'profiles')
}

export function getProfileDir(
  profileKey: string,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  assertValidProfileKey(profileKey)
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(resolvedBase, profileKey)
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Resolved profile directory escapes base directory')
  }
  return resolvedTarget
}

export async function ensureProfileDir(
  profileKey: string,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  const profileDir = getProfileDir(profileKey, baseDir)
  await mkdir(profileDir, { recursive: true, mode: 0o700 })
  await chmod(profileDir, 0o700)
  return profileDir
}

export async function getProfileSessionStatus(
  provider: RawIngestionProvider,
  profileKey: string,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  assertValidProvider(provider)
  const profileDir = getProfileDir(profileKey, baseDir)
  let exists = false
  try {
    const info = await stat(profileDir)
    exists = info.isDirectory()
  } catch {
    exists = false
  }
  return {
    provider,
    profileKey,
    profileDir,
    exists,
  }
}

export async function resetProfileDir(
  profileKey: string,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  const profileDir = getProfileDir(profileKey, baseDir)
  await rm(profileDir, { recursive: true, force: true })
}

export function getProviderProfileDir(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  assertValidProvider(provider)
  return getProfileDir(provider, baseDir)
}

export async function ensureProviderProfileDir(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
) {
  assertValidProvider(provider)
  return ensureProfileDir(provider, baseDir)
}

export async function getBrowserSessionStatus(
  provider: RawIngestionProvider,
  baseDir: string = getDefaultProfileBaseDir(),
) {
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
) {
  const profileDir = getProviderProfileDir(provider, baseDir)
  await rm(profileDir, { recursive: true, force: true })
}
