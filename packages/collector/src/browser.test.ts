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

  it('finds installed Chrome, Edge, or Brave on Windows', () => {
    const chromeX86 =
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    expect(
      resolveBrowserExecutablePath({
        platform: 'win32',
        env: {
          LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
          PROGRAMFILES: 'C:\\Program Files',
          'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
        },
        existsSync: (p) => p === chromeX86,
      }),
    ).toBe(chromeX86)

    const braveWin =
      'C:\\Users\\demo\\AppData\\Local\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
    expect(
      resolveBrowserExecutablePath({
        platform: 'win32',
        env: {
          LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
          PROGRAMFILES: 'C:\\Program Files',
          'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
        },
        existsSync: (p) => p === braveWin,
      }),
    ).toBe(braveWin)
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
