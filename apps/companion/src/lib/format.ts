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
): string {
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
): string {
  if (options?.fixture && stage === 'scraping') return 'יוצר נתוני דמה'
  if (options?.fixture && stage === 'completed') return 'בדיקת הדמה הושלמה'
  return STAGE_LABELS[stage] ?? 'מסנכרן'
}

export function getStageHint(stage: SyncStage): string | undefined {
  return STAGE_HINTS[stage]
}

export function getStageProgress(stage: SyncStage | null | undefined): number {
  if (!stage) return 4
  return STAGE_PROGRESS[stage] ?? 4
}

export function getSyncKindLabel(kind: SyncKind): string {
  switch (kind) {
    case 'backfill':
      return 'ייבוא היסטורי'
    case 'incremental':
      return 'סנכרון שוטף'
    case 'manual_import':
      return 'ייבוא ידני'
  }
}

export function getSyncResultHeadline(result: RunSyncResult): string {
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

export function getSyncResultNote(result: RunSyncResult): string {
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

export function formatCount(value: number): string {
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

export function formatTimestamp(ts: number | null | undefined): string {
  if (!ts) return 'עדיין לא סונכרן'
  return dateTimeFormatter.format(new Date(ts))
}

export function formatRelativeTime(
  ts: number | null | undefined,
  now: number = Date.now(),
): string {
  if (!ts) return 'עדיין לא סונכרן'
  const diffSeconds = Math.round((ts - now) / 1000)
  const abs = Math.abs(diffSeconds)
  if (abs < 45) return 'הרגע'
  if (abs < 3600) return relativeFormatter.format(Math.round(diffSeconds / 60), 'minute')
  if (abs < 86_400) return relativeFormatter.format(Math.round(diffSeconds / 3600), 'hour')
  if (abs < 86_400 * 30) return relativeFormatter.format(Math.round(diffSeconds / 86_400), 'day')
  return dateFormatter.format(new Date(ts))
}

export function formatIsoDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const parsed = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return dateFormatter.format(parsed)
}

export function formatCoverage(
  earliest: string | null | undefined,
  latest: string | null | undefined,
): string | null {
  if (!earliest || !latest) return null
  return `${formatIsoDate(earliest)} – ${formatIsoDate(latest)}`
}

export function formatTime(ts: number): string {
  return timeFormatter.format(new Date(ts))
}

export function getHostLabel(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export function stripIpcErrorPrefix(raw: string): string {
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}

export function formatFriendlyError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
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
