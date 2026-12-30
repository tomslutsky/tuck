import type { RecurringCadence } from '@famfin/backend'

export interface CancelGuide {
  serviceName: string
  cancelUrl?: string
  stepsHe: string
}

interface CancelDirectoryEntry extends CancelGuide {
  patterns: ReadonlyArray<RegExp>
}

const CANCEL_DIRECTORY: ReadonlyArray<CancelDirectoryEntry> = [
  // Global subscriptions
  {
    serviceName: 'Netflix',
    patterns: [/\bnetflix\b/i, /נטפליקס/],
    cancelUrl: 'https://www.netflix.com/cancelplan',
    stepsHe:
      'היכנסו לעמוד החשבון בנטפליקס ← ״ניהול מנוי״ ← ״ביטול מנוי״. הגישה נשארת פעילה עד סוף מחזור החיוב.',
  },
  {
    serviceName: 'Spotify',
    patterns: [/\bspotify\b/i, /ספוטיפיי/],
    cancelUrl: 'https://www.spotify.com/account/subscription/',
    stepsHe:
      'היכנסו לחשבון Spotify בדפדפן ← ״התוכנית שלך״ ← ״שינוי תוכנית״ ← ״ביטול Premium״.',
  },
  {
    serviceName: 'Apple / iCloud',
    patterns: [/\bapple\.com\/bill\b/i, /\bicloud\b/i, /\bapple\s+(one|music|tv|arcade)\b/i, /אפל\s*(מיוזיק|אייקלאוד)/],
    cancelUrl: 'https://apps.apple.com/account/subscriptions',
    stepsHe:
      'באייפון/מק: הגדרות ← השם שלכם ← ״מינויים״ ← בחרו את השירות ← ״ביטול מינוי״. ניתן גם דרך הקישור.',
  },
  {
    serviceName: 'Google / YouTube',
    patterns: [/\byoutube\b/i, /\bgoogle\s*(one|play|storage|workspace|cloud)\b/i, /גוגל\s*וואן/, /יוטיוב/],
    cancelUrl: 'https://payments.google.com/gp/w/home/subscriptionsandservices',
    stepsHe:
      'היכנסו ל־Google Payments ← ״מינויים ושירותים״ ← ״ניהול״ ליד השירות ← ״ביטול מינוי״.',
  },
  {
    serviceName: 'ChatGPT / OpenAI',
    patterns: [/\bopenai\b/i, /\bchatgpt\b/i],
    cancelUrl: 'https://chatgpt.com/#settings/Subscription',
    stepsHe:
      'ב־ChatGPT: הגדרות (Settings) ← Subscription ← Manage ← Cancel plan.',
  },
  {
    serviceName: 'Claude / Anthropic',
    patterns: [/\banthropic\b/i, /\bclaude\.ai\b/i, /\bclaude\s+pro\b/i],
    cancelUrl: 'https://claude.ai/settings/billing',
    stepsHe:
      'ב־Claude: Settings ← Billing ← Cancel subscription. הגישה נשארת עד סוף התקופה ששולמה.',
  },
  {
    serviceName: 'Amazon Prime',
    patterns: [/\bamazon\s*prime\b/i, /\bprime\s*video\b/i, /אמזון\s*פריים/],
    cancelUrl: 'https://www.amazon.com/mc/pipelines/cancellation',
    stepsHe:
      'היכנסו לחשבון Amazon ← Prime Membership ← Update, cancel and more ← End Membership.',
  },
  {
    serviceName: 'Disney+',
    patterns: [/\bdisney\s*\+?\b/i, /דיסני\s*פלוס/],
    cancelUrl: 'https://www.disneyplus.com/account/subscription',
    stepsHe:
      'היכנסו לחשבון Disney+ ← Subscription ← Cancel Subscription. אם נרשמתם דרך Apple/Google יש לבטל שם.',
  },
  {
    serviceName: 'Microsoft 365',
    patterns: [/\bmicrosoft\b/i, /\boffice\s*365\b/i, /\bxbox\b/i, /מיקרוסופט/],
    cancelUrl: 'https://account.microsoft.com/services/',
    stepsHe:
      'היכנסו לחשבון Microsoft ← ״שירותים ומינויים״ ← ״ניהול״ ← ״ביטול מינוי״.',
  },
  {
    serviceName: 'Adobe',
    patterns: [/\badobe\b/i, /אדובי/],
    cancelUrl: 'https://account.adobe.com/plans',
    stepsHe:
      'היכנסו ל־account.adobe.com ← Plans ← Manage plan ← Cancel your plan (שימו לב לעמלת ביטול בתוכנית שנתית).',
  },
  {
    serviceName: 'GitHub',
    patterns: [/\bgithub\b/i],
    cancelUrl: 'https://github.com/settings/billing/plans',
    stepsHe:
      'ב־GitHub: Settings ← Billing and plans ← Plans and usage ← Downgrade to Free או ביטול Copilot.',
  },
  {
    serviceName: 'Dropbox',
    patterns: [/\bdropbox\b/i],
    cancelUrl: 'https://www.dropbox.com/account/plan',
    stepsHe:
      'ב־Dropbox: הגדרות חשבון ← Plan ← Cancel plan (בתחתית העמוד).',
  },
  {
    serviceName: 'Zoom',
    patterns: [/\bzoom(\.us|\s+video|\s+communications)?\b/i],
    cancelUrl: 'https://zoom.us/billing',
    stepsHe:
      'היכנסו לפורטל Zoom ← Account Management ← Billing ← Current Plans ← Cancel Plan.',
  },
  {
    serviceName: 'LinkedIn',
    patterns: [/\blinkedin\b/i, /לינקדאין/],
    cancelUrl: 'https://www.linkedin.com/mypreferences/d/manage-subscription',
    stepsHe:
      'ב־LinkedIn: הגדרות ← Account preferences ← Subscriptions & payments ← Manage Premium account ← Cancel subscription.',
  },
  {
    serviceName: 'Canva',
    patterns: [/\bcanva\b/i, /קנבה/],
    cancelUrl: 'https://www.canva.com/settings/billing-and-plans',
    stepsHe:
      'ב־Canva: Settings ← Billing & plans ← לחצו על שלוש הנקודות ליד התוכנית ← Request cancellation.',
  },
  {
    serviceName: 'Duolingo',
    patterns: [/\bduolingo\b/i, /דואולינגו/],
    cancelUrl: 'https://www.duolingo.com/settings/plus',
    stepsHe:
      'ב־Duolingo: הגדרות ← Manage Subscription ← Cancel Subscription (או דרך חנות האפליקציות אם נרשמתם במובייל).',
  },

  // Israeli providers & subscriptions
  {
    serviceName: 'פרטנר (Partner)',
    patterns: [/\bpartner\b/i, /פרטנר/],
    cancelUrl: 'https://www.partner.co.il/disconnect',
    stepsHe:
      'ניתן לשלוח בקשת ניתוק מקוונת בטופס הניתוק של פרטנר (לפי חוק הגנת הצרכן הניתוק מתבצע תוך 3 ימי עסקים).',
  },
  {
    serviceName: 'סלקום (Cellcom)',
    patterns: [/\bcellcom\b/i, /סלקום/],
    cancelUrl: 'https://www.cellcom.co.il/production/Private/disconnect/',
    stepsHe:
      'מלאו את טופס הניתוק המקוון באתר סלקום או שלחו בקשה בכתב לכתובת השירות. שמרו את אישור הפנייה.',
  },
  {
    serviceName: 'הוט (HOT)',
    patterns: [/\bhot\s*(mobile|telecom|net|tv)?\b/i, /הוט\s*(מובייל|נט|טלקום|תקשורת)?/],
    cancelUrl: 'https://www.hot.net.il/heb/customerservice/disconnection/',
    stepsHe:
      'מלאו את טופס בקשת הניתוק באתר HOT (לפי סעיף 13ד לחוק הגנת הצרכן — ניתוק תוך 3 ימי עסקים מיום קבלת ההודעה).',
  },
  {
    serviceName: 'yes',
    patterns: [/\byes\b/i, /יס\s*טלוויזיה/, /ד\.ב\.ס\.?\s*שירותי\s*לווין/],
    cancelUrl: 'https://www.yes.co.il/disconnect',
    stepsHe:
      'הגישו בקשת ניתוק מקוונת באתר yes. תקבלו אישור פנייה והניתוק יבוצע תוך 3 ימי עסקים.',
  },
  {
    serviceName: 'STINGTV',
    patterns: [/\bsting\s*tv\b/i, /סטינג\s*טיוי/, /סטינג/],
    cancelUrl: 'https://www.stingtv.co.il/my-account/',
    stepsHe:
      'היכנסו לאזור האישי ב־STINGTV ← ״ניהול חבילות״ ← ביטול חבילה או בקשת ניתוק מלאה.',
  },
  {
    serviceName: 'בזק (Bezeq)',
    patterns: [/\bbezeq\b/i, /בזק/],
    cancelUrl: 'https://my.bezeq.co.il/disconnect',
    stepsHe:
      'הגישו בקשת ניתוק באתר בזק (ללא צורך בשיחת שימור). החיוב נפסק תוך 3 ימי עסקים.',
  },
  {
    serviceName: 'פלאפון (Pelephone)',
    patterns: [/\bpelephone\b/i, /פלאפון/],
    cancelUrl: 'https://www.pelephone.co.il/digitalsite/heb/support/disconnect/',
    stepsHe:
      'מלאו את טופס הניתוק המקוון באתר פלאפון או העבירו את הקו למפעיל אחר (ניוד מנתק אוטומטית).',
  },
  {
    serviceName: 'רמי לוי תקשורת',
    patterns: [/\brami\s*levy\b/i, /רמי\s*לוי\s*תקשורת/],
    cancelUrl: 'https://mobile.rami-levy.co.il/disconnect',
    stepsHe:
      'שלחו בקשת ניתוק מקוונת באתר רמי לוי תקשורת או בדוא״ל לשירות הלקוחות עם מספר ת״ז ו־4 ספרות אחרונות של הכרטיס.',
  },
  {
    serviceName: 'גולן טלקום (Golan Telecom)',
    patterns: [/\bgolan\s*telecom\b/i, /גולן\s*טלקום/],
    cancelUrl: 'https://www.golantelecom.co.il/web/disconnect.php',
    stepsHe:
      'היכנסו לאזור האישי או לטופס הניתוק של גולן טלקום ובחרו בניתוק הקו.',
  },
  {
    serviceName: 'WeCom',
    patterns: [/\bwecom\b/i, /\bwe4g\b/i, /וויקום/],
    cancelUrl: 'https://www.wecom.co.il/disconnect/',
    stepsHe:
      'מלאו את טופס הניתוק המקוון באתר WeCom (ניתוק תוך 3 ימי עסקים).',
  },
  {
    serviceName: 'FreeTV',
    patterns: [/\bfreetv\b/i, /פרי\s*טיוי/],
    cancelUrl: 'https://freetv.tv/account',
    stepsHe:
      'היכנסו לאזור האישי באתר FreeTV ← ״המנוי שלי״ ← ״ביטול מנוי״.',
  },
  {
    serviceName: 'Wolt+',
    patterns: [/\bwolt\s*\+/i, /וולט\s*פלוס/],
    cancelUrl: 'https://wolt.com/he/me/wolt-plus',
    stepsHe:
      'באפליקציית Wolt או באתר: פרופיל ← Wolt+ ← ״ניהול מנוי״ ← ״ביטול מנוי״.',
  },
  {
    serviceName: 'תן ביס (10bis)',
    patterns: [/\b10bis\b/i, /תן\s*ביס/],
    cancelUrl: 'https://www.10bis.co.il/',
    stepsHe:
      'היכנסו לאזור האישי ב־10bis ← הגדרות חשבון או פנו לשירות הלקוחות בצ׳אט לביטול המנוי/החיוב הקבוע.',
  },
  {
    serviceName: 'NEXT TV',
    patterns: [/\bnext\s*tv\b/i, /נקסט\s*טיוי/],
    cancelUrl: 'https://www.nexttv.co.il/account',
    stepsHe:
      'היכנסו לאזור האישי ב־NEXT TV ← ״החשבון שלי״ ← ״ביטול מנוי״.',
  },
]

