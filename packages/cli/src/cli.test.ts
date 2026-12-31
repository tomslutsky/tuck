import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createLocalBackend } from '@tuck/backend'
import {
  ensureProviderProfileDir,
  getBrowserSessionStatus,
} from '@tuck/collector'
import { describe, expect, it } from 'vitest'
import { formatHelpText, getDefaultDbPath, runCli } from './cli.ts'

describe('CLI local-first commands', () => {
  it('prints clean local-first help text', async () => {
    const stdoutLines: Array<string> = []
    const stderrLines: Array<string> = []
    const exit = await runCli(['--help'], {
      stdout: (line) => stdoutLines.push(line),
      stderr: (line) => stderrLines.push(line),
    })

    expect(exit).toBe(0)
    expect(stderrLines).toEqual([])
    const help = stdoutLines.join('\n')
    expect(help).toBe(formatHelpText())
    expect(help).toContain('tuck ingest')
    expect(help).toContain('tuck schema')
  })

  it('resolves unified macOS Tuck DB path by default', () => {
    const tmpHome = '/nonexistent-tuck-home-dir'
    expect(getDefaultDbPath('darwin', tmpHome)).toBe(
      path.join(
        tmpHome,
        'Library',
        'Application Support',
        'Tuck',
        'tuck.db',
      ),
    )
  })

  it('prints the tuck.batch/v1 JSON schema with `schema` command', async () => {
    const stdoutLines: Array<string> = []
    const stderrLines: Array<string> = []
    const exit = await runCli(['schema'], {
      stdout: (line) => stdoutLines.push(line),
      stderr: (line) => stderrLines.push(line),
    })

    expect(exit).toBe(0)
    expect(stderrLines).toEqual([])
    const parsed = JSON.parse(stdoutLines.join('\n')) as Record<string, unknown>
    expect(typeof parsed).toBe('object')
    expect(JSON.stringify(parsed)).toContain('tuck.batch/v1')
    expect(JSON.stringify(parsed)).toContain('bank/v1')
  })

  it('ingests a tuck-batch.json file into a local SQLite database via `ingest <file> --db <path>`', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'tuck-cli-ingest-'))
    try {
      const dbPath = path.join(tmpDir, 'test-tuck.db')
      const batchFile = path.join(tmpDir, 'tuck-batch.json')
      await writeFile(
        batchFile,
        JSON.stringify({
          schema: 'tuck.batch/v1',
          kind: 'bank/v1',
          payload: {
            batchId: 'cli-revolut-001',
            source: {
              collector: 'revolut-cli',
              collectorVersion: '1.0.0',
              provider: 'revolut',
              mode: 'live',
              dedupStrategy: 'movement',
            },
            coverage: {
              startDate: '2026-12-01',
              scrapedAt: '2026-12-20T10:00:00.000Z',
              combineInstallments: false,
            },
            accounts: [
              {
                accountNumber: 'REV-CLI-1',
                currency: 'EUR',
                balance: 500,
                balanceDate: '2026-12-20',
                txns: [
                  {
                    type: 'normal',
                    identifier: 'rev-tx-1',
                    date: '2026-12-12',
                    processedDate: '2026-12-12',
                    originalAmount: -35.0,
                    originalCurrency: 'EUR',
                    chargedAmount: -35.0,
                    chargedCurrency: 'EUR',
                    description: 'Local Bakery',
                    status: 'completed',
                  },
                ],
              },
            ],
          },
        }),
        'utf8',
      )

      const stdoutLines: Array<string> = []
      const stderrLines: Array<string> = []
      const exit = await runCli(['ingest', batchFile, '--db', dbPath], {
        stdout: (line) => stdoutLines.push(line),
        stderr: (line) => stderrLines.push(line),
      })

      expect(stderrLines).toEqual([])
      expect(exit).toBe(0)
      expect(JSON.parse(stdoutLines[0]!)).toEqual({
        kind: 'bank/v1',
        provider: 'revolut',
        status: 'ingested',
        inserted: 1,
        updated: 0,
        unchanged: 0,
      })

      const backend = createLocalBackend({ dbPath })
      try {
        const txns = await backend
          .createCaller()
          .ledger.listTransactions({ provider: 'revolut' })
        expect(txns).toHaveLength(1)
        expect(txns[0]!.description).toBe('Local Bakery')
      } finally {
        backend.close()
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true })
    }
  })

  it('supports --reset-session for local browser profiles and rejects invalid providers', async () => {
    const tmpBase = await mkdtemp(
      path.join(os.tmpdir(), 'tuck-cli-reset-test-'),
    )
    try {
      await ensureProviderProfileDir('hapoalim', tmpBase)
      expect(
        (await getBrowserSessionStatus('hapoalim', tmpBase)).exists,
      ).toBe(true)

      const resetOut: Array<string> = []
      const stderrLines: Array<string> = []
      const resetExit = await runCli(
        ['--reset-session', '--provider', 'hapoalim'],
        {
          profileBaseDir: tmpBase,
          stdout: (line) => resetOut.push(line),
          stderr: (line) => stderrLines.push(line),
        },
      )
      expect(stderrLines).toEqual([])
      expect(resetExit).toBe(0)
      expect(JSON.parse(resetOut[0]!)).toEqual({
        status: 'reset',
        provider: 'hapoalim',
      })
      expect(
        (await getBrowserSessionStatus('hapoalim', tmpBase)).exists,
      ).toBe(false)

      const invalidErr: Array<string> = []
      const invalidExit = await runCli(
        ['--reset-session', '--provider', 'unknown-bank'],
        {
          profileBaseDir: tmpBase,
          stderr: (line) => invalidErr.push(line),
        },
      )
      expect(invalidExit).toBe(2)
      expect(invalidErr.join('\n')).toContain('valid --provider')
    } finally {
      await rm(tmpBase, { recursive: true, force: true })
    }
  })

  it('dynamically validates all example connector JSONs and runs node-connector-starter.mjs', async () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../..')
    const examplesDir = path.join(repoRoot, 'examples/connectors')
    const jsonFiles = (await readdir(examplesDir))
      .filter((name) => name.endsWith('.json'))
      .sort()

    expect(jsonFiles.length).toBeGreaterThanOrEqual(4)

    for (const fileName of jsonFiles) {
      const out: Array<string> = []
      const err: Array<string> = []
      const exit = await runCli(['validate', path.join(examplesDir, fileName)], {
        stdout: (line) => out.push(line),
        stderr: (line) => err.push(line),
      })
      expect(err, `Validation failed for ${fileName}`).toEqual([])
      expect(exit, `Non-zero exit for ${fileName}`).toBe(0)
      const parsed = JSON.parse(out[0]!) as { valid?: boolean }
      expect(parsed.valid).toBe(true)
    }

    // Smoke-test node-connector-starter.mjs output against `validate`
    const starterJson = execFileSync(
      process.execPath,
      [path.join(examplesDir, 'node-connector-starter.mjs')],
      { encoding: 'utf8' },
    )
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'tuck-starter-test-'))
    try {
      const starterPath = path.join(tmpDir, 'starter-batch.json')
      await writeFile(starterPath, starterJson, 'utf8')
      const out: Array<string> = []
      const err: Array<string> = []
      const exit = await runCli(['validate', starterPath], {
        stdout: (line) => out.push(line),
        stderr: (line) => err.push(line),
      })
      expect(err).toEqual([])
      expect(exit).toBe(0)
      expect(JSON.parse(out[0]!)).toEqual({
        valid: true,
        schema: 'tuck.batch/v1',
        kind: 'bank/v1',
      })
    } finally {
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})
