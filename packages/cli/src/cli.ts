#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createLocalBackend } from '@famfin/backend'
import { fetchSyncPlan, resetBrowserSession } from '@famfin/collector'
import { getFamfinBatchJsonSchema, parseFamfinBatch } from '@famfin/shared'
import { CompanyTypes, SCRAPERS } from 'israeli-bank-scrapers'
import collectorPackage from 'israeli-bank-scrapers/package.json' with { type: 'json' }
import { z } from 'zod'
import {
  getProviderCredentialEnvVars,
  resolveProviderCredentials,
} from './credentials.ts'
import { createFictionalScrapeResult } from './fixture.ts'
import { sanitizeScraperResultToPayload } from './payload.ts'
import { runProviderScrape } from './scraper.ts'
import { validateIngestEndpointUrl } from './security.ts'
import { uploadRawIngestionPayload } from './upload.ts'
import type { CreateScraperFn } from './scraper.ts'

export function parseCliArgs(argv: ReadonlyArray<string>, now = new Date()) {
  const options = {
    help: { type: 'boolean', short: 'h' },
    'list-providers': { type: 'boolean' },
    'sync-plan': { type: 'boolean' },
    'reset-session': { type: 'boolean' },
    fixture: { type: 'boolean' },
    'dry-run': { type: 'boolean' },
    'manual-login': { type: 'boolean' },
    provider: { type: 'string' },
    'start-date': { type: 'string' },
    'future-months': { type: 'string' },
    'batch-id': { type: 'string' },
  } as const

  // Never echo an unknown argument. It may contain credentials.
  let flags
  try {
    flags = parseArgs({ args: [...argv], options }).values
  } catch {
    throw new Error(
      'Invalid arguments. Use --help. Never pass credentials on the command line.',
    )
  }

  const provider =
    flags.provider ?? (flags.fixture ? CompanyTypes.hapoalim : undefined)

  if (flags['sync-plan']) {
    if (provider !== undefined && !Object.hasOwn(SCRAPERS, provider)) {
      throw new Error(
        'Select a valid --provider (see --list-providers), or omit --provider for all providers.',
      )
    }
  } else if (flags['reset-session']) {
    if (!provider || !Object.hasOwn(SCRAPERS, provider)) {
      throw new Error(
        '--reset-session requires a valid --provider (see --list-providers).',
      )
    }
  } else if (
    !flags.help &&
    !flags['list-providers'] &&
    (!provider || !Object.hasOwn(SCRAPERS, provider))
  ) {
    throw new Error(
      'Select a valid --provider (see --list-providers), or use --fixture.',
    )
  }

  if (
    flags['manual-login'] &&
    (flags.fixture || provider !== CompanyTypes.hapoalim)
  ) {
    throw new Error(
      '--manual-login requires --provider hapoalim without --fixture.',
    )
  }
  const startDateIso =
    flags['start-date'] ??
    new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10)
  if (!z.iso.date().safeParse(startDateIso).success)
    throw new Error('Use --start-date YYYY-MM-DD.')
  const months = flags['future-months']
  if (months !== undefined && (!/^\d+$/.test(months) || Number(months) > 24)) {
    throw new Error('--future-months must be an integer from 0 to 24.')
  }
  const batchId = flags['batch-id'] ?? randomUUID()
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(batchId))
    throw new Error('Invalid --batch-id. Use 8 to 128 letters, digits or ._:-')
  return {
    help: flags.help,
    listProviders: flags['list-providers'],
    syncPlan: flags['sync-plan'],
    resetSession: flags['reset-session'],
    provider: provider as CompanyTypes,
    fixture: flags.fixture,
    dryRun: flags['dry-run'],
    manualLogin: flags['manual-login'],
    startDateIso,
    startDate: new Date(startDateIso),
    futureMonthsToScrape: months === undefined ? undefined : Number(months),
    batchId,
  }
}

export function getDefaultDbPath(
  platform: NodeJS.Platform = process.platform,
  homeDir: string = os.homedir(),
) {
  if (platform === 'darwin') {
    return path.join(
      homeDir,
      'Library',
      'Application Support',
      '@famfin',
      'desktop',
      'famfin.db',
    )
  }
  return path.join(homeDir, '.famfin', 'famfin.db')
}

export function formatHelpText() {
  return [
    'FamFin local raw financial ingestion CLI',
    '',
    'Usage:',
    '  famfin ingest <file> [--db <path>]',
    '  famfin schema',
    '  npm run cli -- --provider <id> [--start-date YYYY-MM-DD] [--future-months N] [--batch-id ID] [--dry-run]',
    '  npm run cli -- --provider hapoalim --manual-login --dry-run',
    '  npm run cli -- --fixture [--provider <id>] [--batch-id ID] [--dry-run]',
    '  npm run cli -- --sync-plan [--provider <id>]',
    '  npm run cli -- --reset-session --provider <id>',
    '  npm run cli -- --list-providers',
    '',
    'Environment variables:',
    '  FAMFIN_INGEST_URL       Convex HTTP ingestion endpoint URL (https://..., or http://localhost|127.0.0.1|::1)',
    '  FAMFIN_INGEST_TOKEN     Server-only bearer token matching Convex FAMFIN_INGEST_TOKEN (never pass in argv)',
    '  FAMFIN_CRED_*           Optional local credential overrides for live scrapes (or enter interactively on TTY)',
    '',
    'Security:',
    '  - Bank credentials stay local. Never pass credentials or tokens as arguments.',
    '  - Debug output, screenshots, and rawTransaction objects are disabled.',
  ].join('\n')
}

