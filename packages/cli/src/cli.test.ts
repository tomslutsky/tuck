import { createServer } from 'node:http'
import { CompanyTypes } from 'israeli-bank-scrapers'
import { describe, expect, it } from 'vitest'
import { parseCliArgs, runCli } from './cli.ts'
import { resolveProviderCredentials } from './credentials.ts'
import { createFictionalScrapeResult } from './fixture.ts'
import { sanitizeScraperResultToPayload } from './payload.ts'
import { validateIngestEndpointUrl } from './security.ts'
import { uploadRawIngestionPayload } from './upload.ts'
import type { AddressInfo } from 'node:net'
import type {
  ScraperCredentials,
  ScraperOptions,
  ScraperScrapingResult,
} from 'israeli-bank-scrapers'
import type { CreateScraperFn } from './scraper.ts'

describe('CLI argument parsing and security guards', () => {
  it('rejects secret flags passed via command-line arguments', () => {
    expect(() =>
      parseCliArgs(['--provider', 'hapoalim', '--password', 's3cr3t']),
    ).toThrow(/Never pass credentials/)
    expect(() =>
      parseCliArgs(['--provider=hapoalim', '--token=abc123']),
    ).toThrow(/Never pass credentials/)
    expect(() =>
      parseCliArgs(['--provider', 'leumi', '--username', 'alice']),
    ).toThrow(/Never pass credentials/)
  })

  it('rejects insecure non-local HTTP URLs and embedded credentials', () => {
    expect(
      validateIngestEndpointUrl(
        'https://demo-app.convex.site/api/v1/raw-ingestions',
      ).protocol,
    ).toBe('https:')
    expect(
      validateIngestEndpointUrl('http://127.0.0.1:3211/api/v1/raw-ingestions')
        .hostname,
    ).toBe('127.0.0.1')
    expect(
      validateIngestEndpointUrl('http://localhost:3211/api/v1/raw-ingestions')
        .hostname,
    ).toBe('localhost')
    expect(
      validateIngestEndpointUrl('http://[::1]:3211/api/v1/raw-ingestions')
        .protocol,
    ).toBe('http:')

    expect(() =>
      validateIngestEndpointUrl(
        'http://demo-app.convex.site/api/v1/raw-ingestions',
      ),
    ).toThrow(/Refusing insecure HTTP/)
    expect(() =>
      validateIngestEndpointUrl(
        'http://192.168.1.5:3211/api/v1/raw-ingestions',
      ),
    ).toThrow(/Refusing insecure HTTP/)
    expect(() =>
      validateIngestEndpointUrl(
        'https://user:pass@demo-app.convex.site/api/v1/raw-ingestions',
      ),
    ).toThrow(/embedded credentials/)
    expect(() => validateIngestEndpointUrl('file:///etc/passwd')).toThrow(
      /Unsupported ingestion URL protocol/,
    )
  })

  it('checks upload configuration before requesting credentials', async () => {
    let prompted = false
    const exit = await runCli(['--provider', 'leumi'], {
      env: { FAMFIN_INGEST_URL: 'http://example.org' },
      isTTY: true,
      prompt: () => {
        prompted = true
        return Promise.resolve('')
      },
      stderr: () => {},
    })
    expect(exit).toBe(1)
    expect(prompted).toBe(false)
  })
})

