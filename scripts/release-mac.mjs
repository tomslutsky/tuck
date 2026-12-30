#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const desktopPkgPath = path.join(rootDir, 'apps/desktop/package.json')
const releaseDir = path.join(rootDir, 'apps/desktop/release')

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    cwd: options.cwd ?? rootDir,
    stdio: options.stdio ?? 'inherit',
    encoding: 'utf8',
  })
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
  return res
}

const pkg = JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8'))
const version = pkg.version
const tag = `v${version}`

console.log(`=== Publishing Tuck ${tag} (macOS arm64) ===`)

// Clean previous version's artifacts so we only hash/upload current version
if (fs.existsSync(releaseDir)) {
  for (const entry of fs.readdirSync(releaseDir)) {
    if (
      entry.endsWith('.dmg') ||
      entry.endsWith('.zip') ||
      entry.endsWith('.blockmap') ||
      entry === 'SHA256SUMS.txt'
    ) {
      fs.rmSync(path.join(releaseDir, entry), { force: true })
    }
  }
}

console.log('\n1/4 Running typecheck & tests...')
run('npm', ['run', 'typecheck'])
run('npm', ['test'])

console.log('\n2/4 Building macOS arm64 .dmg + .zip...')
run('npm', ['run', 'package:mac'])

const dmgFile = `Tuck-${version}-arm64.dmg`
const zipFile = `Tuck-${version}-arm64-mac.zip`
const dmgBlockmap = `${dmgFile}.blockmap`
const zipBlockmap = `${zipFile}.blockmap`

for (const file of [dmgFile, zipFile]) {
  if (!fs.existsSync(path.join(releaseDir, file))) {
    console.error(`Expected artifact missing: ${file}`)
    process.exit(1)
  }
}

console.log('\n3/4 Generating SHA256SUMS.txt...')
const sha = run('shasum', ['-a', '256', dmgFile, zipFile], {
  cwd: releaseDir,
  stdio: 'pipe',
})
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), sha.stdout, 'utf8')
console.log(sha.stdout.trim())

const uploadFiles = [dmgFile, zipFile, 'SHA256SUMS.txt']
for (const optional of [dmgBlockmap, zipBlockmap]) {
  if (fs.existsSync(path.join(releaseDir, optional))) {
    uploadFiles.push(optional)
  }
}

const installNotes = `### Install / Upgrade on macOS (Apple Silicon)
1. **First-time install:** Download \`${dmgFile}\` below, drag **Tuck** into **Applications**, and clear the unsigned download quarantine flag once in Terminal:
   \`\`\`bash
   xattr -cr /Applications/Tuck.app
   \`\`\`
2. **Existing Tuck users:** Click **עדכן והפעל מחדש** in the in-app update toast (or **Settings → עדכוני גרסה**) to download, verify SHA-256, and update automatically.`

console.log(`\n4/4 Publishing GitHub Release ${tag}...`)
const existing = spawnSync('gh', ['release', 'view', tag], {
  cwd: rootDir,
  stdio: 'ignore',
})

const uploadPaths = uploadFiles.map((f) => path.join(releaseDir, f))
if (existing.status === 0) {
  run('gh', ['release', 'upload', tag, '--clobber', ...uploadPaths])
} else {
  run('gh', [
    'release',
    'create',
    tag,
    ...uploadPaths,
    '--title',
    `Tuck ${tag}`,
    '--notes',
    installNotes,
    '--generate-notes',
  ])
}

console.log(`\nPublished Tuck ${tag} successfully!`)
