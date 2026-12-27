import { z } from 'zod'

export const pensionProductTypeSchema = z.enum([
  'pension',
  'hishtalmut',
  'gemel_lehashkaa',
  'provident',
  'managers_insurance',
  'other',
])
export type PensionProductType = z.infer<typeof pensionProductTypeSchema>

export const pensionWealthBucketSchema = z.enum([
  'accessible',
  'locked_medium_term',
  'retirement',
])
export type PensionWealthBucket = z.infer<typeof pensionWealthBucketSchema>

export const pensionTrackSchema = z.object({
  name: z.string(),
  balance: z.number(),
  allocationPct: z.number().optional(),
  feeDepositPct: z.number().optional(),
  feeAccumulationPct: z.number().optional(),
})
export type PensionTrack = z.infer<typeof pensionTrackSchema>

export const pensionAccountInputSchema = z.object({
  accountKey: z.string().min(1),
  providerCode: z.string().min(1),
  providerName: z.string().min(1),
  productType: pensionProductTypeSchema,
  wealthBucket: pensionWealthBucketSchema,
  policyNumber: z.string().min(1),
  planName: z.string().min(1),
  status: z.enum(['active', 'inactive']),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  liquidityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  balance: z.number(),
  currency: z.string().default('ILS'),
  feeDepositPct: z.number().optional(),
  feeAccumulationPct: z.number().optional(),
  ytdReturnPct: z.number().optional(),
  expectedMonthlyPension: z.number().optional(),
  expectedRetirementBalance: z.number().optional(),
  tracks: z.array(pensionTrackSchema),
})
export type PensionAccountInput = z.infer<typeof pensionAccountInputSchema>

export const maslekaIngestionPayloadSchema = z.object({
  provider: z.literal('masleka'),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  accounts: z.array(pensionAccountInputSchema),
})
export type MaslekaIngestionPayload = z.infer<typeof maslekaIngestionPayloadSchema>

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function getAllBlocks(xml: string, tag: string): Array<string> {
  const regex = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g')
  const matches: Array<string> = []
  let m: RegExpExecArray | null
  while ((m = regex.exec(xml)) !== null) {
    matches.push(m[1])
  }
  return matches
}