describe('Payload sanitization', () => {
  it('strips rawTransaction and unexpected debug/auth fields while preserving financial fields', () => {
    const fixture = createFictionalScrapeResult(
      CompanyTypes.hapoalim,
      new Date('2026-11-24T00:00:00.000Z'),
    )
    const dirtyResult = {
      ...fixture,
      errorMessage: 'should not leak',
      cookies: [{ name: 'sid', value: 'secret-cookie' }],
      accounts: fixture.accounts?.map((account, idx) => ({
        ...account,
        sessionToken: 'secret-account-token',
        txns: account.txns.map((txn) => ({
          ...txn,
          rawTransaction: { internalHtml: '<div>debug</div>', idx },
          extraDebug: true,
        })),
      })),
    } as unknown as ScraperScrapingResult

    const sanitized = sanitizeScraperResultToPayload({
      batchId: 'batch-sanitize-001',
      provider: CompanyTypes.hapoalim,
      mode: 'live',
      collectorVersion: '6.13.3',
      startDate: '2026-11-24',
      scrapedAt: '2026-12-24T09:00:00.000Z',
      combineInstallments: false,
      scrapeResult: dirtyResult,
    })

    const serialized = JSON.stringify(sanitized)
    expect(serialized).not.toContain('rawTransaction')
    expect(serialized).not.toContain('secret-cookie')
    expect(serialized).not.toContain('secret-account-token')
    expect(serialized).not.toContain('extraDebug')
    expect(serialized).not.toContain('should not leak')

    expect(sanitized.accounts).toHaveLength(2)
    expect(sanitized.accounts[1].txns[0].installments).toEqual({
      number: 2,
      total: 6,
    })
    expect(sanitized.accounts[1].txns[1]).toMatchObject({
      originalCurrency: 'USD',
      chargedCurrency: 'ILS',
      status: 'pending',
    })
    expect(sanitized.futureDebits).toHaveLength(1)
  })
})

describe('Upload transport and redirect protection', () => {
  it('refuses HTTP redirects and never forwards Authorization to redirect targets', async () => {
    let targetHit = false
    const targetServer = createServer((_req, res) => {
      targetHit = true
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'ingested' }))
    })
    await new Promise<void>((resolve) =>
      targetServer.listen(0, '127.0.0.1', resolve),
    )
    const targetPort = (targetServer.address() as AddressInfo).port

    const redirectServer = createServer((_req, res) => {
      res.writeHead(307, {
        location: `http://127.0.0.1:${targetPort}/stolen`,
      })
      res.end()
    })
    await new Promise<void>((resolve) =>
      redirectServer.listen(0, '127.0.0.1', resolve),
    )
    const redirectPort = (redirectServer.address() as AddressInfo).port

    try {
      const payload = sanitizeScraperResultToPayload({
        batchId: 'batch-redirect-001',
        provider: CompanyTypes.hapoalim,
        mode: 'fixture',
        collectorVersion: '6.13.3',
        startDate: '2026-11-24',
        scrapedAt: '2026-12-24T09:00:00.000Z',
        combineInstallments: false,
        scrapeResult: createFictionalScrapeResult(
          CompanyTypes.hapoalim,
          new Date('2026-11-24T00:00:00.000Z'),
        ),
      })

      await expect(
        uploadRawIngestionPayload({
          endpointUrl: `http://127.0.0.1:${redirectPort}/api/v1/raw-ingestions`,
          token: 'super-secret-ingest-token',
          payload,
        }),
      ).rejects.toThrow(/Refusing to follow HTTP 307 redirect/)

      expect(targetHit).toBe(false)
    } finally {
      await new Promise<void>((resolve) =>
        redirectServer.close(() => resolve()),
      )
      await new Promise<void>((resolve) => targetServer.close(() => resolve()))
    }
  })
})

