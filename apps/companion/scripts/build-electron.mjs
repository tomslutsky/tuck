import { build } from 'esbuild'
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
      external: ['electron', 'israeli-bank-scrapers', 'israeli-bank-scrapers/*', 'zod'],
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
  }
}

const isDirectRun =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename

if (isDirectRun) {
  const configs = getElectronBuildConfigs()
  await Promise.all([build(configs.main), build(configs.preload)])
  console.log('Built Electron main and preload bundles.')
}
