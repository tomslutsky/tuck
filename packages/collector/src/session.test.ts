import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ensureProviderProfileDir,
  getBrowserSessionStatus,
  getDefaultProfileBaseDir,
  getProviderProfileDir,
  resetBrowserSession,
} from './session.ts'
import type { RawIngestionProvider } from './index.ts'

describe('Persistent browser profile session management', () => {
  let tempBaseDir: string

  beforeEach(async () => {
    tempBaseDir = await mkdtemp(path.join(os.tmpdir(), 'tuck-profiles-test-'))
  })

  afterEach(async () => {
    await rm(tempBaseDir, { recursive: true, force: true })
  })

  it('computes platform-specific default profile base directories', () => {
    expect(getDefaultProfileBaseDir('darwin', '/Users/alice')).toBe(
      path.join('/Users/alice', 'Library', 'Application Support', 'Tuck', 'profiles'),
    )
    expect(getDefaultProfileBaseDir('linux', '/home/alice')).toBe(
      path.join('/home/alice', '.config', 'tuck', 'profiles'),
    )
  })

  it('creates provider profile directory with 0700 permissions and reports status', async () => {
    const before = await getBrowserSessionStatus('hapoalim', tempBaseDir)
    expect(before).toEqual({
      provider: 'hapoalim',
      profileDir: path.join(tempBaseDir, 'hapoalim'),
      exists: false,
    })

    const createdDir = await ensureProviderProfileDir('hapoalim', tempBaseDir)
    expect(createdDir).toBe(path.join(tempBaseDir, 'hapoalim'))

    const dirStat = await stat(createdDir)
    expect(dirStat.isDirectory()).toBe(true)
    if (process.platform !== 'win32') {
      expect(dirStat.mode & 0o777).toBe(0o700)
    }

    const after = await getBrowserSessionStatus('hapoalim', tempBaseDir)
    expect(after.exists).toBe(true)
  })

  it('resets only the targeted provider directory and preserves siblings', async () => {
    const hapoalimDir = await ensureProviderProfileDir('hapoalim', tempBaseDir)
    const leumiDir = await ensureProviderProfileDir('leumi', tempBaseDir)
    await writeFile(path.join(hapoalimDir, 'Cookies'), 'cookie-data', 'utf8')
    await writeFile(path.join(leumiDir, 'Cookies'), 'keep-me', 'utf8')

    await resetBrowserSession('hapoalim', tempBaseDir)

    expect((await getBrowserSessionStatus('hapoalim', tempBaseDir)).exists).toBe(false)
    expect((await getBrowserSessionStatus('leumi', tempBaseDir)).exists).toBe(true)
  })

  it('rejects invalid or path-traversal provider names', async () => {
    expect(() =>
      getProviderProfileDir('../etc' as RawIngestionProvider, tempBaseDir),
    ).toThrow(/Unsupported provider/)
    await expect(
      resetBrowserSession('not-a-bank' as RawIngestionProvider, tempBaseDir),
    ).rejects.toThrow(/Unsupported provider/)
  })
})
