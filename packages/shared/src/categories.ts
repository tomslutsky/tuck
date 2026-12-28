export const CANONICAL_CATEGORIES = [
  { id: 'housing', label: 'דיור וארנונה', isTransfer: false },
  { id: 'groceries', label: 'מזון וסופר', isTransfer: false },
  { id: 'dining', label: 'מסעדות וקפה', isTransfer: false },
  { id: 'transport', label: 'תחבורה ורכב', isTransfer: false },
  { id: 'child', label: 'ילדים וחינוך', isTransfer: false },
  { id: 'health', label: 'בריאות וביטוח', isTransfer: false },
  { id: 'utilities', label: 'חשבונות ותקשורת', isTransfer: false },
  { id: 'shopping', label: 'קניות ובית', isTransfer: false },
  { id: 'leisure', label: 'פנאי וחופשות', isTransfer: false },
  { id: 'subscriptions', label: 'מנויים ודיגיטל', isTransfer: false },
  { id: 'income', label: 'הכנסות ומשכורת', isTransfer: false },
  { id: 'savings', label: 'חיסכון והשקעות', isTransfer: true },
  { id: 'transfer', label: 'העברות וסליקת אשראי', isTransfer: true },
  { id: 'other', label: 'אחר', isTransfer: false },
] as const

export type CanonicalCategoryId = (typeof CANONICAL_CATEGORIES)[number]['id']
export type CanonicalCategoryLabel =
  (typeof CANONICAL_CATEGORIES)[number]['label']

export const CATEGORY_LABELS: ReadonlyArray<string> = CANONICAL_CATEGORIES.map(
  (c) => c.label,
)

export type AutoCategorySource = 'rule' | 'heuristic' | 'provider'

export interface AutoClassificationResult {
  category: string
  source: AutoCategorySource
  excluded: boolean
}

const BANK_ACCOUNT_PROVIDERS = new Set<string>([
  'hapoalim',
  'leumi',
  'discount',
  'mizrahi',
  'beinleumi',
  'otsarHahayal',
  'mercantile',
  'massad',
  'yahav',
  'oneZero',
  'pagi',
  'union',
])

const GENERIC_TRANSFER_DESCRIPTIONS: ReadonlyArray<RegExp> = [
  /^העב'?\s*לאחר/i,
  /^העברה\s*מיידית/i,
  /^העברת\s*זה"?ב/i,
  /^הוראת[\s-]*קבע/i,
  /^bit\b|^ביט\b/i,
  /^paybox\b|^פייבוקס\b/i,
  /^זיכוי$/i,
]

