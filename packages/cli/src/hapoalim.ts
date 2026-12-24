import { createRequire } from 'node:module'
import { ScraperProgressTypes } from 'israeli-bank-scrapers/lib/definitions.js'
import { ScraperErrorTypes } from 'israeli-bank-scrapers/lib/scrapers/errors.js'
import type HapoalimModule from 'israeli-bank-scrapers/lib/scrapers/hapoalim.js'
import type { ScraperLoginResult } from 'israeli-bank-scrapers'

// The provider is a CommonJS default export. Keep the library's browser
// lifecycle and collection logic, replacing only its automatic sign-in.
const { default: Hapoalim } = createRequire(import.meta.url)(
  'israeli-bank-scrapers/lib/scrapers/hapoalim.js',
) as typeof HapoalimModule

// The waitForFunction callback runs in the browser, outside Node.
declare const location: URL

export class ManualHapoalim extends Hapoalim {
  override async login(): Promise<ScraperLoginResult> {
    const { loginUrl, possibleResults } = this.getLoginOptions({
      userCode: '',
      password: '',
    })
    const homepages = (possibleResults.SUCCESS ?? []).filter(
      (url): url is string => typeof url === 'string',
    )
    if (!homepages.length) throw new Error('Unknown bank sign-in flow')
    await this.navigateTo(loginUrl, 'domcontentloaded')
    this.emitProgress(ScraperProgressTypes.LoggingIn)

    // Only the user interacts with the bank's login and verification forms.
    // Wait through intermediate redirects and never print the current URL.
    try {
      await this.page.waitForFunction(
        (allowed) => {
          const { origin, pathname } = location
          return allowed.includes(origin + pathname.replace(/\/$/, ''))
        },
        { timeout: 180_000, polling: 500 },
        homepages,
      )
    } catch (error) {
      if (!(error instanceof Error && error.name === 'TimeoutError'))
        throw error
      return {
        success: false,
        errorType: ScraperErrorTypes.Timeout,
        errorMessage: 'Bank homepage was not reached',
      }
    }
    this.emitProgress(ScraperProgressTypes.LoginSuccess)
    return { success: true }
  }
}
