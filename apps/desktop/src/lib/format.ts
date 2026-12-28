import { CARD_PROVIDERS } from '@famfin/shared'
import type {
  RawIngestionProvider,
  RunSyncResult,
  SyncKind,
  SyncProgressEvent,
} from '@famfin/collector'

const PROVIDER_HEBREW_NAMES: Record<RawIngestionProvider, string> = {
  hapoalim: 'בנק הפועלים',
  leumi: 'בנק לאומי',
  discount: 'בנק דיסקונט',
  mizrahi: 'מזרחי טפחות',
  beinleumi: 'הבינלאומי',
  mercantile: 'בנק מרכנתיל',
  otsarHahayal: 'בנק אוצר החייל',
  massad: 'בנק מסד',
  yahav: 'בנק יהב',
  union: 'בנק אגוד',
  pagi: 'בנק פאג״י',
  oneZero: 'וואן זירו',
  isracard: 'ישראכרט',
  amex: 'אמריקן אקספרס',
  visaCal: 'כאל',
  max: 'מקס',
  behatsdaa: 'בהצדעה',
  beyahadBishvilha: 'ביחד בשבילך',
}

export function getProviderDisplayName(
  provider: RawIngestionProvider,
  fallbackName?: string,
) {
  return PROVIDER_HEBREW_NAMES[provider] ?? fallbackName ?? provider
}

const LOGIN_FIELD_META: Record<
  string,
  { label: string; secret?: boolean; placeholder?: string }
> = {
  userCode: { label: 'קוד משתמש' },
  username: { label: 'שם משתמש' },
  password: { label: 'סיסמה', secret: true },
  id: { label: 'תעודת זהות', placeholder: '9 ספרות' },
  nationalID: { label: 'תעודת זהות', placeholder: '9 ספרות' },
  num: { label: 'מספר מזהה או מספר כרטיס' },
  card6Digits: {
    label: '6 הספרות האחרונות של הכרטיס',
    placeholder: '123456',
  },
  email: { label: 'דוא״ל', placeholder: 'name@example.com' },
  phoneNumber: { label: 'מספר טלפון', placeholder: '050-0000000' },
  otpLongTermToken: { label: 'אסימון אימות ארוך טווח', secret: true },
}

export function getLoginFieldMeta(fieldKey: string) {
  return (
    LOGIN_FIELD_META[fieldKey] ?? {
      label: fieldKey,
      secret: fieldKey.toLowerCase().includes('pass'),
      placeholder: undefined,
    }
  )
}

type SyncStage = SyncProgressEvent['stage']

const STAGE_LABELS: Record<SyncStage, string> = {
  planning: 'מכין את טווח התאריכים',
  opening_browser: 'פותח חלון דפדפן מאובטח',
  logging_in: 'מתחבר לחשבון',
  waiting_for_sms: 'ממתין לקוד האימות',
  scraping: 'אוסף תנועות ויתרות',
  uploading: 'שולח את הנתונים ל־FamFin',
  completed: 'הסנכרון הושלם',
  failed: 'הסנכרון לא הושלם',
}

const STAGE_HINTS: Partial<Record<SyncStage, string>> = {
  opening_browser: 'חלון הבנק ייפתח בנפרד. אפשר להמשיך לעבוד בינתיים.',
  waiting_for_sms: 'הזינו את הקוד שקיבלתם ב־SMS בחלון הבנק שנפתח.',
  scraping: 'זה עשוי לקחת דקה או שתיים.',
}

const STAGE_PROGRESS: Record<SyncStage, number> = {
  planning: 8,
  opening_browser: 22,
  logging_in: 38,
  waiting_for_sms: 50,
  scraping: 68,
  uploading: 88,
  completed: 100,
  failed: 100,
}

export function getStageLabel(
  stage: SyncStage,
  options?: { fixture?: boolean },
) {
  if (options?.fixture && stage === 'scraping') return 'יוצר נתוני דמה'
  if (options?.fixture && stage === 'completed') return 'בדיקת הדמה הושלמה'
  return STAGE_LABELS[stage] ?? 'מסנכרן'
}

export function getStageHint(stage: SyncStage) {
  return STAGE_HINTS[stage]
}

export function getStageProgress(stage: SyncStage | null | undefined) {
  if (!stage) return 4
  return STAGE_PROGRESS[stage] ?? 4
}

export function getSyncKindLabel(kind: SyncKind) {
  switch (kind) {
    case 'backfill':
      return 'ייבוא היסטורי'
    case 'incremental':
      return 'סנכרון שוטף'
    case 'manual_import':
      return 'ייבוא ידני'
  }
}

export function getSyncResultHeadline(result: RunSyncResult) {
  const name = getProviderDisplayName(result.provider)
  switch (result.status) {
    case 'ingested':
      return `${name} סונכרן בהצלחה`
    case 'duplicate':
      return `${name} כבר מעודכן`
    case 'dry-run':
      return `בדיקת דמה עבור ${name} הושלמה`
  }
}

export function getSyncResultNote(result: RunSyncResult) {
  switch (result.status) {
    case 'ingested':
      return 'הנתונים נשמרו ב־FamFin.'
    case 'duplicate':
      return 'לא נמצאו נתונים חדשים מאז הסנכרון הקודם.'
    case 'dry-run':
      return 'אף נתון לא נשלח. זו הייתה בדיקה מקומית בלבד.'
  }
}

