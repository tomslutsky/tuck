import path from 'node:path'

const ASAR_SEGMENT_RE = /([/\\])app\.asar([/\\]|$)/

/**
 * Resolves an asset bundled alongside `dist/electron/main.mjs` that is
 * unpacked via `electron-builder`'s `asarUnpack` (such as Drizzle `.sql`
 * migrations or the `famfin-mcp.mjs` child-process entrypoint).
 */
export function resolveUnpackedElectronAsset(
  baseDir: string,
  relativePath: string,
  isPackaged: boolean,
) {
  const resolved = path.join(baseDir, relativePath)
  if (!isPackaged) return resolved
  return resolved.replace(ASAR_SEGMENT_RE, '$1app.asar.unpacked$2')
}
