import { CARD_PROVIDERS } from '@famfin/shared'

const PROVIDER_LABELS: Record<string, string> = {
  hapoalim: 'בנק הפועלים',
  leumi: 'בנק לאומי',
  discount: 'בנק דיסקונט',
  mizrahi: 'מזרחי טפחות',
  beinleumi: 'הבינלאומי',
  max: 'מקס',
  isracard: 'ישראכרט',
  visaCal: 'כאל',
  amex: 'אמריקן אקספרס',
  oneZero: 'וואן זירו',
  ibkr: 'Interactive Brokers',
  schwab: 'Charles Schwab',
  trustee: 'נאמן (סעיף 102)',
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  ILS: '₪',
  USD: '$',
  EUR: '€',
  GBP: '£',
}

export function isCardProvider(provider: string) {
  return CARD_PROVIDERS.has(provider)
}

export function formatProvider(provider: string) {
  return PROVIDER_LABELS[provider] ?? provider
}

export function formatAccountShort(accountNumber: string) {
  if (accountNumber.length <= 6) return accountNumber
  return `···${accountNumber.slice(-4)}`
}

export function formatShares(shares: number | undefined) {
  if (shares === undefined) return '—'
  return new Intl.NumberFormat('he-IL', {
    maximumFractionDigits: 4,
  }).format(shares)
}

export function formatRate(rate: number | undefined) {
  if (rate === undefined) return '—'
  return new Intl.NumberFormat('he-IL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(rate)
}

export function formatCurrency(amount: number | undefined, currency = 'ILS') {
  if (amount === undefined) return '—'
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs)
  const symbol = CURRENCY_SYMBOLS[currency]
  if (symbol) {
    return `${sign}${symbol}${formattedNumber}`
  }
  return `${sign}${formattedNumber} ${currency}`
}

export function formatSignedCurrency(
  amount: number | undefined,
  currency = 'ILS',
) {
  if (amount === undefined) return '—'
  const formatted = formatCurrency(amount, currency)
  if (amount > 0) {
    return `+${formatted}`
  }
  return formatted
}

export function formatShortDate(iso: string | undefined) {
  if (!iso) return '—'
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso)
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  }).format(date)
}

export function formatPercent(value: number | undefined, digits = 1) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: 'exceptZero',
  }).format(value)
}

export function todayIso() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const relativeFormatter = new Intl.RelativeTimeFormat('he', {
  numeric: 'auto',
})

export function formatRelativeTime(ms: number, now = Date.now()) {
  const diffSeconds = Math.round((ms - now) / 1000)
  const abs = Math.abs(diffSeconds)
  if (abs < 60) return 'ממש עכשיו'
  if (abs < 3600) {
    return relativeFormatter.format(Math.round(diffSeconds / 60), 'minute')
  }
  if (abs < 86400) {
    return relativeFormatter.format(Math.round(diffSeconds / 3600), 'hour')
  }
  if (abs < 86400 * 30) {
    return relativeFormatter.format(Math.round(diffSeconds / 86400), 'day')
  }
  return formatTimestamp(ms)
}

export function formatTimestamp(ms: number) {
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}
