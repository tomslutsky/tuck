import { createRequire } from 'node:module'
import path from 'node:path'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { ScraperErrorTypes } from 'israeli-bank-scrapers/lib/scrapers/errors.js'
import type HapoalimModule from 'israeli-bank-scrapers/lib/scrapers/hapoalim.js'
import type {
  ScraperCredentials,
  ScraperLoginResult,
  ScraperOptions,
} from 'israeli-bank-scrapers'

const require = createRequire(import.meta.url)

// The provider is a CommonJS default export. Keep the library's browser
// lifecycle and collection logic, adding persistent profile support and
// smart/manual sign-in. Support both NodeNext and Bundler moduleResolution.
type HapoalimCtor = typeof HapoalimModule extends { default: infer C }
  ? C
  : typeof HapoalimModule

const Hapoalim = (
  require('israeli-bank-scrapers/lib/scrapers/hapoalim.js') as {
    default: HapoalimCtor
  }
).default

const { clickButton, waitUntilElementFound } = require(
  'israeli-bank-scrapers/lib/helpers/elements-interactions.js',
) as {
  clickButton: (page: unknown, selector: string) => Promise<void>
  waitUntilElementFound: (
    page: unknown,
    selector: string,
    onlyVisible?: boolean,
    timeout?: number,
  ) => Promise<void>
}

// The waitForFunction / evaluate callback runs in the browser, outside Node.
declare const location: URL

export type PersistentHapoalimOptions = ScraperOptions & {
  userDataDir?: string
  manualLogin?: boolean
  loginTimeoutMs?: number
  smsNoticeDelayMs?: number
  onWaitingForSms?: () => void
}

function withUserDataDirArgs(
  existingArgs: Array<string> | undefined,
  userDataDir: string | undefined,
): Array<string> | undefined {
  if (!userDataDir) return existingArgs
  const resolved = path.resolve(userDataDir)
  const filtered = (existingArgs ?? []).filter(
    (arg) => !arg.startsWith('--user-data-dir'),
  )
  return [...filtered, `--user-data-dir=${resolved}`]
}

function matchesHomepage(allowed: Array<string>): boolean {
  const { origin, pathname } = location
  return allowed.includes(origin + pathname.replace(/\/$/, ''))
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError'
}

export class PersistentHapoalim extends Hapoalim {
  private readonly manualLogin: boolean
  private readonly loginTimeoutMs: number
  private readonly smsNoticeDelayMs: number
  private readonly onWaitingForSms?: () => void

  constructor(options: PersistentHapoalimOptions) {
    const {
      userDataDir,
      manualLogin = false,
      loginTimeoutMs = 180_000,
      smsNoticeDelayMs = 5_000,
      onWaitingForSms,
      ...scraperOptions
    } = options

    const existingArgs =
      'args' in scraperOptions ? scraperOptions.args : undefined
    const showBrowser =
      'showBrowser' in scraperOptions && scraperOptions.showBrowser !== undefined
        ? scraperOptions.showBrowser
        : true

    const mergedOptions: ScraperOptions = {
      ...scraperOptions,
      args: withUserDataDirArgs(existingArgs, userDataDir),
      showBrowser,
      verbose: false,
      includeRawTransaction: false,
      storeFailureScreenShotPath: undefined,
    }

    super(mergedOptions)
    this.manualLogin = manualLogin
    this.loginTimeoutMs = loginTimeoutMs
    this.smsNoticeDelayMs = smsNoticeDelayMs
    this.onWaitingForSms = onWaitingForSms
  }

  private async isCurrentlyOnHomepage(homepages: Array<string>): Promise<boolean> {
    if (typeof this.page?.evaluate !== 'function') {
      return false
    }
    try {
      return Boolean(await this.page.evaluate(matchesHomepage, homepages))
    } catch {
      return false
    }
  }

  private async waitForHomepage(
    homepages: Array<string>,
    timeoutMs: number,
  ): Promise<boolean> {
    try {
      await this.page.waitForFunction(
        matchesHomepage,
        { timeout: timeoutMs, polling: 500 },
        homepages,
      )
      return true
    } catch (error) {
      if (isTimeoutError(error)) {
        return false
      }
      throw error
    }
  }

  override async login(
    credentials?: ScraperCredentials,
  ): Promise<ScraperLoginResult> {
    const rawCreds = credentials as
      | { userCode?: string; password?: string }
      | undefined
    const safeCreds = {
      userCode: typeof rawCreds?.userCode === 'string' ? rawCreds.userCode : '',
      password: typeof rawCreds?.password === 'string' ? rawCreds.password : '',
    }
    const { loginUrl, fields, submitButtonSelector, possibleResults } =
      this.getLoginOptions(safeCreds)

    const homepages = (possibleResults.SUCCESS ?? []).filter(
      (url): url is string => typeof url === 'string',
    )
    if (!homepages.length) {
      throw new Error('Unknown bank sign-in flow')
    }

    await this.navigateTo(loginUrl, 'domcontentloaded')

    const useManualFlow =
      this.manualLogin || !safeCreds.userCode || !safeCreds.password

    if (useManualFlow) {
      this.emitProgress(ScraperProgressTypes.LoggingIn)
      const reached = await this.waitForHomepage(homepages, this.loginTimeoutMs)
      if (!reached) {
        return {
          success: false,
          errorType: ScraperErrorTypes.Timeout,
          errorMessage: 'Bank homepage was not reached',
        }
      }
      this.emitProgress(ScraperProgressTypes.LoginSuccess)
      return { success: true }
    }

    // Smart login with persistent profile:
    // 1. If already authenticated on a homepage, succeed immediately.
    if (await this.isCurrentlyOnHomepage(homepages)) {
      this.emitProgress(ScraperProgressTypes.LoginSuccess)
      return { success: true }
    }

    // 2. Wait for login form, fill credentials, and submit.
    if (typeof submitButtonSelector === 'string') {
      await waitUntilElementFound(this.page, submitButtonSelector)
    }

    // Re-check in case the page redirected to homepage while waiting.
    if (await this.isCurrentlyOnHomepage(homepages)) {
      this.emitProgress(ScraperProgressTypes.LoginSuccess)
      return { success: true }
    }

    await this.fillInputs(this.page, fields)
    await clickButton(this.page, submitButtonSelector)
    this.emitProgress(ScraperProgressTypes.LoggingIn)

    // 3. Wait briefly for direct redirect (trusted device), then notify if
    //    interactive SMS verification is needed in the visible browser window.
    const initialWait = Math.min(this.smsNoticeDelayMs, this.loginTimeoutMs)
    const reachedImmediately = await this.waitForHomepage(homepages, initialWait)
    if (reachedImmediately) {
      this.emitProgress(ScraperProgressTypes.LoginSuccess)
      return { success: true }
    }

    const remainingTimeout = Math.max(0, this.loginTimeoutMs - initialWait)
    if (remainingTimeout > 0) {
      this.onWaitingForSms?.()
      const reachedAfterSms = await this.waitForHomepage(
        homepages,
        remainingTimeout,
      )
      if (reachedAfterSms) {
        this.emitProgress(ScraperProgressTypes.LoginSuccess)
        return { success: true }
      }
    }

    return {
      success: false,
      errorType: ScraperErrorTypes.Timeout,
      errorMessage: 'Bank homepage was not reached',
    }
  }
}

export class ManualHapoalim extends PersistentHapoalim {
  constructor(options: PersistentHapoalimOptions) {
    super({ ...options, manualLogin: true })
  }
}
