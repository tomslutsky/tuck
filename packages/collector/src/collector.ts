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
import {
  exchangeCompanionLinkCode,
  fetchSyncPlan as fetchSyncPlanHttp,
  signInCompanion,
  uploadRawIngestion,
  validateIngestEndpointUrl,
} from './client.ts'
import { buildFixtureScrapeResult } from './fixture.ts'
import { PersistentHapoalim } from './hapoalim.ts'
import {
  MacOsKeychainStore,
  deleteIngestConfigFromStore,
  deleteProviderCredentialsFromStore,
  listConfiguredProviders,
  loadIngestConfig,
  loadProviderCredentials,
  saveIngestConfigToStore,
  saveProviderCredentialsToStore,
} from './keychain.ts'
import { sanitizeScraperResultToPayload } from './payload.ts'
import {
  assertValidProvider,
  ensureProviderProfileDir,
  getDefaultProfileBaseDir,
  getBrowserSessionStatus as getSessionStatus,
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
  CollectorApi,
  ExchangeLinkCodeOptions,
  KeychainConfigStatus,
  ProviderDescriptor,
  RawIngestionProvider,
  RunSyncOptions,
  RunSyncResult,
  SignInAndProvisionOptions,
  SignInAndProvisionResult, SyncProgressEvent
} from './index.ts'
import type { SecretStore } from './keychain.ts'
import type { BrowserSessionStatus } from './session.ts'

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
  ) => Promise<SyncPlanResponse> | SyncPlanResponse
  ingestBankBatch: (payload: RawIngestionPayload) => | Promise<{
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
  fetchFn?: typeof fetch
  createScraperFn?: typeof createScraper
  createHapoalimScraperFn?: (options: PersistentHapoalimOptions) => ScraperLike
  now?: () => Date
  /** When set, sync plans and ingestion go directly to the local SQLite backend instead of HTTP. */
  localSyncTarget?: LocalSyncTarget
}

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function subtractDaysIso(now: Date, days: number): string {
  return formatIsoDate(new Date(now.getTime() - days * 86_400_000))
}

function subtractMonthsIso(now: Date, months: number): string {
  const copy = new Date(now.getTime())
  copy.setUTCMonth(copy.getUTCMonth() - months)
  return formatIsoDate(copy)
}

function clearRecord(record: Record<string, unknown>): void {
  for (const key of Object.keys(record)) {
    record[key] = ''
    delete record[key]
  }
}

