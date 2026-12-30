#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createLocalBackend, resolveFamFinDbPath } from '@famfin/backend'
import { resetBrowserSession } from '@famfin/collector'
import {
  RAW_INGESTION_PROVIDERS,
  getFamfinBatchJsonSchema,
  importPresetSchema,
  parseFamfinBatch,
} from '@famfin/shared'
import type { RawIngestionProvider } from '@famfin/shared'

const VALID_PROVIDER_SET = new Set<string>(RAW_INGESTION_PROVIDERS)

export function getDefaultDbPath(
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
) {
  return resolveFamFinDbPath({ platform, homeDir })
}

export function formatHelpText() {
  return [
    'FamFin local-first financial ingestion CLI',
    '',
    'Usage:',
    '  famfin ingest <file> [--db <path>]     Ingest a famfin.batch/v1 JSON file into local SQLite',
    '  famfin validate <file>                 Validate a famfin.batch/v1 or famfin.preset/v1 JSON file',
    '  famfin schema                          Print the famfin.batch/v1 JSON Schema',
    '  famfin --reset-session --provider <id> Reset a saved local bank browser session',
    '  famfin --help                          Show this help message',
    '',
    'Environment variables:',
    '  FAMFIN_DB_PATH          Optional default path to famfin.db (overridden by --db)',
  ].join('\n')
}

export interface RunCliDependencies {
  env?: Record<string, string | undefined>
  stdout?: (line: string) => void
  stderr?: (line: string) => void
  profileBaseDir?: string
}

export async function runCli(
  argv: ReadonlyArray<string>,
  deps: RunCliDependencies = {},
) {
  const env = deps.env ?? process.env
  const stdout =
    deps.stdout ?? ((line: string) => process.stdout.write(`${line}\n`))
  const stderr =
    deps.stderr ?? ((line: string) => process.stderr.write(`${line}\n`))

  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    stdout(formatHelpText())
    return 0
  }

  if (argv[0] === 'schema') {
    try {
      const parsed = parseArgs({ args: argv.slice(1), options: {} })
      if (parsed.positionals.length > 0) {
        throw new Error('Unexpected arguments')
      }
    } catch {
      stderr('Error: Invalid arguments. Use --help.')
      return 2
    }
    stdout(JSON.stringify(getFamfinBatchJsonSchema(), null, 2))
    return 0
  }

  if (argv[0] === 'validate') {
    let parsed
    try {
      parsed = parseArgs({
        args: argv.slice(1),
        options: {},
        allowPositionals: true,
      })
    } catch {
      stderr('Error: Invalid arguments. Use --help.')
      return 2
    }

    if (parsed.positionals.length !== 1) {
      stderr('Error: Usage: famfin validate <file>')
      return 2
    }

    const filePath = parsed.positionals[0]!
    try {
      const rawText = readFileSync(filePath, 'utf8')
      const rawJson: unknown = JSON.parse(rawText)
      const schemaField =
        typeof rawJson === 'object' &&
        rawJson !== null &&
        'schema' in rawJson &&
        typeof (rawJson as { schema?: unknown }).schema === 'string'
          ? (rawJson as { schema: string }).schema
          : undefined

      if (schemaField === 'famfin.preset/v1') {
        const preset = importPresetSchema.parse(rawJson)
        stdout(
          JSON.stringify({
            valid: true,
            schema: preset.schema,
            target: preset.target,
            provider: preset.provider,
            name: preset.name,
          }),
        )
        return 0
      }

      const batch = parseFamfinBatch(rawJson)
      stdout(
        JSON.stringify({
          valid: true,
          schema: batch.schema,
          kind: batch.kind,
        }),
      )
      return 0
    } catch (error) {
      stderr(
        `Error: ${error instanceof Error ? error.message : 'Unexpected error'}`,
      )
      return 1
    }
  }

  if (argv[0] === 'ingest') {
    let parsed
    try {
      parsed = parseArgs({
        args: argv.slice(1),
        options: {
          db: { type: 'string' },
        },
        allowPositionals: true,
      })
    } catch {
      stderr('Error: Invalid arguments. Use --help.')
      return 2
    }

    if (parsed.positionals.length !== 1) {
      stderr('Error: Usage: famfin ingest <file> [--db <path>]')
      return 2
    }

    const filePath = parsed.positionals[0]!
    const dbPath =
      parsed.values.db?.trim() ||
      (env.FAMFIN_DB_PATH?.trim()
        ? path.resolve(env.FAMFIN_DB_PATH.trim())
        : getDefaultDbPath())

    try {
      const rawText = readFileSync(filePath, 'utf8')
      const rawJson: unknown = JSON.parse(rawText)
      const batch = parseFamfinBatch(rawJson)
      const backend = createLocalBackend({ dbPath })
      try {
        const receipt = await backend.createCaller().sync.ingestBatch(batch)
        stdout(JSON.stringify(receipt))
        return 0
      } finally {
        backend.close()
      }
    } catch (error) {
      stderr(
        `Error: ${error instanceof Error ? error.message : 'Unexpected error'}`,
      )
      return 1
    }
  }

  let flags
  try {
    flags = parseArgs({
      args: [...argv],
      options: {
        'reset-session': { type: 'boolean' },
        provider: { type: 'string' },
      },
    }).values
  } catch {
    stderr('Error: Invalid arguments. Use --help.')
    return 2
  }

  if (flags['reset-session']) {
    const provider = flags.provider?.trim()
    if (!provider || !VALID_PROVIDER_SET.has(provider)) {
      stderr(
        `Error: --reset-session requires a valid --provider (${RAW_INGESTION_PROVIDERS.join(', ')}).`,
      )
      return 2
    }
    try {
      await resetBrowserSession(
        provider as RawIngestionProvider,
        deps.profileBaseDir,
      )
      stdout(JSON.stringify({ status: 'reset', provider }))
      return 0
    } catch (error) {
      stderr(
        `Error: ${error instanceof Error ? error.message : 'Unexpected error'}`,
      )
      return 1
    }
  }

  stderr('Error: Unknown command. Use --help.')
  return 2
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) ===
      realpathSync(process.argv[1])
    )
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1]
  }
}

if (isMainModule()) {
  runCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode
    })
    .catch(() => {
      process.stderr.write('Unexpected CLI failure.\n')
      process.exitCode = 1
    })
}
