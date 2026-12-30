import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  isAllowedGitHubReleaseUrl,
  parseSha256Sums,
} from './updateChecker.ts'
import type { AppUpdateInfo, AppUpdateProgress } from './agentTypes.ts'

const execFileAsync = promisify(execFile)

export async function verifyFileSha256(filePath: string, expectedHex: string) {
  const normalizedExpected = expectedHex.trim().toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    return false
  }

  const actualDigest = await new Promise<Buffer>((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => {
      hash.update(chunk)
    })
    stream.on('error', reject)
    stream.on('end', () => {
      resolve(hash.digest())
    })
  })

  const expectedDigest = Buffer.from(normalizedExpected, 'hex')
  if (actualDigest.length !== expectedDigest.length) {
    return false
  }
  return crypto.timingSafeEqual(actualDigest, expectedDigest)
}

export function buildApplyUpdateScript() {
  return [
    '#!/bin/sh',
    'set -eu',
    '',
    'PID="$1"',
    'TARGET_APP="$2"',
    'STAGED_APP="$3"',
    'STAGING_DIR="$4"',
    'BACKUP_APP="${TARGET_APP}.backup-$$"',
    '',
    'i=0',
    'while [ "$i" -lt 30 ]; do',
    '  if ! kill -0 "$PID" 2>/dev/null; then',
    '    break',
    '  fi',
    '  sleep 0.5',
    '  i=$((i + 1))',
    'done',
    '',
    'if [ -e "$TARGET_APP" ]; then',
    '  mv "$TARGET_APP" "$BACKUP_APP"',
    'fi',
    '',
    'if ! mv "$STAGED_APP" "$TARGET_APP"; then',
    '  if [ -e "$BACKUP_APP" ]; then',
    '    mv "$BACKUP_APP" "$TARGET_APP" || true',
    '  fi',
    '  exit 1',
    'fi',
    '',
    'rm -rf "$BACKUP_APP" "$STAGING_DIR" || true',
    'open -a "$TARGET_APP"',
    '',
  ].join('\n')
}

async function downloadFileWithProgress(options: {
  url: string
  destPath: string
  userAgent: string
  fetchFn: typeof fetch
  onProgress?: (percent: number | undefined) => void
}) {
  const response = await options.fetchFn(options.url, {
    headers: {
      'User-Agent': options.userAgent,
    },
  })

  if (!response.ok) {
    throw new Error(`הורדת קובץ העדכון נכשלה (HTTP ${response.status}).`)
  }
  if (!response.body) {
    throw new Error('תגובת השרת להורדת העדכון ריקה.')
  }

  const contentLengthHeader = response.headers.get('content-length')
  const totalBytes = contentLengthHeader
    ? Number.parseInt(contentLengthHeader, 10)
    : Number.NaN
  const hasValidTotal = Number.isFinite(totalBytes) && totalBytes > 0

  const writeStream = fs.createWriteStream(options.destPath, { mode: 0o600 })
  const reader = response.body.getReader()
  let receivedBytes = 0
  let lastReportedPercent = -1

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      receivedBytes += value.byteLength
      if (!writeStream.write(value)) {
        await new Promise<void>((resolve, reject) => {
          writeStream.once('drain', resolve)
          writeStream.once('error', reject)
        })
      }

      if (hasValidTotal) {
        const percent = Math.min(
          100,
          Math.round((receivedBytes / totalBytes) * 100),
        )
        if (percent !== lastReportedPercent) {
          lastReportedPercent = percent
          options.onProgress?.(percent)
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      writeStream.once('error', reject)
      writeStream.end(() => resolve())
    })
  } catch (error) {
    writeStream.destroy()
    throw error
  } finally {
    reader.releaseLock()
  }
}

function locateExtractedAppBundle(extractDir: string) {
  const entries = fs.readdirSync(extractDir, { withFileTypes: true })
  const appDirs = entries
    .filter((entry) => entry.isDirectory() && entry.name.endsWith('.app'))
    .map((entry) => entry.name)

  const preferred =
    appDirs.find((name) => name === 'Tuck.app') ??
    (appDirs.length === 1 ? appDirs[0] : undefined)

  if (!preferred) {
    throw new Error('לא נמצאה חבילת Tuck.app בתוך קובץ העדכון.')
  }

  const stagedAppPath = path.join(extractDir, preferred)
  const infoPlistPath = path.join(stagedAppPath, 'Contents', 'Info.plist')
  if (!fs.existsSync(infoPlistPath)) {
    throw new Error('חבילת העדכון שהורדה אינה תקינה (חסר Contents/Info.plist).')
  }

  return stagedAppPath
}

