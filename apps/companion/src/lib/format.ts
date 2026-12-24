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
  oneZero: 'בנק ONE ZERO',
  isracard: 'ישראכרט',
  amex: 'אמריקן אקספרס',
  visaCal: 'כאל (Visa CAL)',
  max: 'מקס (Max)',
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
  userCode: { label: 'קוד משתמש', placeholder: 'הזינו קוד משתמש' },
  username: { label: 'שם משתמש', placeholder: 'הזינו שם משתמש' },
  password: { label: 'סיסמה', secret: true, placeholder: '••••••••' },
  id: { label: 'תעודת זהות', placeholder: '9 ספרות' },
  nationalID: { label: 'תעודת זהות', placeholder: '9 ספרות' },
  num: { label: 'קוד מזהה / מספר כרטיס', placeholder: 'הזינו מספר מזהה' },
  card6Digits: {
    label: '6 ספרות אחרונות של הכרטיס',
    placeholder: '123456',
  },
  email: { label: 'דוא״ל', placeholder: 'name@example.com' },
  phoneNumber: { label: 'מספר טלפון', placeholder: '050-0000000' },
  otpLongTermToken: {
    label: 'אסימון אימות ארוך טווח',
    secret: true,
    placeholder: 'הזינו אסימון',
  },
}

export function getLoginFieldMeta(fieldKey: string) {
  return (
    LOGIN_FIELD_META[fieldKey] ?? {
      label: fieldKey,
      secret: fieldKey.toLowerCase().includes('pass'),
      placeholder: fieldKey,
    }
  )
}

const STAGE_LABELS: Record<SyncProgressEvent['stage'], string> = {
  planning: 'תכנון טווח סנכרון',
  opening_browser: 'פתיחת דפדפן מקומי',
  logging_in: 'התחברות לחשבון',
  waiting_for_sms: 'ממתין לאימות SMS / כניסה בדפדפן',
  scraping: 'איסוף תנועות ויתרות',
  uploading: 'העלאה מוצפנת ל־FamFin',
  completed: 'הסנכרון הושלם',
  failed: 'הסנכרון נכשל',
}

export function getStageLabel(stage: SyncProgressEvent['stage']): string {
  return STAGE_LABELS[stage] ?? stage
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

export function getSyncResultStatusLabel(
  status: RunSyncResult['status'],
): string {
  switch (status) {
    case 'ingested':
      return 'נקלט ב־FamFin'
    case 'duplicate':
      return 'כבר נקלט (כפילות)'
    case 'dry-run':
      return 'בדיקת דמה (ללא העלאה)'
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat('he-IL', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const dateFormatter = new Intl.DateTimeFormat('he-IL', {
  dateStyle: 'medium',
})

const timeFormatter = new Intl.DateTimeFormat('he-IL', {
  timeStyle: 'medium',
})

export function formatTimestamp(ts: number | null | undefined): string {
  if (!ts) return 'טרם בוצע סנכרון'
  return dateTimeFormatter.format(new Date(ts))
}

export function formatIsoDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const parsed = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return isoDate
  return dateFormatter.format(parsed)
}

export function formatTime(ts: number): string {
  return timeFormatter.format(new Date(ts))
}
