import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_MAX_BYTES = 1024 * 1024 // 1 MB
const REDACTED = '[REDACTED]'

export function redactSensitiveText(input: string) {
  return input
    // Authorization headers (e.g. "Authorization: Bearer xyz" or "authorization: Basic abc")
    .replace(
      /(authorization\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?[^\s"',;\r\n]+/gi,
      `$1${REDACTED}`,
    )
    // Standalone Bearer tokens
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, `$1${REDACTED}`)
    // Cookie / Set-Cookie headers
    .replace(/((?:set-)?cookie\s*[:=]\s*)[^\r\n]+/gi, `$1${REDACTED}`)
    // JSON or key=value secrets / tokens / passwords
    .replace(
      /("?(?:password|passwd|passphrase|secret|token|flexToken|apiKey|api_key|encryption_?key|access_token|refresh_token|otpLongTermToken|x-api-key)"?\s*[:=]\s*)(?:"[^"\r\n]+"|[^"\s,;}\r\n]+)/gi,
      `$1${REDACTED}`,
    )
    // Common API key prefixes (e.g. sk-..., ghp_..., glpat-...)
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,})\b/g, REDACTED)
}

function formatErrorPayload(error: unknown) {
  if (error instanceof Error) {
    const stack = error.stack?.trim()
    if (stack) return stack
    return `${error.name}: ${error.message}`
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

export interface CrashLoggerOptions {
  maxBytes?: number
}

export function createCrashLogger(
  logsDir: string,
  options: CrashLoggerOptions = {},
) {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const logPath = path.join(logsDir, 'main.log')
  const prevLogPath = path.join(logsDir, 'main.prev.log')

  const ensureDir = () => {
    fs.mkdirSync(logsDir, { recursive: true, mode: 0o700 })
  }

  const rotateIfNeeded = () => {
    try {
      const stat = fs.statSync(logPath)
      if (stat.size >= maxBytes) {
        fs.renameSync(logPath, prevLogPath)
        try {
          fs.chmodSync(prevLogPath, 0o600)
        } catch {
          // Best-effort permission tightening.
        }
      }
    } catch {
      // File does not exist yet or cannot be stat'd; proceed to append.
    }
  }

  const writeLine = (level: 'INFO' | 'WARN' | 'ERROR', scope: string, raw: string) => {
    try {
      ensureDir()
      rotateIfNeeded()
      const timestamp = new Date().toISOString()
      const sanitized = redactSensitiveText(raw).replace(/\r?\n/g, '\n  ')
      const entry = `[${timestamp}] [${level}] [${scope}] ${sanitized}\n`
      fs.appendFileSync(logPath, entry, { encoding: 'utf8', mode: 0o600 })
      try {
        fs.chmodSync(logPath, 0o600)
      } catch {
        // Best-effort permission tightening.
      }
    } catch {
      // Never throw from crash logging.
    }
  }

  return {
    logsDir,
    logPath,
    prevLogPath,
    ensureDir,
    logInfo(scope: string, message: string) {
      writeLine('INFO', scope, message)
    },
    logWarn(scope: string, message: string) {
      writeLine('WARN', scope, message)
    },
    logError(scope: string, error: unknown) {
      writeLine('ERROR', scope, formatErrorPayload(error))
    },
  }
}

export type CrashLogger = ReturnType<typeof createCrashLogger>