function normalizeKeyFragment(raw: string) {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[0-9]{4,}/g, ' ')
    .replace(/[*#"'"`.,:/\\()[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractCounterpartyFromMemo(memo: string) {
  // Israeli bank memos typically look like:
  // "לטובת: <name>. עבור: <reason>." or "המבצע: <name>. עבור: <reason>."
  const partyMatch = /(?:לטובת|המבצע)\s*:\s*([^.\n]+?)(?:\s+עבור\s*:|$)/i.exec(
    memo,
  )
  if (partyMatch?.[1]) {
    const cleaned = normalizeKeyFragment(partyMatch[1])
    if (cleaned) return cleaned
  }
  const transferToMatch = /העברה\s*ל([^.\n]+)/i.exec(memo)
  if (transferToMatch?.[1]) {
    const cleaned = normalizeKeyFragment(transferToMatch[1])
    if (cleaned) return cleaned
  }
  return ''
}

/**
 * Normalizes a transaction description (and counterparty from memo for generic
 * bank/Bit/Paybox transfers) into a stable merchant key for matching
 * "apply to similar" household rules across syncs.
 */
export function normalizeMerchantKey(
  description: string,
  memo?: string | null,
) {
  const base = normalizeKeyFragment(description)
  if (!base) return ''

  if (
    memo?.trim() &&
    GENERIC_TRANSFER_DESCRIPTIONS.some((re) => re.test(description.trim()))
  ) {
    const counterparty = extractCounterpartyFromMemo(memo)
    if (counterparty) {
      return `${base} | ${counterparty}`.slice(0, 120)
    }
  }

  return base.slice(0, 120)
}

const CARD_SETTLEMENT_PATTERNS: ReadonlyArray<RegExp> = [
  /ישראכרט|isracard/i,
  /מקס\s*איט|max\s*it|לאומי\s*קארד|leumi\s*card/i,
  /(?:^|[\s\-–—/()])כאל(?:$|[\s\-–—/()])|ויזה\s*כאל|כרטיסי\s*אשראי\s*ל|visa\s*cal|\bcal\b/i,
  /אמריקן\s*אקספרס|american\s*express|\bamex\b/i,
  /דיינרס|diners/i,
  /חיוב\s*כרטיס\s*אשראי|חיוב\s*אשראי/i,
]

const HEURISTIC_RULES: ReadonlyArray<{
  pattern: RegExp
  category: CanonicalCategoryLabel
  excluded?: boolean
}> = [
  // Income
  { pattern: /משכורת|שכר\s*עבודה|salary|payroll/i, category: 'הכנסות ומשכורת' },
  {
    pattern: /ב[יו]?טוח\s*לאומי|קצבת\s*ילדים|מענק\s*ללקוח|cashback/i,
    category: 'הכנסות ומשכורת',
  },

  // Transfers & internal movements
  {
    pattern:
      /העברה\s*בין\s*חשבונות|העברה\s*עצמית|ביט\s*העברה|withdrawal\s*to\s*bank\s*account|העברת\s*חיובים\s*לכרטיס|כרטיס\s*תחליפי|העברת\s*יתרה\s*לכרטיס|זכוי\s*מת\.?\s*חסכון/i,
    category: 'העברות וסליקת אשראי',
    excluded: true,
  },

  // Savings & investments
  {
    pattern:
      /הפקדה\s*לפקדון|פיקדון|קרן\s*השתלמות|קופת\s*גמל|אינטראקטיב|ibkr|מיטב\s*דש|אלטשולר|מגדל\s*שוקי|פסגות|הראל\s*פנסיה/i,
    category: 'חיסכון והשקעות',
    excluded: true,
  },

  // Housing & municipal tax
  {
    pattern: /שכר\s*דירה|שכירות|ועד\s*בית|משכנתא|ארנונה|עיריית\s+/i,
    category: 'דיור וארנונה',
  },

  // Utilities & telecom
  {
    pattern:
      /חברת\s*החשמל|מי\s*אביבים|תאגיד\s*מים|פזגז|אמישראגז|סופרגז|בזק|פרטנר|סלקום|פלאפון|הוט\s*מובייל|הוט\s*טלקום|גולן\s*טלקום|yes\b/i,
    category: 'חשבונות ותקשורת',
  },

  // Dining & coffee (checked before shopping so e.g. "רולדין איקאה" stays dining)
  {
    pattern:
      /wolt|וולט|תן\s*ביס|10bis|ארומה|aroma|קפה\s*קפה|לנדוור|קופיקס|רולדין|קונדיטור|מקדונלד|פיצה|pizza|coffee|סושי|מסעדת|בית\s*קפה|בורגר|שווארמה|פלאפל/i,
    category: 'מסעדות וקפה',
  },

  // Groceries
  {
    pattern:
      /שופרסל|רמי\s*לוי|יוחננוף|ויקטורי|אושר\s*עד|טיב\s*טעם|חצי\s*חינם|מגה\s*בעיר|קרפור|carrefour|am:?pm|יינות\s*ביתן|קשת\s*טעמים|מכולת|סופר\s*מרקט|ירקן|מינימרקט|צרכנייה|אטליז/i,
    category: 'מזון וסופר',
  },

  // Transport & car
  {
    pattern:
      /פז\s*חברת|פז\s*yellow|\byellow\b|סונול|תחנת\s*דלק|(?:^|[\s\-–/()])דלק(?:$|[\s\-–/()])|דלק\s*מנטה|דלק\s*קמעונאות|דור\s*אלון|דור\s*[-–]|סד"?ש|טן\s*דלק|eneos|כביש\s*6|דרך\s*ארץ|מנהרות\s*הכרמל|הנתיב\s*המהיר|פנגו|pango|סלופארק|cellopark|\bcello\b|רב[\s-]*קו|רב[\s-]*פס|מ\.?\s*תחבורה|משרד\s*התחבורה|רשיונ(?:ות)?\s*רכב|רכבת\s*ישראל|railway|taxi|אגד|דן\s*חברה|gett|גט\s*טקסי|מוסך|חניונ|חניון/i,
    category: 'תחבורה ורכב',
  },

  // Health & insurance
  {
    pattern:
      /סופר[\s-]*פארם|super[\s-]*pharm|בי\s*פארם|pharmacy|בית\s*מרקחת|(?:^|[\s\-–/()])מכבי(?:$|[\s\-–/()])|קרן\s*מכבי|כללית|מאוחדת|לאומית\s*שירותי|רופא|ד"?ר\s+|שיניים|ביטוח\s*ישיר|הראל\s*ביטוח|הפניקס|מנורה\s*מבטחים|כלל\s*ביטוח|מגדל\s*ביטוח|ליברה|weSure/i,
    category: 'בריאות וביטוח',
  },

  // Child & education
  {
    pattern: /גן\s*ילדים|מעון|צהרון|בייביסיטר|שילב|מוצצים|חוג|אוניברסיט|בית\s*ספר|kidsland/i,
    category: 'ילדים וחינוך',
  },

  // Subscriptions & digital
  {
    pattern:
      /netflix|נטפליקס|spotify|ספוטיפיי|apple\.com\/bill|google\s*\*|youtube|openai|chatgpt|claude|anthropic|cursor|github|icloud|dropbox|amazon\s*prime/i,
    category: 'מנויים ודיגיטל',
  },

  // Shopping & home
  {
    pattern:
      /איקאה|ikea|אייס|ace|הום\s*סנטר|ksp|אייבורי|ivory|זארה|zara|h&m|קסטרו|פוקס|fox|טרמינל\s*x|amazon|aliexpress|temu|שיין|shein|דקטלון|decathlon|ביוטיקייר|המספרה|ריהוט/i,
    category: 'קניות ובית',
  },

  // Leisure & travel
  {
    pattern:
      /אל\s*על|el\s*al|booking\.com|airbnb|מלון|טיסה|סינמה\s*סיטי|יס\s*פלנט|לב\s*קולנוע|ספא|הופעה/i,
    category: 'פנאי וחופשות',
  },

  // Bank & card fees + ATM cash withdrawals
  {
    pattern:
      /דמי\s*כרטיס|עמ\.?\s*הע\.?זה"?ב|עמ'\s*בטול|עמלת\s*|משיכה\s*מבנקט|משיכת\s*מזומן|seven\s*bank/i,
    category: 'אחר',
  },
]

const PROVIDER_CATEGORY_MAP: ReadonlyArray<{
  pattern: RegExp
  category: CanonicalCategoryLabel
}> = [
  { pattern: /מסעד|בתי\s*קפה|אוכל\s*מהיר|מזון\s*מהיר|פאב|בר/i, category: 'מסעדות וקפה' },
  { pattern: /מזון|סופר|מרכול|מכולת|ירקות|קצב/i, category: 'מזון וסופר' },
  {
    pattern: /דלק|אנרגיה|תחבורה|רכב|חניה|מוסך|תעבורה/i,
    category: 'תחבורה ורכב',
  },
  { pattern: /בריאות|רפואה|פארם|ביטוח|מרקחת/i, category: 'בריאות וביטוח' },
  { pattern: /תקשורת|חשמל|מים|גז|עירי|רשויות|חשבונות/i, category: 'חשבונות ותקשורת' },
  { pattern: /דיור|שכירות|נדל/i, category: 'דיור וארנונה' },
  { pattern: /חינוך|ילדים|צעצוע|ספרים/i, category: 'ילדים וחינוך' },
  { pattern: /אופנה|הלבשה|הנעלה|קניות|בית|ריהוט|חשמל\s*ואלקטרוניקה|מחשבים|טיפוח|יופי/i, category: 'קניות ובית' },
  { pattern: /תיירות|טיס|מלונ|פנאי|בידור|ספורט|קולנוע/i, category: 'פנאי וחופשות' },
  { pattern: /מנויים|דיגיטל|תוכנה|אינטרנט/i, category: 'מנויים ודיגיטל' },
]

/**
 * Deterministic Layer-3 classifier:
 * 1. Credit-card settlements on bank accounts -> transfer (excluded from spending)
 * 2. Israeli merchant/description heuristics
 * 3. Normalized issuer `providerCategory` fallback
 */
export function classifyTransactionHeuristic(input: {
  provider: string
  description: string
  memo?: string
  providerCategory?: string
  chargedAmount: number
}) {
  const combined = `${input.description} ${input.memo ?? ''}`.trim()

  if (
    BANK_ACCOUNT_PROVIDERS.has(input.provider) &&
    input.chargedAmount < 0 &&
    CARD_SETTLEMENT_PATTERNS.some((re) => re.test(combined))
  ) {
    return {
      category: 'העברות וסליקת אשראי',
      source: 'heuristic' as const,
      excluded: true,
    }
  }

  for (const rule of HEURISTIC_RULES) {
    if (rule.pattern.test(combined)) {
      return {
        category: rule.category,
        source: 'heuristic' as const,
        excluded: Boolean(rule.excluded),
      }
    }
  }

  if (input.providerCategory?.trim()) {
    const rawCat = input.providerCategory.trim()
    for (const entry of PROVIDER_CATEGORY_MAP) {
      if (entry.pattern.test(rawCat)) {
        return {
          category: entry.category,
          source: 'provider' as const,
          excluded: false,
        }
      }
    }
    return {
      category: rawCat,
      source: 'provider' as const,
      excluded: false,
    }
  }

  return null
}