export function findCancelGuide(merchantName: string): CancelGuide | null {
  const normalized = merchantName.trim()
  if (!normalized) return null

  for (const entry of CANCEL_DIRECTORY) {
    if (entry.patterns.some((pattern) => pattern.test(normalized))) {
      return {
        serviceName: entry.serviceName,
        cancelUrl: entry.cancelUrl,
        stepsHe: entry.stepsHe,
      }
    }
  }

  return null
}

function cadenceLabelHe(cadence: RecurringCadence) {
  switch (cadence) {
    case 'monthly':
      return 'בחודש'
    case 'bimonthly':
      return 'מדי חודשיים'
    case 'annual':
      return 'בשנה'
  }
}

export function buildCancelAssistantPrompt(item: {
  displayName: string
  latestAmountIls: number
  cadence: RecurringCadence
}) {
  const amount = Math.round(item.latestAmountIls).toLocaleString('he-IL')
  const period = cadenceLabelHe(item.cadence)
  return `עזור לי לנסח הודעת ביטול קצרה ורשמית ל־${item.displayName} (חיוב של ₪${amount} ${period}) כולל ציון זכויות לפי סעיף 13ד לחוק הגנת הצרכן, וציין אילו פרטים כדאי להשלים לפני השליחה.`
}

export function buildStandardCancelTemplate(item: {
  displayName: string
  latestAmountIls: number
  cadence: RecurringCadence
}) {
  const amount = Math.round(item.latestAmountIls).toLocaleString('he-IL')
  const period = cadenceLabelHe(item.cadence)
  const today = new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date())

  return [
    `לכבוד: שירות הלקוחות של ${item.displayName}`,
    `תאריך: ${today}`,
    'הנדון: הודעת ביטול עסקה מתמשכת לפי סעיף 13ד לחוק הגנת הצרכן',
    '',
    'שלום רב,',
    '',
    `אבקש להפסיק לאלתר את ההתקשרות והחיוב הקבוע שלי אצלכם (חיוב אחרון על סך ₪${amount} ${period}) ולבטל כל חיוב עתידי.`,
    '',
    'פרטי זיהוי:',
    '• שם מלא: [להשלים]',
    '• מספר ת״ז: [להשלים]',
    '• 4 ספרות אחרונות של אמצעי התשלום: [להשלים]',
    '• טלפון / דוא״ל לחזרה: [להשלים]',
    '',
    'בהתאם לסעיף 13ד לחוק הגנת הצרכן, התשמ״א-1981, אבקש כי הביטול ייכנס לתוקף בתוך 3 ימי עסקים ממועד קבלת הודעה זו, וכי יישלח אליי אישור בכתב על מועד הפסקת השירות והחיוב.',
    '',
    'בברכה,',
    '[שם מלא]',
  ].join('\n')
}
