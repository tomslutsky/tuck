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

/**
 * Normalizes a transaction description into a stable merchant key for
 * matching "apply to similar" household rules across syncs.
 */
export function normalizeMerchantKey(description: string): string {
  return description
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[0-9]{4,}/g, ' ')
    .replace(/[*#"'"`.,:/\\()[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

const CARD_SETTLEMENT_PATTERNS: ReadonlyArray<RegExp> = [
  /ישראכרט|isracard/i,
  /מקס\s*איט|max\s*it|לאומי\s*קארד|leumi\s*card/i,
  /\bכאל\b|כרטיסי\s*אשראי\s*לישראל|visa\s*cal|\bcal\b/i,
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
    pattern: /ביטוח\s*לאומי.*קצבת|קצבת\s*ילדים/i,
    category: 'הכנסות ומשכורת',
  },

  // Transfers & internal movements
  {
    pattern: /העברה\s*בין\s*חשבונות|העברה\s*עצמית|ביט\s*העברה/i,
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

  // Groceries
  {
    pattern:
      /שופרסל|רמי\s*לוי|יוחננוף|ויקטורי|אושר\s*עד|טיב\s*טעם|חצי\s*חינם|מגה\s*בעיר|קרפור|carrefour|am:?pm|יינות\s*ביתן|קשת\s*טעמים|מכולת|סופר\s*מרקט|ירקן/i,
    category: 'מזון וסופר',
  },

  // Dining & coffee
  {
    pattern:
      /wolt|וולט|תן\s*ביס|10bis|ארומה|aroma|קפה\s*קפה|לנדוור|קופיקס|מקדונלד|פיצה|סושי|מסעדת|בית\s*קפה|בורגר|שווארמה|פלאפל/i,
    category: 'מסעדות וקפה',
  },

  // Transport & car
  {
    pattern:
      /פז\s*חברת|סונול|דלק\s*מנטה|דור\s*אלון|טן\s*דלק|כביש\s*6|דרך\s*ארץ|פנגו|pango|סלופארק|cellopark|רב\s*קו|רכבת\s*ישראל|אגד|דן\s*חברה|gett|גט\s*טקסי|מוסך|חניון/i,
    category: 'תחבורה ורכב',
  },

  // Health & insurance
  {
    pattern:
      /סופר[\s-]*פארם|super[\s-]*pharm|בי\s*פארם|בית\s*מרקחת|מכבי\s*שירותי|כללית|מאוחדת|לאומית\s*שירותי|רופא|שיניים|ביטוח\s*ישיר|הראל\s*ביטוח|הפניקס|מנורה\s*מבטחים|כלל\s*ביטוח|מגדל\s*ביטוח|ליברה|weSure/i,
    category: 'בריאות וביטוח',
  },

  // Child & education
  {
    pattern: /גן\s*ילדים|מעון|צהרון|בייביסיטר|שילב|מוצצים|חוג|אוניברסיט|בית\s*ספר/i,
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
      /איקאה|ikea|אייס|ace|הום\s*סנטר|ksp|אייבורי|ivory|זארה|zara|h&m|קסטרו|פוקס|fox|טרמינל\s*x|amazon|aliexpress|temu|שיין|shein|דקטלון|decathlon/i,
    category: 'קניות ובית',
  },

  // Leisure & travel
  {
    pattern:
      /אל\s*על|el\s*al|booking\.com|airbnb|מלון|טיסה|סינמה\s*סיטי|יס\s*פלנט|לב\s*קולנוע|ספא|הופעה/i,
    category: 'פנאי וחופשות',
  },
]

const PROVIDER_CATEGORY_MAP: ReadonlyArray<{
  pattern: RegExp
  category: CanonicalCategoryLabel
}> = [
  { pattern: /מזון|סופר|מרכול|מכולת|ירקות|קצב/i, category: 'מזון וסופר' },
  { pattern: /מסעד|בתי\s*קפה|אוכל\s*מהיר|פאב|בר/i, category: 'מסעדות וקפה' },
  {
    pattern: /דלק|תחבורה|רכב|חניה|מוסך|תעבורה/i,
    category: 'תחבורה ורכב',
  },
  { pattern: /בריאות|רפואה|פארם|ביטוח|מרקחת/i, category: 'בריאות וביטוח' },
  { pattern: /תקשורת|חשמל|מים|גז|עירי|רשויות|חשבונות/i, category: 'חשבונות ותקשורת' },
  { pattern: /דיור|שכירות|נדל/i, category: 'דיור וארנונה' },
  { pattern: /חינוך|ילדים|צעצוע|ספרים/i, category: 'ילדים וחינוך' },
  { pattern: /אופנה|הלבשה|הנעלה|קניות|בית|ריהוט|חשמל\s*ואלקטרוניקה|מחשבים/i, category: 'קניות ובית' },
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
}): AutoClassificationResult | null {
  const combined = `${input.description} ${input.memo ?? ''}`.trim()

  if (
    BANK_ACCOUNT_PROVIDERS.has(input.provider) &&
    input.chargedAmount < 0 &&
    CARD_SETTLEMENT_PATTERNS.some((re) => re.test(combined))
  ) {
    return {
      category: 'העברות וסליקת אשראי',
      source: 'heuristic',
      excluded: true,
    }
  }

  for (const rule of HEURISTIC_RULES) {
    if (rule.pattern.test(combined)) {
      return {
        category: rule.category,
        source: 'heuristic',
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
          source: 'provider',
          excluded: false,
        }
      }
    }
    return {
      category: rawCat,
      source: 'provider',
      excluded: false,
    }
  }

  return null
}
