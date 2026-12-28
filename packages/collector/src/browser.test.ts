import { describe, expect, it } from 'vitest'
import { resolveBrowserExecutablePath } from './browser.ts'

describe('resolveBrowserExecutablePath', () => {
  it('prefers FAMFIN_CHROME_PATH when set and present', () => {
    const found = resolveBrowserExecutablePath({
      platform: 'darwin',
      env: { FAMFIN_CHROME_PATH: '/custom/chrome' },
      existsSync: (p) => p === '/custom/chrome',
    })
    expect(found).toBe('/custom/chrome')
  })

  it('finds installed Google Chrome or Brave/Edge/Arc on macOS', () => {
    const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    const found = resolveBrowserExecutablePath({
      platform: 'darwin',
      env: {},
      homeDir: '/Users/demo',
      existsSync: (p) => p === brave,
    })
    expect(found).toBe(brave)
  })

  it('returns undefined when no installed browser is found', () => {
    const found = resolveBrowserExecutablePath({
      platform: 'darwin',
      env: {},
      homeDir: '/Users/demo',
      existsSync: () => false,
    })
    expect(found).toBeUndefined()
  })
})
