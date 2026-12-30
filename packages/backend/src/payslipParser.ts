import { extractText } from 'unpdf'

export type PayslipVendor = 'hilan' | 'malam' | 'synel' | 'michpal' | 'generic'
export type PayslipConfidence = 'high' | 'medium' | 'low'

export type PayslipFieldKey =
  | 'payMonth'
  | 'monthlyGrossIls'
  | 'taxableGrossIls'
  | 'ytdGrossIls'
  | 'creditPoints'
  | 'marginalTaxRatePct'
  | 'incomeTaxIls'
  | 'bituachLeumiIls'
  | 'healthTaxIls'
  | 'netSalaryIls'
  | 'pensionEmployeeIls'
  | 'pensionEmployerIls'
  | 'hishtalmutEmployeeIls'
  | 'hishtalmutEmployerIls'

export interface ParsedPayslipResult {
  vendor: PayslipVendor
  payMonth: string | null
  monthlyGrossIls: number | null
  taxableGrossIls: number | null
  ytdGrossIls: number | null
  creditPoints: number | null
  marginalTaxRatePct: number | null
  incomeTaxIls: number | null
  bituachLeumiIls: number | null
  healthTaxIls: number | null
  netSalaryIls: number | null
  pensionEmployeeIls: number | null
  pensionEmployerIls: number | null
  hishtalmutEmployeeIls: number | null
  hishtalmutEmployerIls: number | null
  confidence: Record<PayslipFieldKey, PayslipConfidence>
  warnings: Array<string>
}

export const MAX_PAYSLIP_PDF_BYTES = 10 * 1024 * 1024 // 10 MB

const HEBREW_MONTHS: Record<string, string> = {
  ינואר: '01',
  פברואר: '02',
  מרץ: '03',
  מרס: '03',
  אפריל: '04',
  מאי: '05',
  יוני: '06',
  יולי: '07',
  אוגוסט: '08',
  ספטמבר: '09',
  אוקטובר: '10',
  נובמבר: '11',
  דצמבר: '12',
}