export function createCollector(
  options: CreateCollectorOptions = {},
): CollectorApi {
  const secretStore: SecretStore =
    options.secretStore ?? new MacOsKeychainStore()
  const profileBaseDir = options.profileBaseDir ?? getDefaultProfileBaseDir()
  const fetchFn = options.fetchFn
  const createScraperFn = options.createScraperFn ?? createScraper
  const createHapoalimScraperFn =
    options.createHapoalimScraperFn ??
    ((hapoalimOptions: PersistentHapoalimOptions) =>
      new PersistentHapoalim(hapoalimOptions))
  const nowFn = options.now ?? (() => new Date())
  const localSyncTarget = options.localSyncTarget

  function listProviders(): Array<ProviderDescriptor> {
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

  async function getConfigStatus(): Promise<KeychainConfigStatus> {
    const [ingestConfig, configuredProviders] = await Promise.all([
      localSyncTarget ? Promise.resolve(null) : loadIngestConfig(secretStore),
      listConfiguredProviders(secretStore),
    ])
    if (localSyncTarget) {
      return {
        hasIngestToken: true,
        ingestUrl: 'local://sqlite',
        configuredProviders,
      }
    }
    return {
      hasIngestToken: Boolean(ingestConfig?.token),
      ingestUrl: ingestConfig?.url ?? null,
      configuredProviders,
    }
  }

  async function saveIngestConfig(config: {
    token: string
    url: string
  }): Promise<void> {
    const validatedUrl = validateIngestEndpointUrl(config.url)
    const token = config.token.trim()
    if (!token) {
      throw new Error('Ingestion token is required')
    }
    await saveIngestConfigToStore(secretStore, {
      token,
      url: validatedUrl.toString(),
    })
  }

  async function deleteIngestConfig(): Promise<void> {
    await deleteIngestConfigFromStore(secretStore)
  }

  async function saveProviderCredentials(
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ): Promise<void> {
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
    await saveProviderCredentialsToStore(secretStore, provider, sanitized)
  }

  async function deleteProviderCredentials(
    provider: RawIngestionProvider,
  ): Promise<void> {
    assertValidProvider(provider)
    await deleteProviderCredentialsFromStore(secretStore, provider)
  }

  async function getBrowserSessionStatus(
    provider: RawIngestionProvider,
  ): Promise<BrowserSessionStatus> {
    return getSessionStatus(provider, profileBaseDir)
  }

  async function resetBrowserSession(
    provider: RawIngestionProvider,
  ): Promise<void> {
    await resetSession(provider, profileBaseDir)
  }

  async function fetchSyncPlan(
    provider?: RawIngestionProvider,
  ): Promise<SyncPlanResponse> {
    if (provider) {
      assertValidProvider(provider)
    }
    if (localSyncTarget) {
      return await localSyncTarget.computeSyncPlan(provider)
    }
    const ingestConfig = await loadIngestConfig(secretStore)
    if (!ingestConfig || !ingestConfig.token || !ingestConfig.url) {
      throw new Error(
        'Ingestion config is not set. Save ingest URL and token first.',
      )
    }
    return fetchSyncPlanHttp({
      ingestUrl: ingestConfig.url,
      token: ingestConfig.token,
      provider,
      fetchFn,
    })
  }

  async function runSync(runOptions: RunSyncOptions): Promise<RunSyncResult> {
    const { provider } = runOptions
    assertValidProvider(provider)

    const emit = (
      stage: SyncProgressEvent['stage'],
      message: string,
    ): void => {
      runOptions.onProgress?.({ provider, stage, message })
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

      const ingestConfig = localSyncTarget
        ? null
        : await loadIngestConfig(secretStore)
      if (
        !dryRun &&
        !localSyncTarget &&
        (!ingestConfig || !ingestConfig.token || !ingestConfig.url)
      ) {
        throw new Error(
          'Ingestion config is not set. Save ingest URL and token first.',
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
      } else if (
        mode === 'auto' &&
        !runOptions.startDate &&
        (localSyncTarget || ingestConfig)
      ) {
        const plan = localSyncTarget
          ? await localSyncTarget.computeSyncPlan(provider)
          : await fetchSyncPlanHttp({
              ingestUrl: ingestConfig!.url,
              token: ingestConfig!.token,
              provider,
              fetchFn,
            })
        const providerPlan = plan.providers.find(
          (entry) => entry.provider === provider,
        )
        if (providerPlan) {
          syncKind = providerPlan.recommendedSync.kind
          startDate = providerPlan.recommendedSync.startDate
          futureMonthsToScrape =
            runOptions.futureMonthsToScrape ??
            providerPlan.recommendedSync.futureMonthsToScrape
        }
      }

      let scrapeResult: ScraperScrapingResult
      if (mode === 'fixture') {
        emit('scraping', `Generating fixture data for ${provider}`)
        scrapeResult = buildFixtureScrapeResult(provider, new Date(startDate))
      } else {
        scrapeResult = await runLiveScrape({
          provider,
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
          status: 'dry-run',
          provider,
          syncKind,
          startDate,
          batchId: payload.batchId,
          accountCount,
          transactionCount,
          futureDebitCount,
        }
      }

      emit('uploading', `Saving sanitized batch for ${provider}`)
      let uploaded: {
        status: 'ingested' | 'duplicate'
        batchId: string
        receivedAt: number
        accountCount: number
        transactionCount: number
      }
      if (localSyncTarget) {
        const res = await localSyncTarget.ingestBankBatch(payload)
        if (res.status === 'conflict') {
          throw new Error('Batch ID conflict with existing records')
        }
        uploaded = {
          status: res.status,
          batchId: res.batchId,
          receivedAt: res.receivedAt,
          accountCount: res.accountCount,
          transactionCount: res.transactionCount,
        }
      } else {
        uploaded = await uploadRawIngestion({
          ingestUrl: ingestConfig!.url,
          token: ingestConfig!.token,
          payload,
          fetchFn,
        })
      }

      emit('completed', `Sync completed for ${provider}`)
      return {
        status: uploaded.status,
        provider,
        syncKind,
        startDate,
        batchId: uploaded.batchId,
        accountCount: uploaded.accountCount,
        transactionCount: uploaded.transactionCount,
        futureDebitCount,
        receivedAt: uploaded.receivedAt,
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
    startDate: Date
    futureMonthsToScrape?: number
    manualLogin: boolean
    credentials?: Record<string, string>
    emit: (stage: SyncProgressEvent['stage'], message: string) => void
  }): Promise<ScraperScrapingResult> {
    const {
      provider,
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
        const stored = await loadProviderCredentials(secretStore, provider)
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
        const userDataDir = await ensureProviderProfileDir(
          'hapoalim',
          profileBaseDir,
        )
        const creds = (credentialsCopy ?? {
          userCode: '',
          password: '',
        }) as unknown as ScraperCredentials

        const runHapoalimAttempt = async (showBrowser: boolean) => {
          const scraper = createHapoalimScraperFn({
            companyId: CompanyTypes.hapoalim,
            startDate,
            futureMonthsToScrape,
            combineInstallments: false,
            verbose: false,
            showBrowser,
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
        const settings: ScraperOptions = {
          companyId: provider as CompanyTypes,
          startDate,
          futureMonthsToScrape,
          combineInstallments: false,
          verbose: false,
          showBrowser: false,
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

  async function signInAndProvisionKey(
    signInOptions: SignInAndProvisionOptions,
  ): Promise<SignInAndProvisionResult> {
    const authRes = await signInCompanion({
      serverUrl: signInOptions.serverUrl,
      username: signInOptions.username,
      password: signInOptions.password,
      deviceLabel: signInOptions.deviceLabel,
      fetchFn,
    })

    const validatedIngestUrl = validateIngestEndpointUrl(authRes.ingestUrl)
    await saveIngestConfigToStore(secretStore, {
      token: authRes.apiKey,
      url: validatedIngestUrl.toString(),
    })

    return {
      keyPrefix: authRes.keyPrefix,
      householdId: authRes.householdId,
      ingestUrl: validatedIngestUrl.toString(),
    }
  }

  async function exchangeLinkCodeAndSave(
    exchangeOptions: ExchangeLinkCodeOptions,
  ): Promise<SignInAndProvisionResult> {
    const authRes = await exchangeCompanionLinkCode({
      siteUrl: exchangeOptions.siteUrl,
      code: exchangeOptions.code,
      deviceLabel: exchangeOptions.deviceLabel,
      fetchFn,
    })

    const validatedIngestUrl = validateIngestEndpointUrl(authRes.ingestUrl)
    await saveIngestConfigToStore(secretStore, {
      token: authRes.apiKey,
      url: validatedIngestUrl.toString(),
    })

    return {
      keyPrefix: authRes.keyPrefix,
      householdId: authRes.householdId,
      ingestUrl: validatedIngestUrl.toString(),
    }
  }

  async function testProviderCredentials(
    provider: RawIngestionProvider,
    credentials: Record<string, string>,
  ): Promise<{ ok: true; accountCount: number }> {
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
      ok: true,
      accountCount: result.accounts?.length ?? 0,
    }
  }

  return {
    listProviders,
    getConfigStatus,
    saveIngestConfig,
    signInAndProvisionKey,
    exchangeLinkCodeAndSave,
    deleteIngestConfig,
    saveProviderCredentials,
    testProviderCredentials,
    deleteProviderCredentials,
    getBrowserSessionStatus,
    resetBrowserSession,
    fetchSyncPlan,
    runSync,
  }
}
