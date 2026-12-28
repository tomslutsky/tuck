import { describe, expect, it } from 'vitest'
import { resolveUnpackedElectronAsset } from './packagedPaths.ts'

describe('resolveUnpackedElectronAsset', () => {
  it('returns the normal path when not packaged', () => {
    expect(
      resolveUnpackedElectronAsset(
        '/repo/apps/desktop/dist/electron',
        'famfin-mcp.mjs',
        false,
      ),
    ).toBe('/repo/apps/desktop/dist/electron/famfin-mcp.mjs')

    expect(
      resolveUnpackedElectronAsset(
        '/repo/apps/desktop/dist/electron',
        'drizzle',
        false,
      ),
    ).toBe('/repo/apps/desktop/dist/electron/drizzle')
  })

  it('rewrites app.asar to app.asar.unpacked when packaged', () => {
    expect(
      resolveUnpackedElectronAsset(
        '/Applications/FamFin.app/Contents/Resources/app.asar/dist/electron',
        'famfin-mcp.mjs',
        true,
      ),
    ).toBe(
      '/Applications/FamFin.app/Contents/Resources/app.asar.unpacked/dist/electron/famfin-mcp.mjs',
    )

    expect(
      resolveUnpackedElectronAsset(
        '/Applications/FamFin.app/Contents/Resources/app.asar/dist/electron',
        'drizzle',
        true,
      ),
    ).toBe(
      '/Applications/FamFin.app/Contents/Resources/app.asar.unpacked/dist/electron/drizzle',
    )
  })

  it('leaves non-asar packaged directories untouched', () => {
    expect(
      resolveUnpackedElectronAsset(
        '/Applications/FamFin.app/Contents/Resources/app/dist/electron',
        'drizzle',
        true,
      ),
    ).toBe('/Applications/FamFin.app/Contents/Resources/app/dist/electron/drizzle')
  })
})