describe('CLI live and fixture flows', () => {
  it('calls israeli-bank-scrapers with debug/screenshots disabled, withholds provider error text, and clears credentials', async () => {
    let capturedOptions: ScraperOptions | undefined
    let capturedCredentialsRef: object | undefined
    const stderrLines: Array<string> = []

    const fakeCreateScraper: CreateScraperFn = (options: ScraperOptions) => {
      capturedOptions = options
      return {
        scrape(
          credentials: ScraperCredentials,
        ) {
          capturedCredentialsRef = credentials
          return Promise.resolve({
            success: false,
            errorType: 'INVALID_PASSWORD' as ScraperScrapingResult['errorType'],
            errorMessage:
              'Rejected login for userCode=demo-user-99 password=UltraSecretPassword!1',
          })
        },
        onProgress: () => {},
        triggerTwoFactorAuth: () => Promise.resolve({ success: true as const }),
        getLongTermTwoFactorToken: () =>
          Promise.resolve({
            success: true as const,
            longTermTwoFactorAuthToken: 'unused',
          }),
      }
    }

    const exitCode = await runCli(
      ['--provider', 'hapoalim', '--start-date', '2026-11-24'],
      {
        env: {
          FAMFIN_CRED_USER_CODE: 'demo-user-99',
          FAMFIN_CRED_PASSWORD: 'UltraSecretPassword!1',
          FAMFIN_INGEST_URL: 'http://127.0.0.1:3211/api/v1/raw-ingestions',
          FAMFIN_INGEST_TOKEN: 'ingest-secret-xyz',
        },
        isTTY: false,
        createScraperFn: fakeCreateScraper,
        stderr: (line) => stderrLines.push(line),
        stdout: () => {},
      },
    )

    expect(exitCode).toBe(1)
    expect(capturedOptions).toMatchObject({
      companyId: 'hapoalim',
      verbose: false,
      showBrowser: false,
      includeRawTransaction: false,
      combineInstallments: false,
    })
    expect(capturedOptions?.storeFailureScreenShotPath).toBeUndefined()
    expect(capturedCredentialsRef).toBeDefined()
    expect(Object.keys(capturedCredentialsRef ?? {})).toHaveLength(0)

    const allStderr = stderrLines.join('\n')
    expect(allStderr).toContain('INVALID_PASSWORD')
    expect(allStderr).not.toContain('Rejected login')
    expect(allStderr).not.toContain('UltraSecretPassword!1')
    expect(allStderr).not.toContain('demo-user-99')
    expect(allStderr).not.toContain('ingest-secret-xyz')
  })

  it('scrapes a selected provider via mocked createScraper and uploads sanitized live records', async () => {
    let uploadedPayload: Record<string, unknown> | undefined
    const stdoutLines: Array<string> = []
    const stderrLines: Array<string> = []

    const fakeCreateScraper = ((_options: ScraperOptions) => ({
      scrape() {
        const fictional = createFictionalScrapeResult(
          CompanyTypes.leumi,
          new Date('2026-11-24T00:00:00.000Z'),
        )
        return Promise.resolve({
          ...fictional,
          accounts: fictional.accounts?.map((acc) => ({
            ...acc,
            txns: acc.txns.map((tx) => ({
              ...tx,
              rawTransaction: { secretDebug: 'must-be-removed' },
            })),
          })),
        })
      },
      onProgress: () => {},
      triggerTwoFactorAuth: () => Promise.resolve({ success: true as const }),
      getLongTermTwoFactorToken: () =>
        Promise.resolve({
          success: true as const,
          longTermTwoFactorAuthToken: 'unused',
        }),
    })) as unknown as CreateScraperFn

    const mockFetch = ((
      _input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      expect(init?.redirect).toBe('manual')
      uploadedPayload = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: 'ingested',
            batchId: 'live-batch-001',
            batchDocId: 'batch_doc_live_1',
            receivedAt: 1735030800000,
            accountCount: 2,
            transactionCount: 4,
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
      )
    }) as typeof fetch

    const exitCode = await runCli(
      [
        '--provider',
        'leumi',
        '--start-date',
        '2026-11-24',
        '--batch-id',
        'live-batch-001',
      ],
      {
        env: {
          FAMFIN_CRED_USERNAME: 'fictional-user',
          FAMFIN_CRED_PASSWORD: 'fictional-password',
          FAMFIN_INGEST_URL: 'https://demo.convex.site/api/v1/raw-ingestions',
          FAMFIN_INGEST_TOKEN: 'live-ingest-token',
        },
        isTTY: false,
        createScraperFn: fakeCreateScraper,
        fetchFn: mockFetch,
        stdout: (line) => stdoutLines.push(line),
        stderr: (line) => stderrLines.push(line),
      },
    )

    expect(stderrLines).toEqual([])
    expect(exitCode).toBe(0)
    expect(uploadedPayload).toBeDefined()
    expect(JSON.stringify(uploadedPayload)).not.toContain('rawTransaction')
    expect(JSON.stringify(uploadedPayload)).not.toContain('must-be-removed')
    expect(uploadedPayload).toMatchObject({
      batchId: 'live-batch-001',
      source: { provider: 'leumi', mode: 'live' },
    })
  })

  it('uploads fixture payload through the same HTTP flow without requiring bank credentials', async () => {
    const receivedBodies: Array<string> = []
    let receivedAuth = ''
    const stdoutLines: Array<string> = []
    const stderrLines: Array<string> = []

    const server = createServer((req, res) => {
      receivedAuth = req.headers.authorization ?? ''
      const chunks: Array<Buffer> = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        receivedBodies.push(body)
        const parsed = JSON.parse(body) as {
          batchId: string
          accounts: Array<{ txns: Array<unknown> }>
        }
        const txCount = parsed.accounts.reduce(
          (sum, a) => sum + a.txns.length,
          0,
        )
        const isDuplicate = receivedBodies.length > 1
        res.writeHead(isDuplicate ? 200 : 201, {
          'content-type': 'application/json',
        })
        res.end(
          JSON.stringify({
            status: isDuplicate ? 'duplicate' : 'ingested',
            batchId: parsed.batchId,
            batchDocId: 'mock_batch_doc_1',
            receivedAt: 1735030800000,
            accountCount: parsed.accounts.length,
            transactionCount: txCount,
          }),
        )
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port

    try {
      const exitCode = await runCli(
        [
          '--fixture',
          '--provider',
          'max',
          '--start-date',
          '2026-11-24',
          '--batch-id',
          'fixture-e2e-001',
        ],
        {
          env: {
            FAMFIN_INGEST_URL: `http://127.0.0.1:${port}/api/v1/raw-ingestions`,
            FAMFIN_INGEST_TOKEN: 'fixture-local-token-abc',
          },
          isTTY: false,
          stdout: (line) => stdoutLines.push(line),
          stderr: (line) => stderrLines.push(line),
        },
      )

      expect(stderrLines).toEqual([])
      expect(exitCode).toBe(0)
      expect(receivedAuth).toBe('Bearer fixture-local-token-abc')
      expect(receivedBodies).toHaveLength(1)

      const sent = JSON.parse(receivedBodies[0]) as {
        batchId: string
        source: { provider: string; mode: string; collector: string }
        accounts: Array<{ txns: Array<unknown> }>
      }
      expect(sent.batchId).toBe('fixture-e2e-001')
      expect(sent.source.provider).toBe('max')
      expect(sent.source.mode).toBe('fixture')
      expect(sent.source.collector).toBe('israeli-bank-scrapers')

      const output = JSON.parse(stdoutLines[0]) as {
        status: string
        batchId: string
        accountCount: number
        transactionCount: number
      }
      expect(output).toMatchObject({
        status: 'ingested',
        batchId: 'fixture-e2e-001',
        accountCount: 2,
        transactionCount: 4,
      })
      expect(stdoutLines[0]).not.toContain('fixture-local-token-abc')
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('resolves interactive TTY credentials including oneZero live OTP and clears them', async () => {
    const prompts: Array<{ label: string; secret: boolean }> = []
    const answers = ['demo@example.com', 'DemoPass!2', '0500000000', '987654']
    let answerIndex = 0

    const resolved = await resolveProviderCredentials({
      provider: CompanyTypes.oneZero,
      env: {},
      isTTY: true,
      prompt: (label, opts) => {
        prompts.push({ label, secret: opts.secret })
        return Promise.resolve(answers[answerIndex++] ?? '')
      },
    })

    const creds = resolved.credentials as unknown as {
      email: string
      password: string
      phoneNumber: string
      otpCodeRetriever: () => Promise<string>
    }
    expect(creds.email).toBe('demo@example.com')
    expect(creds.password).toBe('DemoPass!2')
    expect(creds.phoneNumber).toBe('0500000000')
    const otp = await creds.otpCodeRetriever()
    expect(otp).toBe('987654')
    expect(prompts.map((p) => p.secret)).toEqual([true, true, true, true])

    resolved.clear()
    expect(Object.keys(resolved.credentials)).toHaveLength(0)
  })

  it('does not log a thrown bank exception or its session details', async () => {
    const errors: Array<string> = []
    const exit = await runCli(['--provider', 'leumi', '--dry-run'], {
      env: { FAMFIN_CRED_USERNAME: 'test', FAMFIN_CRED_PASSWORD: 'test' },
      createScraperFn: () => {
        throw new Error('session=fake-cookie')
      },
      stderr: (line) => errors.push(line),
    })
    expect(exit).toBe(1)
    expect(errors.join('')).not.toContain('fake-cookie')
  })

  it('supports --sync-plan and --reset-session flags', async () => {
    const stdoutLines: Array<string> = []
    const stderrLines: Array<string> = []

    const mockFetch = ((input: Parameters<typeof fetch>[0]) => {
      expect(String(input)).toBe(
        'https://demo.convex.site/api/v1/sync-plan?provider=hapoalim',
      )
      return Promise.resolve(
        new Response(
          JSON.stringify({
            generatedAt: 1735030800000,
            providers: [
              {
                provider: 'hapoalim',
                lastSuccessfulSyncAt: null,
                earliestCoveredDate: null,
                latestCoveredDate: null,
                batchCount: 0,
                recommendedSync: {
                  kind: 'backfill',
                  startDate: '2025-12-24',
                  futureMonthsToScrape: 0,
                  overlapDays: 14,
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      )
    }) as typeof fetch

    const syncPlanExit = await runCli(
      ['--sync-plan', '--provider', 'hapoalim'],
      {
        env: {
          FAMFIN_INGEST_URL: 'https://demo.convex.site/api/v1/raw-ingestions',
          FAMFIN_INGEST_TOKEN: 'sync-plan-token',
        },
        fetchFn: mockFetch,
        stdout: (line) => stdoutLines.push(line),
        stderr: (line) => stderrLines.push(line),
      },
    )
    expect(stderrLines).toEqual([])
    expect(syncPlanExit).toBe(0)
    expect(JSON.parse(stdoutLines[0])).toMatchObject({
      generatedAt: 1735030800000,
    })

    const { mkdtemp, rm } = await import('node:fs/promises')
    const os = await import('node:os')
    const path = await import('node:path')
    const { ensureProviderProfileDir, getBrowserSessionStatus } = await import(
      '@famfin/collector'
    )
    const tmpBase = await mkdtemp(
      path.join(os.tmpdir(), 'famfin-cli-reset-test-'),
    )
    try {
      await ensureProviderProfileDir('hapoalim', tmpBase)
      expect(
        (await getBrowserSessionStatus('hapoalim', tmpBase)).exists,
      ).toBe(true)

      const resetOut: Array<string> = []
      const resetExit = await runCli(
        ['--reset-session', '--provider', 'hapoalim'],
        {
          profileBaseDir: tmpBase,
          stdout: (line) => resetOut.push(line),
          stderr: (line) => stderrLines.push(line),
        },
      )
      expect(resetExit).toBe(0)
      expect(JSON.parse(resetOut[0])).toEqual({
        status: 'reset',
        provider: 'hapoalim',
      })
      expect(
        (await getBrowserSessionStatus('hapoalim', tmpBase)).exists,
      ).toBe(false)
    } finally {
      await rm(tmpBase, { recursive: true, force: true })
    }
  })
})

describe('CLI famfin.batch/v1 commands (ingest and schema)', () => {
  it('prints the famfin.batch/v1 JSON schema with `schema` command', async () => {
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
    expect(JSON.stringify(parsed)).toContain('famfin.batch/v1')
    expect(JSON.stringify(parsed)).toContain('bank/v1')
  })

  it('ingests a famfin-batch.json file into a local SQLite database via `ingest <file> --db <path>`', async () => {
    const { mkdtemp, rm, writeFile } = await import('node:fs/promises')
    const os = await import('node:os')
    const path = await import('node:path')
    const { createLocalBackend } = await import('@famfin/backend')

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'famfin-cli-ingest-'))
    try {
      const dbPath = path.join(tmpDir, 'test-famfin.db')
      const batchFile = path.join(tmpDir, 'famfin-batch.json')
      await writeFile(
        batchFile,
        JSON.stringify({
          schema: 'famfin.batch/v1',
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
      expect(JSON.parse(stdoutLines[0])).toEqual({
        kind: 'bank/v1',
        provider: 'revolut',
        status: 'ingested',
        inserted: 1,
        updated: 0,
        unchanged: 0,
      })

      // Verify data was actually persisted in the target DB
      const backend = createLocalBackend({ dbPath })
      try {
        const txns = await backend
          .createCaller()
          .ledger.listTransactions({ provider: 'revolut' })
        expect(txns).toHaveLength(1)
        expect(txns[0].description).toBe('Local Bakery')
      } finally {
        backend.close()
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true })
    }
  })
})
