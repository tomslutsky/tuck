import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const defaultRootDir = path.resolve(__dirname, '..')

export function getElectronBuildConfigs(rootDir = defaultRootDir) {
  return {
    main: {
      entryPoints: [path.join(rootDir, 'electron/main.ts')],
      outfile: path.join(rootDir, 'dist/electron/main.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: [
        'electron',
        'better-sqlite3',
        'israeli-bank-scrapers',
        'israeli-bank-scrapers/*',
        'zod',
      ],
      sourcemap: true,
    },
    preload: {
      entryPoints: [path.join(rootDir, 'electron/preload.ts')],
      outfile: path.join(rootDir, 'dist/electron/preload.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      sourcemap: true,
    },
    mcp: {
      entryPoints: [
        path.resolve(rootDir, '../../packages/mcp/src/stdio.ts'),
      ],
      outfile: path.join(rootDir, 'dist/electron/famfin-mcp.mjs'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: ['better-sqlite3', 'zod'],
      sourcemap: true,
    },
  }
}

export function copyMigrations(rootDir = defaultRootDir) {
  const sourceDir = path.resolve(rootDir, '../../packages/backend/drizzle')
  const targetDir = path.join(rootDir, 'dist/electron/drizzle')
  if (fs.existsSync(sourceDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true })
    fs.cpSync(sourceDir, targetDir, { recursive: true })
  }
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename

if (isDirectRun) {
  const configs = getElectronBuildConfigs()
  await Promise.all([
    build(configs.main),
    build(configs.preload),
    build(configs.mcp),
  ])
  copyMigrations()
  console.log('Built Electron main, preload, and MCP bundles.')
}