function getTagText(xml: string, tag: string): string | undefined {
  const regex = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`)
  const m = regex.exec(xml)
  if (!m) return undefined
  const text = decodeXmlEntities(m[1]).trim()
  return text.length > 0 ? text : undefined
}

function parseNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/[,\s]/g, '')
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : undefined
}

function parseMimshakDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (/^\d{8}$/.test(trimmed)) {
    const y = trimmed.slice(0, 4)
    const m = trimmed.slice(4, 6)
    const d = trimmed.slice(6, 8)
    if (Number(y) < 1900 || Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) {
      return undefined
    }
    return `${y}-${m}-${d}`
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10)
  }
  return undefined
}

function addYears(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const targetYear = y + years
  // Clamp Feb 29 -> Feb 28 on non-leap years
  const isLeap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0
  const day = m === 2 && d === 29 && !isLeap ? 28 : d
  return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function mapProductType(sugMutzar: string | undefined): PensionProductType {
  switch (sugMutzar?.trim()) {
    case '1':
      return 'managers_insurance'
    case '2':
      return 'pension'
    case '3':
      return 'provident'
    case '4':
      return 'hishtalmut'
    case '9':
      return 'gemel_lehashkaa'
    default:
      return 'other'
  }
}

export function classifyPensionWealthBucket(
  productType: PensionProductType,
  liquidityDate: string | undefined,
  referenceDate: string,
): PensionWealthBucket {
  if (productType === 'gemel_lehashkaa') {
    return 'accessible'
  }
  if (productType === 'hishtalmut') {
    if (!liquidityDate || liquidityDate <= referenceDate) {
      return 'accessible'
    }
    return 'locked_medium_term'
  }
  return 'retirement'
}

/**
 * Parses one Israeli Pension Clearinghouse (המסלקה הפנסיונית / Mimshak) XML file.
 */
export function parseMaslekaXml(
  xml: string,
  referenceDate = new Date().toISOString().slice(0, 10),
): MaslekaIngestionPayload {
  const trimmed = xml.trim()
  if (!trimmed.includes('<Mimshak')) {
    throw new Error('הקובץ אינו קובץ XML תקני של המסלקה הפנסיונית (<Mimshak>).')
  }

  const accounts: Array<PensionAccountInput> = []
  const dates: Array<string> = []

  const yatzranBlocks = getAllBlocks(trimmed, 'YeshutYatzran')
  for (const yatzran of yatzranBlocks) {
    const providerCode = getTagText(yatzran, 'KOD-MEZAHE-YATZRAN') ?? 'UNKNOWN'
    const providerName = getTagText(yatzran, 'SHEM-YATZRAN') ?? providerCode

    const mutzarBlocks = getAllBlocks(yatzran, 'Mutzar')
    for (const mutzar of mutzarBlocks) {
      const sugMutzar = getTagText(mutzar, 'SUG-MUTZAR')
      const productType = mapProductType(sugMutzar)

      const policyBlocks = getAllBlocks(mutzar, 'HeshbonOPolisa')
      for (const policy of policyBlocks) {
        const policyNumber =
          getTagText(policy, 'MISPAR-POLISA-O-HESHBON') ??
          getTagText(policy, 'ASMACHTA-MEKORIT')
        if (!policyNumber) continue

        const planName = getTagText(policy, 'SHEM-TOCHNIT') ?? providerName
        const statusCode = getTagText(policy, 'STATUS-POLISA-O-CHESHBON')
        const status: 'active' | 'inactive' = statusCode === '1' ? 'active' : 'inactive'

        const asOfDate =
          parseMimshakDate(getTagText(policy, 'TAARICH-NECHONUT')) ?? referenceDate
        dates.push(asOfDate)

        const joinDate =
          parseMimshakDate(getTagText(policy, 'TAARICH-HITZTARFUT-MUTZAR')) ??
          parseMimshakDate(getTagText(policy, 'TAARICH-HITZTARFUT-RISHON'))

        const liquidityDate =
          productType === 'hishtalmut' && joinDate
            ? addYears(joinDate, 6)
            : undefined

        const wealthBucket = classifyPensionWealthBucket(
          productType,
          liquidityDate,
          referenceDate,
        )

        // Parse investment tracks & weighted fees
        const trackBlocks = getAllBlocks(policy, 'PerutMasluleiHashkaa')
        const tracksByName = new Map<string, PensionTrack>()
        let trackBalanceSum = 0
        let weightedDepositFee = 0
        let weightedAccumFee = 0
        let depositFeeWeight = 0
        let accumFeeWeight = 0

        for (const tb of trackBlocks) {
          const name = getTagText(tb, 'SHEM-MASLUL-HASHKAA') ?? 'מסלול כללי'
          const bal = parseNumber(getTagText(tb, 'SCHUM-TZVIRA-BAMASLUL')) ?? 0
          const alloc = parseNumber(getTagText(tb, 'ACHUZ-HAFKADA-LEHASHKAA'))
          const feeDep = parseNumber(getTagText(tb, 'SHEUR-DMEI-NIHUL-HAFKADA'))
          const feeAcc = parseNumber(getTagText(tb, 'SHEUR-DMEI-NIHUL-HISACHON'))

          trackBalanceSum += bal
          const weight = bal > 0 ? bal : 1
          if (feeDep !== undefined) {
            weightedDepositFee += feeDep * weight
            depositFeeWeight += weight
          }
          if (feeAcc !== undefined) {
            weightedAccumFee += feeAcc * weight
            accumFeeWeight += weight
          }

          const existing = tracksByName.get(name)
          if (existing) {
            existing.balance = Math.round((existing.balance + bal) * 100) / 100
          } else {
            tracksByName.set(name, {
              name,
              balance: Math.round(bal * 100) / 100,
              allocationPct: alloc,
              feeDepositPct: feeDep,
              feeAccumulationPct: feeAcc,
            })
          }
        }

        // Total balance from PerutYitrot (falls back to track sum if PerutYitrot is absent)
        const yitrotBlocks = getAllBlocks(policy, 'PerutYitrot')
        let yitrotSum = 0
        let hasYitrot = false
        for (const yb of yitrotBlocks) {
          const val = parseNumber(getTagText(yb, 'TOTAL-CHISACHON-MTZBR'))
          if (val !== undefined) {
            yitrotSum += val
            hasYitrot = true
          }
        }
        const balance = Math.round((hasYitrot ? yitrotSum : trackBalanceSum) * 100) / 100

        const feeDepositPct =
          depositFeeWeight > 0
            ? Math.round((weightedDepositFee / depositFeeWeight) * 1000) / 1000
            : undefined
        const feeAccumulationPct =
          accumFeeWeight > 0
            ? Math.round((weightedAccumFee / accumFeeWeight) * 1000) / 1000
            : undefined

        const tsuaBlock = getAllBlocks(policy, 'Tsua')[0]
        const ytdReturnPct = tsuaBlock
          ? parseNumber(getTagText(tsuaBlock, 'SHEUR-TSUA-NETO'))
          : undefined

        const prishaBlock = getAllBlocks(policy, 'YitraLefiGilPrisha')[0]
        const expectedMonthlyPension = prishaBlock
          ? (parseNumber(getTagText(prishaBlock, 'KITZVAT-HODSHIT-TZFUYA')) ??
            parseNumber(getTagText(prishaBlock, 'SCHUM-KITZVAT-ZIKNA')))
          : undefined
        const expectedRetirementBalance = prishaBlock
          ? parseNumber(getTagText(prishaBlock, 'TOTAL-CHISACHON-MITZTABER-TZAFUY'))
          : undefined

        const accountKey = `masleka:${providerCode}:${productType}:${policyNumber}`
        accounts.push({
          accountKey,
          providerCode,
          providerName,
          productType,
          wealthBucket,
          policyNumber,
          planName,
          status,
          asOfDate,
          joinDate,
          liquidityDate,
          balance,
          currency: 'ILS',
          feeDepositPct,
          feeAccumulationPct,
          ytdReturnPct,
          expectedMonthlyPension,
          expectedRetirementBalance,
          tracks: [...tracksByName.values()].filter((t) => t.balance > 0 || tracksByName.size === 1),
        })
      }
    }
  }

  if (accounts.length === 0) {
    throw new Error('לא נמצאו חשבונות פנסיה או גמל בקובץ ה־XML.')
  }

  dates.sort()
  return maslekaIngestionPayloadSchema.parse({
    provider: 'masleka',
    asOfDate: dates.at(-1) ?? referenceDate,
    accounts,
  })
}