function normalizePunctuation(text: string): string {
  return text
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '') // strip bidi control chars
    .replace(/[״”„]/g, '"')
    .replace(/[׳’`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\u00A0/g, ' ')
}

/**
 * Reverses maximal contiguous Hebrew phrase spans (letters + internal spaces/quotes/dots/hyphens)
 * to recover visual-order RTL PDF text like `וטורב רכש` -> `שכר ברוטו`.
 */
export function reverseHebrewPhrases(line: string): string {
  return line.replace(
    /[\u0590-\u05FF][\u0590-\u05FF\s"'.,-]*[\u0590-\u05FF]|[\u0590-\u05FF]/g,
    (match) => match.split('').reverse().join(''),
  )
}

/**
 * Reverses each individual Hebrew word while keeping word order,
 * handling PDFs that reverse glyphs within words (`רכש וטורב` -> `שכר ברוטו`).
 */
export function reverseHebrewWords(line: string): string {
  return line.replace(/[\u0590-\u05FF]+/g, (word) =>
    word.split('').reverse().join(''),
  )
}

function buildLineVariants(rawLine: string): Array<string> {
  const clean = normalizePunctuation(rawLine).replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const variants = [clean]
  if (/[\u0590-\u05FF]/.test(clean)) {
    const phraseRev = reverseHebrewPhrases(clean).replace(/\s+/g, ' ').trim()
    const wordRev = reverseHebrewWords(clean).replace(/\s+/g, ' ').trim()
    if (phraseRev && !variants.includes(phraseRev)) variants.push(phraseRev)
    if (wordRev && !variants.includes(wordRev)) variants.push(wordRev)
  }
  return variants
}

function detectVendor(allVariantsText: string): PayslipVendor {
  const lower = allVariantsText.toLowerCase()
  if (/חילן|hilan/.test(lower)) return 'hilan'
  if (/מלם|מ\.ל\.מ|malam/.test(lower)) return 'malam'
  if (/סינאל|synel|הרמוני/.test(lower)) return 'synel'
  if (/מיכפל|michpal/.test(lower)) return 'michpal'
  return 'generic'
}

function parseNumberToken(token: string): number | null {
  const cleaned = token
    .replace(/[₪,\s%]/g, '')
    .replace(/^\((.+)\)$/, '$1')
    .replace(/^-/, '')
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return null
  return Math.round(num * 100) / 100
}

/**
 * Extracts all numeric tokens from a string, excluding date-like tokens (e.g. 03/2026, 2026-03).
 */
function extractNumericCandidates(
  text: string,
  options: { min: number; max: number; allowPercent?: boolean },
): Array<number> {
  // Mask out dates so 03/2026 or 15.03.2026 are not misread as currency amounts
  const withoutDates = text
    .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ')
    .replace(/\b(?:0?[1-9]|1[0-2])[./-](?:19|20)\d{2}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])\b/g, ' ')

  const matches = withoutDates.match(
    /(?:₪\s*)?\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?%?|(?:\d+(?:\.\d{1,2})?)%?/g,
  )
  if (!matches) return []
  const out: Array<number> = []
  for (const m of matches) {
    if (!options.allowPercent && m.endsWith('%')) continue
    const val = parseNumberToken(m)
    if (val !== null && val >= options.min && val <= options.max) {
      out.push(val)
    }
  }
  return out
}

interface FieldPatternRule {
  patterns: Array<RegExp>
  excludePatterns?: Array<RegExp>
  min: number
  max: number
  allowPercent?: boolean
  preferLargest?: boolean
}

function matchNumericField(
  lineVariantsList: Array<Array<string>>,
  rule: FieldPatternRule,
): { value: number | null; confidence: PayslipConfidence } {
  for (let i = 0; i < lineVariantsList.length; i++) {
    const variants = lineVariantsList[i]!
    for (const variant of variants) {
      if (rule.excludePatterns?.some((ex) => ex.test(variant))) {
        continue
      }
      for (let pIdx = 0; pIdx < rule.patterns.length; pIdx++) {
        const pattern = rule.patterns[pIdx]!
        const match = pattern.exec(variant)
        if (!match) continue

        // Prefer numbers appearing after the matched label on the same line, then before it
        const afterLabel = variant.slice(match.index + match[0].length)
        const beforeLabel = variant.slice(0, match.index)

        const afterNums = extractNumericCandidates(afterLabel, rule)
        if (afterNums.length > 0) {
          const picked = rule.preferLargest
            ? Math.max(...afterNums)
            : afterNums[0]!
          return {
            value: picked,
            confidence: pIdx === 0 ? 'high' : 'medium',
          }
        }

        const beforeNums = extractNumericCandidates(beforeLabel, rule)
        if (beforeNums.length > 0) {
          const picked = rule.preferLargest
            ? Math.max(...beforeNums)
            : beforeNums[beforeNums.length - 1]!
          return {
            value: picked,
            confidence: pIdx === 0 ? 'high' : 'medium',
          }
        }

        // Fallback: check the immediately following line (for columnar PDF tables)
        if (i + 1 < lineVariantsList.length) {
          const nextLine = lineVariantsList[i + 1]![0] ?? ''
          const nextNums = extractNumericCandidates(nextLine, rule)
          if (nextNums.length > 0) {
            return {
              value: nextNums[0]!,
              confidence: 'medium',
            }
          }
        }
      }
    }
  }

  return { value: null, confidence: 'low' }
}

function extractPayMonth(
  lineVariantsList: Array<Array<string>>,
): { value: string | null; confidence: PayslipConfidence } {
  const monthLabelRegex =
    /חודש\s*(?:שכר|משכורת)?|תקופת\s*שכר|לשכר\s*חודש|תלוש\s*שכר\s*ל(?:חודש)?|pay\s*month|period/i

  // Pass 1: Look on lines with explicit pay-month labels
  for (const variants of lineVariantsList) {
    for (const v of variants) {
      if (!monthLabelRegex.test(v)) continue
      const found = findMonthInLine(v)
      if (found) return { value: found, confidence: 'high' }
    }
  }

  // Pass 2: Look for any YYYY-MM, MM/YYYY, or Hebrew month + year in top 25 lines
  const topLines = lineVariantsList.slice(0, 25)
  for (const variants of topLines) {
    for (const v of variants) {
      const found = findMonthInLine(v)
      if (found) return { value: found, confidence: 'medium' }
    }
  }

  return { value: null, confidence: 'low' }
}

function findMonthInLine(line: string): string | null {
  // YYYY-MM or YYYY/MM
  const isoMatch = /\b((?:20)\d{2})[-/](0[1-9]|1[0-2])\b/.exec(line)
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`

  // MM/YYYY or MM.YYYY or MM-YYYY
  const mmYyyyMatch = /\b(0?[1-9]|1[0-2])[./-]((?:20)\d{2})\b/.exec(line)
  if (mmYyyyMatch) {
    return `${mmYyyyMatch[2]}-${mmYyyyMatch[1]!.padStart(2, '0')}`
  }

  // Hebrew month name + year (e.g. "מרץ 2026" or "2026 מרץ")
  for (const [heName, mm] of Object.entries(HEBREW_MONTHS)) {
    const fwd = new RegExp(`${heName}\\s+(20\\d{2})`).exec(line)
    if (fwd) return `${fwd[1]}-${mm}`
    const rev = new RegExp(`(20\\d{2})\\s+${heName}`).exec(line)
    if (rev) return `${rev[1]}-${mm}`
  }

  return null
}

/**
 * Pure, deterministic parser for Israeli payslip text (Hilan, Malam, Synel, Michpal, Generic).
 * Handles both logical Hebrew and visual-order reversed RTL Hebrew text emitted by PDF extractors.
 */
export function parsePayslipText(rawText: string): ParsedPayslipResult {
  const rawLines = rawText.split(/\r?\n/)
  const lineVariantsList: Array<Array<string>> = []
  for (const rawLine of rawLines) {
    const variants = buildLineVariants(rawLine)
    if (variants.length > 0) {
      lineVariantsList.push(variants)
    }
  }

  const allVariantsText = lineVariantsList
    .map((v) => v.join(' '))
    .join('\n')

  const vendor = detectVendor(allVariantsText)

  const payMonth = extractPayMonth(lineVariantsList)

  const monthlyGross = matchNumericField(lineVariantsList, {
    patterns: [
      /שכר\s*ברוטו|סה"?כ\s*ברוטו|ברוטו\s*לתשלום|סה"?כ\s*תשלומים|ברוטו\s*חודשי/,
      /gross\s*salary|total\s*gross/i,
    ],
    excludePatterns: [/מצטבר|למס|לביטוח|לפנסיה|שנתי/],
    min: 500,
    max: 500_000,
  })

  const taxableGross = matchNumericField(lineVariantsList, {
    patterns: [
      /ברוטו\s*למס(?:\s*הכנסה)?|שכר\s*חייב\s*במס|הכנסה\s*חייבת\s*במס|חייב\s*במס\s*הכנסה/,
      /taxable\s*(?:gross|income)/i,
    ],
    excludePatterns: [/מצטבר|שנתי/],
    min: 500,
    max: 500_000,
  })

  const ytdGross = matchNumericField(lineVariantsList, {
    patterns: [
      /ברוטו\s*מצטבר|שכר\s*מצטבר|מצטבר\s*למס|הכנסה\s*מצטברת|סה"?כ\s*מצטבר/,
      /ytd\s*gross|cumulative\s*gross/i,
    ],
    min: 500,
    max: 10_000_000,
  })

  const creditPoints = matchNumericField(lineVariantsList, {
    patterns: [
      /נקודות\s*זיכוי|נק'?\s*זיכוי|נ\.?\s*זיכוי|סה"?כ\s*נ\.?ז\.?/,
      /credit\s*points/i,
    ],
    min: 0,
    max: 30,
  })

  const marginalTaxRatePct = matchNumericField(lineVariantsList, {
    patterns: [
      /אחוז\s*מס\s*שולי|מס\s*שולי|מדרגת\s*מס|%\s*מס\s*שולי/,
      /marginal\s*tax/i,
    ],
    min: 0,
    max: 60,
    allowPercent: true,
  })

  const incomeTax = matchNumericField(lineVariantsList, {
    patterns: [
      /מס\s*הכנסה|ניכוי\s*מס\s*הכנסה/,
      /income\s*tax/i,
    ],
    excludePatterns: [/ברוטו\s*למס|חייב\s*במס|שולי|מצטבר|זיכוי/],
    min: 0,
    max: 300_000,
  })

  const bituachLeumi = matchNumericField(lineVariantsList, {
    patterns: [
      /דמי\s*ביטוח\s*לאומי|ביטוח\s*לאומי|ב\.?\s*לאומי/,
      /national\s*insurance|bituach\s*leumi/i,
    ],
    excludePatterns: [/ברוטו|מצטבר|מעסיק|מעביד|בסיס/],
    min: 0,
    max: 100_000,
  })

  const healthTax = matchNumericField(lineVariantsList, {
    patterns: [
      /דמי\s*ביטוח\s*בריאות|ביטוח\s*בריאות|מס\s*בריאות|דמי\s*בריאות|ב\.?\s*בריאות/,
      /health\s*(?:tax|insurance)/i,
    ],
    excludePatterns: [/מצטבר|מעסיק|מעביד/],
    min: 0,
    max: 100_000,
  })

  const netSalary = matchNumericField(lineVariantsList, {
    patterns: [
      /נטו\s*לתשלום|שכר\s*נטו|נטו\s*להעברה|סכום\s*להעברה|לתשלום\s*לבנק|נטו\s*בנק/,
      /net\s*(?:salary|pay|to\s*bank)/i,
    ],
    excludePatterns: [/מצטבר/],
    min: 500,
    max: 500_000,
  })

  const pensionEmployee = matchNumericField(lineVariantsList, {
    patterns: [
      /פנסיה\s*עובד|תגמולי\s*עובד|גמל\s*עובד|הפרשת\s*עובד\s*לפנסיה|קופת\s*גמל\s*עובד|קרן\s*פנסיה\s*-?\s*עובד/,
      /pension\s*employee/i,
    ],
    excludePatterns: [/השתלמות|קה"?ש|מצטבר|מעסיק|מעביד/],
    min: 0,
    max: 100_000,
  })

  const pensionEmployer = matchNumericField(lineVariantsList, {
    patterns: [
      /פנסיה\s*(?:מעסיק|מעביד)|תגמולי\s*(?:מעסיק|מעביד)|גמל\s*(?:מעסיק|מעביד)|הפרשת\s*(?:מעסיק|מעביד)\s*לפנסיה|קרן\s*פנסיה\s*-?\s*(?:מעסיק|מעביד)/,
      /pension\s*employer/i,
    ],
    excludePatterns: [/השתלמות|קה"?ש|מצטבר|פיצויים/],
    min: 0,
    max: 100_000,
  })

  const hishtalmutEmployee = matchNumericField(lineVariantsList, {
    patterns: [
      /(?:קרן\s*)?השתלמות\s*-?\s*עובד|קה"?ש\s*-?\s*עובד/,
      /hishtalmut\s*employee/i,
    ],
    excludePatterns: [/מצטבר|מעסיק|מעביד/],
    min: 0,
    max: 50_000,
  })

  const hishtalmutEmployer = matchNumericField(lineVariantsList, {
    patterns: [
      /(?:קרן\s*)?השתלמות\s*-?\s*(?:מעסיק|מעביד)|קה"?ש\s*-?\s*(?:מעסיק|מעביד)/,
      /hishtalmut\s*employer/i,
    ],
    excludePatterns: [/מצטבר/],
    min: 0,
    max: 50_000,
  })

  const warnings: Array<string> = []

  if (monthlyGross.value === null) {
    warnings.push(
      'לא זוהה שכר ברוטו חודשי באופן אוטומטי — מומלץ להזין ידנית בטופס הבדיקה.',
    )
  }

  if (
    monthlyGross.value !== null &&
    netSalary.value !== null &&
    netSalary.value > monthlyGross.value
  ) {
    warnings.push(
      'השכר נטו שזוהה גבוה מהשכר ברוטו — אנא בדקו את הערכים לפני השמירה.',
    )
  }

  if (
    monthlyGross.value !== null &&
    ytdGross.value !== null &&
    ytdGross.value < monthlyGross.value
  ) {
    warnings.push(
      'הברוטו המצטבר שזוהה נמוך מהברוטו החודשי — ייתכן שמדובר בשדה אחר בתלוש.',
    )
  }

  if (creditPoints.value === null) {
    warnings.push(
      'לא זוהו נקודות זיכוי בתלוש — ניתן לחשב באמצעות מחשבון נקודות הזיכוי.',
    )
  }

  return {
    vendor,
    payMonth: payMonth.value,
    monthlyGrossIls: monthlyGross.value,
    taxableGrossIls: taxableGross.value,
    ytdGrossIls: ytdGross.value,
    creditPoints: creditPoints.value,
    marginalTaxRatePct: marginalTaxRatePct.value,
    incomeTaxIls: incomeTax.value,
    bituachLeumiIls: bituachLeumi.value,
    healthTaxIls: healthTax.value,
    netSalaryIls: netSalary.value,
    pensionEmployeeIls: pensionEmployee.value,
    pensionEmployerIls: pensionEmployer.value,
    hishtalmutEmployeeIls: hishtalmutEmployee.value,
    hishtalmutEmployerIls: hishtalmutEmployer.value,
    confidence: {
      payMonth: payMonth.confidence,
      monthlyGrossIls: monthlyGross.confidence,
      taxableGrossIls: taxableGross.confidence,
      ytdGrossIls: ytdGross.confidence,
      creditPoints: creditPoints.confidence,
      marginalTaxRatePct: marginalTaxRatePct.confidence,
      incomeTaxIls: incomeTax.confidence,
      bituachLeumiIls: bituachLeumi.confidence,
      healthTaxIls: healthTax.confidence,
      netSalaryIls: netSalary.confidence,
      pensionEmployeeIls: pensionEmployee.confidence,
      pensionEmployerIls: pensionEmployer.confidence,
      hishtalmutEmployeeIls: hishtalmutEmployee.confidence,
      hishtalmutEmployerIls: hishtalmutEmployer.confidence,
    },
    warnings,
  }
}

/**
 * Extracts text from a base64-encoded PDF strictly in memory (never written to disk or SQLite)
 * and parses Israeli payslip fields.
 */
export async function parsePayslipPdf(
  base64Pdf: string,
): Promise<ParsedPayslipResult> {
  const cleaned = base64Pdf.replace(/^data:application\/pdf;base64,/i, '').trim()
  const buffer = Buffer.from(cleaned, 'base64')
  if (buffer.byteLength === 0) {
    throw new Error('קובץ ה־PDF ריק.')
  }
  if (buffer.byteLength > MAX_PAYSLIP_PDF_BYTES) {
    throw new Error('גודל קובץ ה־PDF חורג מהמגבלה (10MB).')
  }
  // Quick PDF header check
  const header = buffer.subarray(0, 5).toString('ascii')
  if (!header.startsWith('%PDF-')) {
    throw new Error('הקובץ שהועלה אינו קובץ PDF תקין.')
  }

  const { text } = await extractText(new Uint8Array(buffer), {
    mergePages: true,
  })
  const extracted = Array.isArray(text) ? text.join('\n') : (text ?? '')
  const result = parsePayslipText(extracted)
  if (!extracted.trim()) {
    result.warnings.unshift(
      'לא נמצא טקסט ניתן לקריאה בקובץ (ייתכן שמדובר בתלוש סרוק כתמונה).',
    )
  }
  return result
}
