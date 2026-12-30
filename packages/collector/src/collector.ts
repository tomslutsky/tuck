import { randomUUID } from 'node:crypto'
import {
  CARD_PROVIDERS,
  DEFAULT_BACKFILL_MONTHS,
  DEFAULT_FUTURE_MONTHS,
  RAW_INGESTION_PROVIDERS,
} from '@famfin/shared'
import { CompanyTypes, SCRAPERS, createScraper } from 'israeli-bank-scrapers'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { ScraperErrorTypes } from 'israeli-bank-scrapers/lib/scrapers/errors.js'
import collectorPackage from 'israeli-bank-scrapers/package.json' with { type: 'json' }
import { z } from 'zod'
import { resolveBrowserExecutablePath } from './browser.ts'
import { buildFixtureScrapeResult } from './fixture.ts'
import { PersistentHapoalim } from './hapoalim.ts'
import {
  MacOsKeychainStore,
  deleteCredentialsByKey,
  deleteProviderCredentialsFromStore,
  listConfiguredProviders,
  loadCredentialsByKey,
  loadProviderCredentials,
  saveCredentialsByKey,
  saveProviderCredentialsToStore,
} from './keychain.ts'
import { sanitizeScraperResultToPayload } from './payload.ts'
import {
  assertValidProvider,
  ensureProfileDir,
  getDefaultProfileBaseDir,
  getProfileSessionStatus,
  getBrowserSessionStatus as getSessionStatus,
  resetProfileDir,
  resetBrowserSession as resetSession,
} from './session.ts'
import type {
  RawIngestionPayload,
  SyncKind,
  SyncPlanResponse,
} from '@famfin/shared'
import type {
  ScraperCredentials,
  ScraperOptions,
  ScraperScrapingResult,
} from 'israeli-bank-scrapers'
import type { PersistentHapoalimOptions } from './hapoalim.ts'
import type {
  RawIngestionProvider,
  RunSyncOptions,
  SyncProgressEvent,
} from './index.ts'
import type { SecretStore } from './keychain.ts'

export interface ScraperLike {
  // eslint-disable-next-line @typescript-eslint/method-signature-style
  scrape(credentials: ScraperCredentials): Promise<ScraperScrapingResult>
  onProgress: (
    callback: (
      companyId: CompanyTypes,
      event: { type: ScraperProgressTypes },
    ) => void,
  ) => void
}

export interface LocalSyncTarget {
  computeSyncPlan: (
    provider?: RawIngestionProvider,
    connectionId?: string,
  ) => Promise<SyncPlanResponse> | SyncPlanResponse
  ingestBankBatch: (
    payload: RawIngestionPayload,
    connectionId?: string,
  ) =>
    | Promise<{
        status: 'ingested' | 'duplicate' | 'conflict'
        batchId: string
        receivedAt: number
        accountCount: number
        transactionCount: number
      }>
    | {
        status: 'ingested' | 'duplicate' | 'conflict'
        batchId: string
        receivedAt: number
        accountCount: number
        transactionCount: number
      }
}

export interface CreateCollectorOptions {
  secretStore?: SecretStore
  profileBaseDir?: string
  createScraperFn?: typeof createScraper
  createHapoalimScraperFn?: (options: PersistentHapoalimOptions) => ScraperLike
  now?: () => Date
  /** Optional resolver for the Chromium executable used by bank scrapers. */
  getBrowserExecutablePath?: () => string | undefined
  /** Target local SQLite backend for sync plans and raw batch ingestion. */
  localSyncTarget?: LocalSyncTarget
}

function formatIsoDate(date: Date) {
  return date.toISOString().slice(0, 10)
}

function subtractDaysIso(now: Date, days: number) {
  return formatIsoDate(new Date(now.getTime() - days * 86_400_000))
}

function subtractMonthsIso(now: Date, months: number) {
  const copy = new Date(now.getTime())
  copy.setUTCMonth(copy.getUTCMonth() - months)
  return formatIsoDate(copy)
}

function clearRecord(record: Record<string, unknown>) {
  for (const key of Object.keys(record)) {
    record[key] = ''
    delete record[key]
  }
}