export function formatProvidersList() {
  const lines = ['Supported providers (israeli-bank-scrapers):']
  for (const provider of Object.values(CompanyTypes)) {
    const info = SCRAPERS[provider]
    const envVars = getProviderCredentialEnvVars(provider)
    lines.push(
      `  ${provider.padEnd(18)} ${info.name.padEnd(22)} env: ${envVars.join(', ')}`,
    )
  }
  return lines.join('\n')
}

export interface RunCliDependencies {
  env?: Record<string, string | undefined>
  isTTY?: boolean
  stdout?: (line: string) => void
  stderr?: (line: string) => void
  fetchFn?: typeof fetch
  createScraperFn?: CreateScraperFn
  prompt?: (label: string, options: { secret: boolean }) => Promise<string>
  now?: () => Date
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
  const nowFn = deps.now ?? (() => new Date())
  const ingestToken = env.FAMFIN_INGEST_TOKEN?.trim() ?? ''

  if (argv[0] === 'schema') {
    try {
      const parsed = parseArgs({ args: argv.slice(1), options: {} })
      if (parsed.positionals.length > 0) {
        throw new Error('Unexpected arguments')
      }
    } catch {
      stderr(
        'Error: Invalid arguments. Use --help. Never pass credentials on the command line.',
      )
      return 2
    }
    stdout(JSON.stringify(getFamfinBatchJsonSchema(), null, 2))
    return 0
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
      stderr(
        'Error: Invalid arguments. Use --help. Never pass credentials on the command line.',
      )
      return 2
    }

    if (parsed.positionals.length !== 1) {
      stderr('Error: Usage: famfin ingest <file> [--db <path>]')
      return 2
    }

    const filePath = parsed.positionals[0]
    const dbPath = parsed.values.db?.trim() || getDefaultDbPath()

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

  let options
  try {
    options = parseCliArgs(argv, nowFn())
  } catch (error) {
    stderr(
      `Error: ${error instanceof Error ? error.message : 'Unexpected error'}`,
    )
    return 2
  }

  if (options.help) {
    stdout(formatHelpText())
    return 0
  }

  if (options.listProviders) {
    stdout(formatProvidersList())
    return 0
  }

  const { provider } = options
  const endpointUrl = env.FAMFIN_INGEST_URL ?? ''

  if (options.resetSession) {
    try {
      await resetBrowserSession(
        provider,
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

  if (options.syncPlan) {
    try {
      validateIngestEndpointUrl(endpointUrl)
      if (!ingestToken) {
        throw new Error('Set FAMFIN_INGEST_TOKEN before fetching sync plan.')
      }
      const plan = await fetchSyncPlan({
        ingestUrl: endpointUrl,
        token: ingestToken,
        provider: provider,
        fetchFn: deps.fetchFn,
      })
      stdout(JSON.stringify(plan))
      return 0
    } catch (error) {
      stderr(
        `Error: ${error instanceof Error ? error.message : 'Unexpected error'}`,
      )
      return 1
    }
  }

  try {
    if (!options.dryRun) {
      validateIngestEndpointUrl(endpointUrl)
      if (!ingestToken)
        throw new Error('Set FAMFIN_INGEST_TOKEN before uploading.')
    }
    if (!options.fixture && (env.DEBUG || env.NODE_DEBUG)) {
      throw new Error(
        'Unset DEBUG and NODE_DEBUG before using bank credentials.',
      )
    }
    if (options.manualLogin) {
      stderr(
        'Sign in at login.bankhapoalim.co.il in the new browser window. Complete any verification there and leave the account homepage open. Waiting up to 3 minutes.',
      )
    }
    const scrapeResult = options.fixture
      ? createFictionalScrapeResult(provider, options.startDate)
      : await runProviderScrape({
          provider,
          startDate: options.startDate,
          futureMonthsToScrape: options.futureMonthsToScrape,
          resolved: options.manualLogin
            ? undefined
            : await resolveProviderCredentials({
                provider,
                env,
                isTTY: deps.isTTY ?? Boolean(process.stdin.isTTY),
                prompt: deps.prompt,
              }),
          createScraperFn: deps.createScraperFn,
        })

    const payload = sanitizeScraperResultToPayload({
      batchId: options.batchId,
      provider,
      mode: options.fixture ? 'fixture' : 'live',
      collectorVersion: collectorPackage.version,
      startDate: options.startDateIso,
      scrapedAt: nowFn().toISOString(),
      futureMonthsToScrape: options.futureMonthsToScrape,
      combineInstallments: false,
      scrapeResult,
    })

    const transactionCount = payload.accounts.reduce(
      (sum, account) => sum + account.txns.length,
      0,
    )

    if (options.dryRun) {
      stdout(
        JSON.stringify({
          status: 'dry-run',
          mode: payload.source.mode,
          provider: payload.source.provider,
          batchId: payload.batchId,
          accountCount: payload.accounts.length,
          transactionCount,
        }),
      )
      return 0
    }

    const result = await uploadRawIngestionPayload({
      endpointUrl,
      token: ingestToken,
      payload,
      fetchFn: deps.fetchFn,
    })

    stdout(
      JSON.stringify({
        status: result.status,
        mode: payload.source.mode,
        provider: payload.source.provider,
        batchId: result.batchId,
        batchDocId: result.batchDocId,
        receivedAt: result.receivedAt,
        accountCount: result.accountCount,
        transactionCount: result.transactionCount,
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
  // Keep the scraper browser from inheriting FamFin secrets.
  const env = { ...process.env }
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('FAMFIN_CRED_') || key === 'FAMFIN_INGEST_TOKEN')
      delete process.env[key]
  }
  runCli(process.argv.slice(2), { env })
    .then((exitCode) => {
      process.exitCode = exitCode
    })
    .catch(() => {
      process.stderr.write('Unexpected CLI failure.\n')
      process.exitCode = 1
    })
}