export interface InstallMacOtaUpdateOptions {
  updateInfo: AppUpdateInfo
  appBundlePath: string
  pid?: number
  onProgress?: (progress: AppUpdateProgress) => void
  onBeforeQuit?: () => void
  fetchFn?: typeof fetch
}

export async function installMacOtaUpdate(options: InstallMacOtaUpdateOptions) {
  const { updateInfo, appBundlePath, onProgress, onBeforeQuit } = options
  const fetchFn = options.fetchFn ?? fetch
  const pid = options.pid ?? process.pid

  const { zipUrl, zipFileName, checksumsUrl } = updateInfo
  if (!zipUrl || !isAllowedGitHubReleaseUrl(zipUrl)) {
    throw new Error('כתובת קובץ העדכון (ZIP) אינה תקינה או לא מאושרת.')
  }
  if (!checksumsUrl || !isAllowedGitHubReleaseUrl(checksumsUrl)) {
    throw new Error('כתובת קובץ האימות (SHA256SUMS.txt) אינה תקינה או לא מאושרת.')
  }
  if (
    !zipFileName ||
    zipFileName.includes('/') ||
    zipFileName.includes('\\') ||
    zipFileName.includes('..')
  ) {
    throw new Error('שם קובץ העדכון אינו תקין.')
  }
  if (!appBundlePath || !appBundlePath.toLowerCase().endsWith('.app')) {
    throw new Error('נתיב חבילת האפליקציה אינו תקין.')
  }

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-ota-'))
  fs.chmodSync(stagingDir, 0o700)

  const userAgent = `Tuck-Desktop/${updateInfo.currentVersion || '0.0.0'}`
  let handedOffToScript = false

  try {
    const zipPath = path.join(stagingDir, zipFileName)
    onProgress?.({
      stage: 'downloading',
      percent: 0,
      message: 'מוריד עדכון...',
    })

    await downloadFileWithProgress({
      url: zipUrl,
      destPath: zipPath,
      userAgent,
      fetchFn,
      onProgress: (percent) => {
        onProgress?.({
          stage: 'downloading',
          percent,
          message:
            percent !== undefined
              ? `מוריד עדכון ${percent}%...`
              : 'מוריד עדכון...',
        })
      },
    })

    onProgress?.({
      stage: 'verifying',
      message: 'מאמת חתימת SHA-256...',
    })

    const checksumsResponse = await fetchFn(checksumsUrl, {
      headers: { 'User-Agent': userAgent },
    })
    if (!checksumsResponse.ok) {
      throw new Error(
        `הורדת קובץ האימות SHA256SUMS.txt נכשלה (HTTP ${checksumsResponse.status}).`,
      )
    }
    const checksumsMap = parseSha256Sums(await checksumsResponse.text())
    const expectedSha256 = checksumsMap.get(zipFileName)
    if (!expectedSha256) {
      throw new Error('לא נמצאה חתימת SHA-256 תואמת עבור קובץ העדכון.')
    }

    const hashMatches = await verifyFileSha256(zipPath, expectedSha256)
    if (!hashMatches) {
      throw new Error('אימות חתימת ה־SHA-256 נכשל. ההתקנה בוטלה מטעמי אבטחה.')
    }

    onProgress?.({
      stage: 'extracting',
      message: 'מחלץ את הגרסה החדשה...',
    })

    const extractDir = path.join(stagingDir, 'extracted')
    fs.mkdirSync(extractDir, { recursive: true, mode: 0o700 })
    await execFileAsync('ditto', ['-xk', zipPath, extractDir])

    const stagedAppPath = locateExtractedAppBundle(extractDir)
    await execFileAsync('xattr', ['-cr', stagedAppPath])

    const scriptPath = path.join(stagingDir, 'apply-update.sh')
    fs.writeFileSync(scriptPath, buildApplyUpdateScript(), { mode: 0o700 })

    onProgress?.({
      stage: 'installing',
      message: 'מתקין ומפעיל מחדש...',
    })

    onBeforeQuit?.()

    const child = spawn(
      '/bin/sh',
      [scriptPath, String(pid), appBundlePath, stagedAppPath, stagingDir],
      {
        detached: true,
        stdio: 'ignore',
      },
    )
    child.unref()
    handedOffToScript = true
  } catch (error) {
    if (!handedOffToScript) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true })
      } catch {
        // Ignore staging cleanup failures.
      }
    }
    const message =
      error instanceof Error ? error.message : 'התקנת העדכון נכשלה.'
    onProgress?.({
      stage: 'error',
      message,
    })
    throw error
  }
}