export function createCollector(
  options: CreateCollectorOptions = {},
) {
  const secretStore: SecretStore =
    options.secretStore ?? new MacOsKeychainStore()
  const profileBaseDir = options.profileBaseDir ?? getDefaultProfileBaseDir()
  const createScraperFn = options.createScraperFn ?? createScraper
  const createHapoalimScraperFn =
    options.createHapoalimScraperFn ??
    ((hapoalimOptions: PersistentHapoalimOptions) =>
      new PersistentHapoalim(hapoalimOptions))
  const nowFn = options.now ?? (() => new Date())
  const getBrowserExecutablePath =
    options.getBrowserExecutablePath ?? (() => resolveBrowserExecutablePath())
  const localSyncTarget = options.localSyncTarget

  function listProviders() {
    return RAW_INGESTION_PROVIDERS.map((id) => {
      const info = SCRAPERS[id as CompanyTypes]
      return {
        id,
        name: info.name,
        loginFields: [...info.loginFields],
        supportsPersistentSession: id === 'hapoalim',
        supportsManualLogin: id === 'hapoalim',
      }
    })
  }

  async function getConfigStatus() {
    const configuredProviders = await listConfiguredProviders(secretStore)
    return { configuredProviders }
  }

  async function saveProviderCredentials(
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
    secretKey?: string,
  ) {
    assertValidProvider(provider)
    const sanitized: Record<string, string> = {}
    for (const [key, value] of Object.entries(credentials)) {
      if (typeof value === 'string' && value.length > 0) {
        sanitized[key] = value
      }
    }
    if (Object.keys(sanitized).length === 0) {
      throw new Error(`No credentials provided for ${provider}`)
    }
    if (secretKey) {
      await saveCredentialsByKey(secretStore, secretKey, sanitized)
    } else {
      await saveProviderCredentialsToStore(secretStore, provider, sanitized)
    }
  }

  async function deleteProviderCredentials(
    provider: RawIngestionProvider,
    secretKey?: string,
  ) {
    assertValidProvider(provider)
    if (secretKey) {
      await deleteCredentialsByKey(secretStore, secretKey)
    } else {
      await deleteProviderCredentialsFromStore(secretStore, provider)
    }
  }

  async function getBrowserSessionStatus(
    provider: RawIngestionProvider,
    sessionProfileKey?: string,
  ) {
    if (sessionProfileKey) {
      return getProfileSessionStatus(provider, sessionProfileKey, profileBaseDir)
    }
    return getSessionStatus(provider, profileBaseDir)
  }

  async function resetBrowserSession(
    provider: RawIngestionProvider,
    sessionProfileKey?: string,
  ) {
    if (sessionProfileKey) {
      assertValidProvider(provider)
      await resetProfileDir(sessionProfileKey, profileBaseDir)
      return
    }
    await resetSession(provider, profileBaseDir)
  }

  async function fetchSyncPlan(
    provider?: RawIngestionProvider,
    connectionId?: string,
  ) {
    if (provider) {
      assertValidProvider(provider)
    }
    if (!localSyncTarget) {
      throw new Error(
        'Local sync target is not configured. Provide localSyncTarget when creating the collector.',
      )
    }
    return await localSyncTarget.computeSyncPlan(provider, connectionId)
  }

  async function runSync(runOptions: RunSyncOptions) {
    const { provider, connectionId, secretKey, sessionProfileKey } = runOptions
    assertValidProvider(provider)

    const emit = (
      stage: SyncProgressEvent['stage'],
      message: string,
    ) => {
      runOptions.onProgress?.({
        provider,
        ...(connectionId ? { connectionId } : {}),
        stage,
        message,
      })
    }

    try {
      const mode = runOptions.mode ?? 'auto'
      const dryRun = Boolean(runOptions.dryRun)
      const batchId = runOptions.batchId ?? randomUUID()
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(batchId)) {
        throw new Error(
          'Invalid batchId. Use 8 to 128 letters, digits or ._:-',
        )
      }
      if (
        runOptions.startDate !== undefined &&
        !z.iso.date().safeParse(runOptions.startDate).success
      ) {
        throw new Error('Invalid startDate. Expected YYYY-MM-DD.')
      }

      emit('planning', `Planning sync for ${provider}`)

      if (!dryRun && !localSyncTarget) {
        throw new Error(
          'Local sync target is not configured. Provide localSyncTarget when creating the collector.',
        )
      }

      const now = nowFn()
      let syncKind: SyncKind = 'incremental'
      let startDate = runOptions.startDate ?? subtractDaysIso(now, 30)
      let futureMonthsToScrape = runOptions.futureMonthsToScrape

      if (mode === 'fixture') {
        syncKind = 'manual_import'
      } else if (mode === 'backfill') {
        syncKind = 'backfill'
        startDate =
          runOptions.startDate ?? subtractMonthsIso(now, DEFAULT_BACKFILL_MONTHS)
        futureMonthsToScrape =
          runOptions.futureMonthsToScrape ??
          (CARD_PROVIDERS.has(provider) ? DEFAULT_FUTURE_MONTHS : 0)
      } else if (mode === 'incremental') {
        syncKind = 'incremental'
      } else if (mode === 'auto' && !runOptions.startDate && localSyncTarget) {
        const plan = await localSyncTarget.computeSyncPlan(
          provider,
          connectionId,
        )
        const connectionPlan = connectionId
          ? plan.connections?.find(
              (entry) => entry.connectionId === connectionId,
            )
          : undefined
        const effectivePlan =
          connectionPlan ??
          plan.providers.find((entry) => entry.provider === provider)
        if (effectivePlan) {
          syncKind = effectivePlan.recommendedSync.kind
          startDate = effectivePlan.recommendedSync.startDate
          futureMonthsToScrape =
            runOptions.futureMonthsToScrape ??
            effectivePlan.recommendedSync.futureMonthsToScrape
        }
      }

      let scrapeResult: ScraperScrapingResult
      if (mode === 'fixture') {
        emit('scraping', `Generating fixture data for ${provider}`)
        scrapeResult = buildFixtureScrapeResult(provider, new Date(startDate))
      } else {
        scrapeResult = await runLiveScrape({
          provider,
          secretKey,
          sessionProfileKey,
          startDate: new Date(startDate),
          futureMonthsToScrape,
          manualLogin: Boolean(runOptions.manualLogin),
          emit,
        })
      }

      const payload = sanitizeScraperResultToPayload({
        batchId,
        provider,
        mode: mode === 'fixture' ? 'fixture' : 'live',
        collectorVersion: collectorPackage.version,
        startDate,
        scrapedAt: nowFn().toISOString(),
        futureMonthsToScrape,
        combineInstallments: false,
        scrapeResult,
      })

      const accountCount = payload.accounts.length
      const transactionCount = payload.accounts.reduce(
        (sum, account) => sum + account.txns.length,
        0,
      )
      const futureDebitCount = payload.futureDebits?.length ?? 0

      if (dryRun) {
        emit('completed', `Dry run completed for ${provider}`)
        return {
          status: 'dry-run' as const,
          provider,
          ...(connectionId ? { connectionId } : {}),
          syncKind,
          startDate,
          batchId: payload.batchId,
          accountCount,
          transactionCount,
          futureDebitCount,
        }
      }

      emit('uploading', `Saving sanitized batch for ${provider}`)
      const res = await localSyncTarget!.ingestBankBatch(payload, connectionId)
      if (res.status === 'conflict') {
        throw new Error('Batch ID conflict with existing records')
      }

      emit('completed', `Sync completed for ${provider}`)
      return {
        status: res.status,
        provider,
        ...(connectionId ? { connectionId } : {}),
        syncKind,
        startDate,
        batchId: res.batchId,
        accountCount: res.accountCount,
        transactionCount: res.transactionCount,
        futureDebitCount,
        receivedAt: res.receivedAt,
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unexpected sync error'
      emit('failed', message)
      throw error
    }
  }

  async function runLiveScrape(params: {
    provider: RawIngestionProvider
    secretKey?: string
    sessionProfileKey?: string
    startDate: Date
    futureMonthsToScrape?: number
    manualLogin: boolean
    credentials?: Record<string, string>
    emit: (stage: SyncProgressEvent['stage'], message: string) => void
  }) {
    const {
      provider,
      secretKey,
      sessionProfileKey,
      startDate,
      futureMonthsToScrape,
      manualLogin,
      credentials,
      emit,
    } = params

    if (manualLogin && provider !== 'hapoalim') {
      throw new Error('Manual login is only supported for hapoalim')
    }

    let credentialsCopy: Record<string, string> | null = null
    if (!manualLogin) {
      if (credentials) {
        credentialsCopy = { ...credentials }
      } else {
        const stored = secretKey
          ? await loadCredentialsByKey(secretStore, secretKey)
          : await loadProviderCredentials(secretStore, provider)
        if (!stored) {
          throw new Error(
            `No credentials stored for ${provider}. Save credentials before syncing.`,
          )
        }
        credentialsCopy = { ...stored }
      }
    }

    let stage = 'opening the bank'
    let result: ScraperScrapingResult

    const onScraperProgress = (
      _company: CompanyTypes,
      event: { type: ScraperProgressTypes },
    ) => {
      if (event.type === ScraperProgressTypes.LoggingIn) {
        stage = 'waiting for sign-in'
        emit('logging_in', `Signing in to ${provider}`)
      } else if (event.type === ScraperProgressTypes.LoginSuccess) {
        stage = 'loading account data after sign-in'
        emit('scraping', `Fetching accounts and transactions from ${provider}`)
      }
    }

    try {
      emit('opening_browser', `Opening browser for ${provider}`)

      if (provider === 'hapoalim') {
        const userDataDir = await ensureProfileDir(
          sessionProfileKey ?? 'hapoalim',
          profileBaseDir,
        )
        const creds = (credentialsCopy ?? {
          userCode: '',
          password: '',
        }) as unknown as ScraperCredentials

        const executablePath = getBrowserExecutablePath()
        const runHapoalimAttempt = async (showBrowser: boolean) => {
          const scraper = createHapoalimScraperFn({
            companyId: CompanyTypes.hapoalim,
            startDate,
            futureMonthsToScrape,
            combineInstallments: false,
            verbose: false,
            showBrowser,
            executablePath,
            loginTimeoutMs: showBrowser ? 180_000 : 25_000,
            includeRawTransaction: false,
            userDataDir,
            manualLogin,
            onWaitingForSms: showBrowser
              ? () => {
                  emit(
                    'waiting_for_sms',
                    'Waiting for SMS verification in the browser window',
                  )
                }
              : undefined,
          })
          scraper.onProgress(onScraperProgress)
          return await scraper.scrape(creds)
        }

        if (manualLogin) {
          result = await runHapoalimAttempt(true)
        } else {
          // Try headless first using the persistent trusted-device profile.
          // If Hapoalim challenges with SMS/OTP (timeout), fall back to a
          // visible browser window so the user can complete verification once.
          result = await runHapoalimAttempt(false)
          if (
            !result.success &&
            result.errorType === ScraperErrorTypes.Timeout
          ) {
            emit(
              'waiting_for_sms',
              'Opening browser window to complete SMS verification',
            )
            result = await runHapoalimAttempt(true)
          }
        }
      } else {
        const executablePath = getBrowserExecutablePath()
        const settings: ScraperOptions = {
          companyId: provider as CompanyTypes,
          startDate,
          futureMonthsToScrape,
          combineInstallments: false,
          verbose: false,
          showBrowser: false,
          executablePath,
          includeRawTransaction: false,
        }
        const scraper = createScraperFn(settings)
        scraper.onProgress(onScraperProgress)
        result = await scraper.scrape(
          credentialsCopy as unknown as ScraperCredentials,
        )
      }
    } catch {
      throw new Error(
        `Bank collection failed while ${stage}. No records uploaded.`,
      )
    } finally {
      if (credentialsCopy) {
        clearRecord(credentialsCopy)
      }
    }

    if (!result.success) {
      const code =
        result.errorType &&
        Object.values(ScraperErrorTypes).includes(result.errorType)
          ? result.errorType
          : 'UNKNOWN_ERROR'
      throw new Error(
        `Bank collection failed while ${stage} (${code}). No records uploaded.`,
      )
    }

    return result
  }

  async function testProviderCredentials(
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ) {
    assertValidProvider(provider)
    const cleaned: Record<string, string> = {}
    for (const [key, value] of Object.entries(credentials)) {
      if (typeof value === 'string' && value.trim().length > 0) {
        cleaned[key] = value.trim()
      }
    }
    if (Object.keys(cleaned).length === 0) {
      throw new Error(`No credentials provided for ${provider}`)
    }

    const startDate = new Date(Date.now() - 7 * 86_400_000)
    const result = await runLiveScrape({
      provider,
      startDate,
      futureMonthsToScrape: 0,
      manualLogin: false,
      credentials: cleaned,
      emit: () => {},
    })

    return {
      ok: true as const,
      accountCount: result.accounts?.length ?? 0,
    }
  }

  return {
    listProviders,
    getConfigStatus,
    saveProviderCredentials,
    testProviderCredentials,
    deleteProviderCredentials,
    getBrowserSessionStatus,
    resetBrowserSession,
    fetchSyncPlan,
    runSync,
  }
}