const numberFormatter = new Intl.NumberFormat('he-IL')

export function formatCount(value: number) {
  return numberFormatter.format(value)
}

const dateTimeFormatter = new Intl.DateTimeFormat('he-IL', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const dateFormatter = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const timeFormatter = new Intl.DateTimeFormat('he-IL', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

const relativeFormatter = new Intl.RelativeTimeFormat('he', {
  numeric: 'auto',
})

export function formatTimestamp(ts: number | null | undefined) {
  if (!ts) return 'עדיין לא סונכרן'
  return dateTimeFormatter.format(new Date(ts))
}

export function formatRelativeTime(
  ts: number | null | undefined,
  now: number = Date.now(),
) {
  if (!ts) return 'עדיין לא סונכרן'
  const diffSeconds = Math.round((ts - now) / 1000)
  const abs = Math.abs(diffSeconds)
  if (abs < 45) return 'הרגע'
  if (abs < 3600)
    return relativeFormatter.format(Math.round(diffSeconds / 60), 'minute')
  if (abs < 86_400)
    return relativeFormatter.format(Math.round(diffSeconds / 3600), 'hour')
  if (abs < 86_400 * 30)
    return relativeFormatter.format(Math.round(diffSeconds / 86_400), 'day')
  return dateFormatter.format(new Date(ts))
}

export function formatIsoDate(isoDate: string | null | undefined) {
  if (!isoDate) return '—'
  const parsed = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return dateFormatter.format(parsed)
}

export function formatCoverage(
  earliest: string | null | undefined,
  latest: string | null | undefined,
) {
  if (!earliest || !latest) return null
  return `${formatIsoDate(earliest)} – ${formatIsoDate(latest)}`
}

export function formatTime(ts: number) {
  return timeFormatter.format(new Date(ts))
}

export function getHostLabel(url: string | null | undefined) {
  if (!url) return null
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export function stripIpcErrorPrefix(raw: string) {
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

export function formatFriendlyError(err: unknown, fallback: string) {
  const raw =
    err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  const cleaned = stripIpcErrorPrefix(raw)
  if (!cleaned) return fallback

  if (/INVALID_PASSWORD/i.test(cleaned)) {
    return 'שם המשתמש או הסיסמה שגויים. בדקו את הפרטים ונסו שוב.'
  }
  if (/CHANGE_PASSWORD/i.test(cleaned)) {
    return 'הבנק דורש להחליף סיסמה. היכנסו לאתר הבנק להחלפת הסיסמה ולאחר מכן עדכנו אותה כאן.'
  }
  if (/ACCOUNT_BLOCKED/i.test(cleaned)) {
    return 'הגישה לחשבון חסומה זמנית באתר הבנק. בדקו באתר הבנק ונסו שוב.'
  }
  if (/TIMEOUT/i.test(cleaned)) {
    return 'החיבור לבנק לקח יותר מדי זמן. אם נפתח חלון אימות, ודאו שהשלמתם אותו ונסו שוב.'
  }
  if (/TWO_FACTOR|OTP|SMS/i.test(cleaned)) {
    return 'נדרש אימות דו־שלבי שלא הושלם. נסו שוב והזינו את הקוד בחלון הבנק.'
  }
  if (/Bank collection failed|GENERIC/i.test(cleaned)) {
    return 'ההתחברות לבנק לא הצליחה. בדקו ששם המשתמש והסיסמה נכונים ונסו שוב.'
  }
  if (/No credentials stored/i.test(cleaned)) {
    return 'לא נמצאו פרטי התחברות שמורים. הזינו ושמרו את הפרטים תחילה.'
  }
  if (/ECONNREFUSED|Failed to fetch|fetch failed|ENOTFOUND/i.test(cleaned)) {
    return 'לא ניתן ליצור קשר עם השרת. בדקו את החיבור לאינטרנט ונסו שוב.'
  }

  // If the error is already in Hebrew (e.g. from our own IPC handlers), show it cleanly.
  if (/[\u0590-\u05FF]/.test(cleaned)) {
    return cleaned
  }

  return fallback
}

const ALL_PROVIDER_LABELS: Record<string, string> = {
  ...PROVIDER_HEBREW_NAMES,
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
  return ALL_PROVIDER_LABELS[provider] ?? provider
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

const wholeAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const exactAmount = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

function formatMoney(
  amount: number | undefined,
  currency: string,
  formatter: Intl.NumberFormat,
) {
  if (amount === undefined || !Number.isFinite(amount)) return '—'
  const digits = formatter.format(Math.abs(amount))
  const sign = amount < 0 && digits !== '0' && digits !== '0.00' ? '-' : ''
  const symbol = CURRENCY_SYMBOLS[currency]
  return symbol ? `${sign}${symbol}${digits}` : `${sign}${digits} ${currency}`
}

export function formatWholeCurrency(
  amount: number | undefined,
  currency = 'ILS',
) {
  return formatMoney(amount, currency, wholeAmount)
}

export function formatCurrency(amount: number | undefined, currency = 'ILS') {
  return formatMoney(amount, currency, exactAmount)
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
    timeZone: 'Asia/Jerusalem',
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
