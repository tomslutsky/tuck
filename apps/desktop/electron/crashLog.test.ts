import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createCrashLogger, redactSensitiveText } from './crashLog.ts'

describe('crashLog', () => {
  const tempDirs: Array<string> = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes timestamped error entries with 0600 permissions and redacts secrets', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-crashlog-'))
    tempDirs.push(dir)
    const logsDir = path.join(dir, 'logs')
    const logger = createCrashLogger(logsDir)

    logger.logError(
      'uncaughtException',
      new Error(
        'Request failed with Authorization: Bearer super-secret-jwt-12345 and flexToken="tok_987654321" password=mySecretPass',
      ),
    )

    expect(fs.existsSync(logger.logPath)).toBe(true)
    if (process.platform !== 'win32') {
      const stat = fs.statSync(logger.logPath)
      expect(stat.mode & 0o777).toBe(0o600)
    }

    const content = fs.readFileSync(logger.logPath, 'utf8')
    expect(content).toContain('[ERROR] [uncaughtException]')
    expect(content).not.toContain('super-secret-jwt-12345')
    expect(content).not.toContain('tok_987654321')
    expect(content).not.toContain('mySecretPass')
    expect(content).toContain('[REDACTED]')
  })

  it('rotates main.log to main.prev.log when exceeding maxBytes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuck-crashlog-rot-'))
    tempDirs.push(dir)
    const logsDir = path.join(dir, 'logs')
    const logger = createCrashLogger(logsDir, { maxBytes: 120 })

    logger.logError('first', 'x'.repeat(150))
    expect(fs.existsSync(logger.logPath)).toBe(true)
    expect(fs.existsSync(logger.prevLogPath)).toBe(false)

    // Next write triggers rotation
    logger.logError('second', 'fresh-entry')
    expect(fs.existsSync(logger.prevLogPath)).toBe(true)

    const prevContent = fs.readFileSync(logger.prevLogPath, 'utf8')
    const currentContent = fs.readFileSync(logger.logPath, 'utf8')
    expect(prevContent).toContain('[first]')
    expect(currentContent).toContain('[second]')
    expect(currentContent).toContain('fresh-entry')
    expect(currentContent).not.toContain('[first]')
  })

  it('redacts standalone Bearer tokens, Authorization headers, and API keys', () => {
    const raw = [
      'Authorization: Bearer abcdef123456',
      'header bearer my_token_value_999',
      '{"apiKey":"sk-1234567890abcdefghijklmnop"}',
      'Cookie: session=abc; other=def',
    ].join('\n')

    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain('abcdef123456')
    expect(redacted).not.toContain('my_token_value_999')
    expect(redacted).not.toContain('sk-1234567890abcdefghijklmnop')
    expect(redacted).not.toContain('session=abc')
  })

  it('redacts multi-word passphrases and encryptionKey values', () => {
    const raw = [
      'passphrase="correct horse battery staple"',
      '{"passphrase":"my multi word household passphrase","encryptionKey":"enc_super_secret_key_42"}',
      'encryption_key="another secret value" ok=true',
    ].join('\n')

    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain('correct')
    expect(redacted).not.toContain('horse')
    expect(redacted).not.toContain('battery')
    expect(redacted).not.toContain('staple')
    expect(redacted).not.toContain('my multi word household passphrase')
    expect(redacted).not.toContain('enc_super_secret_key_42')
    expect(redacted).not.toContain('another secret value')
    expect(redacted).toContain('ok=true')
  })
})
