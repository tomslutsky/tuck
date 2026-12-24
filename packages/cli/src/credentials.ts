import { SCRAPERS } from 'israeli-bank-scrapers'
import type { CompanyTypes, ScraperCredentials } from 'israeli-bank-scrapers'

// Provider-specific fields come from the installed scraper definitions.
const fields: Record<string, string> = {
  userCode: 'USER_CODE',
  username: 'USERNAME',
  password: 'PASSWORD',
  id: 'ID',
  num: 'NUM',
  card6Digits: 'CARD6DIGITS',
  nationalID: 'NATIONAL_ID',
  email: 'EMAIL',
  phoneNumber: 'PHONE_NUMBER',
  otpLongTermToken: 'OTP_LONG_TERM_TOKEN',
}

function envName(field: string) {
  if (!Object.hasOwn(fields, field))
    throw new Error('Unsupported credential field')
  return 'FAMFIN_CRED_' + fields[field]
}

export type PromptFn = (
  label: string,
  options: { secret: boolean },
) => Promise<string>

export async function promptTerminal(
  label: string,
  options: { secret: boolean },
): Promise<string> {
  const stdin = process.stdin
  const stderr = process.stderr
  if (!stdin.isTTY) {
    throw new Error(
      `Interactive input required for "${label}" but stdin is not a TTY`,
    )
  }

  return new Promise<string>((resolve, reject) => {
    let buffer = ''
    const previousRawMode = stdin.isRaw
    stderr.write(`${label}: `)
    stdin.setEncoding('utf8')
    if (options.secret && typeof stdin.setRawMode === 'function') {
      stdin.setRawMode(true)
    }
    stdin.resume()

    const cleanup = () => {
      stdin.off('data', onData)
      if (options.secret && typeof stdin.setRawMode === 'function') {
        stdin.setRawMode(Boolean(previousRawMode))
      }
      stdin.pause()
    }

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup()
          stderr.write('\n')
          reject(new Error('Prompt cancelled by user'))
          return
        }
        if (ch === '\r' || ch === '\n') {
          cleanup()
          if (options.secret) {
            stderr.write('\n')
          }
          resolve(buffer)
          return
        }
        if (ch === '\u007f' || ch === '\b') {
          buffer = buffer.slice(0, -1)
          continue
        }
        buffer += ch
      }
    }

    stdin.on('data', onData)
  })
}

export interface ResolvedCredentials {
  credentials: ScraperCredentials
  clear: () => void
}

export function getProviderCredentialEnvVars(
  provider: CompanyTypes,
): Array<string> {
  return SCRAPERS[provider].loginFields
    .filter((field) => field !== 'otpCodeRetriever')
    .map(envName)
}

export async function resolveProviderCredentials(options: {
  provider: CompanyTypes
  env: Record<string, string | undefined>
  isTTY: boolean
  prompt?: PromptFn
}): Promise<ResolvedCredentials> {
  const { provider, env, isTTY } = options
  const prompt = options.prompt ?? promptTerminal
  const record: Record<string, unknown> = {}
  const ask = async (field: string) => {
    if (!isTTY)
      throw new Error(
        'Missing bank credentials. Run interactively or check --list-providers.',
      )
    const value = await prompt(`${SCRAPERS[provider].name} ${field}`, {
      secret: true,
    })
    if (!value) throw new Error('A required bank credential was empty.')
    return value
  }

  // One Zero accepts either an existing token or an interactive OTP callback.
  const useToken =
    provider === 'oneZero' && Boolean(env.FAMFIN_CRED_OTP_LONG_TERM_TOKEN)
  for (const field of SCRAPERS[provider].loginFields) {
    if (useToken && (field === 'phoneNumber' || field === 'otpCodeRetriever'))
      continue
    if (!useToken && field === 'otpLongTermToken') continue
    if (field === 'otpCodeRetriever') {
      if (!isTTY)
        throw new Error(
          'One Zero requires an interactive OTP or a long-term token.',
        )
      record[field] = () => ask('one-time code')
    } else {
      record[field] = env[envName(field)] || (await ask(field))
    }
  }

  const clear = () => {
    for (const key of Object.keys(record)) {
      record[key] = ''
      delete record[key]
    }
  }

  return {
    credentials: record as unknown as ScraperCredentials,
    clear,
  }
}
