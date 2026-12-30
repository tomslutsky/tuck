import { z } from 'zod'

export const israelIncomeTaxBracketSchema = z.object({
  /** Annual upper bound in ILS, or null for the top open-ended bracket. */
  upToIls: z.number().positive().nullable(),
  /** Marginal income tax rate percentage for this bracket (e.g. 10, 14, 20, 31, 35, 47). */
  ratePct: z.number().min(0).max(100),
})

export const israelTaxTableSchema = z.object({
  taxYear: z.number().int().min(2020).max(2100),
  currency: z.literal('ILS'),
  /** Frozen / published reference note for provenance. */
  sourceNote: z.string().min(1),
  /** Ordered progressive annual income tax brackets; final bracket has upToIls: null. */
  incomeTaxBrackets: z
    .array(israelIncomeTaxBracketSchema)
    .min(1)
    .refine(
      (brackets) => {
        for (let i = 0; i < brackets.length - 1; i++) {
          const curr = brackets[i]!
          const next = brackets[i + 1]!
          if (curr.upToIls === null) return false
          if (next.upToIls !== null && next.upToIls <= curr.upToIls) {
            return false
          }
        }
        return brackets[brackets.length - 1]?.upToIls === null
      },
      {
        message:
          'Income tax brackets must be strictly ascending with a final open-ended (null) bracket.',
      },
    ),
  surtax: z.object({
    /** Annual taxable income threshold in ILS (Amendment 277: ₪721,560). */
    annualThresholdIls: z.number().positive(),
    /** Surtax rate (%) on ordinary taxable income above threshold (+3%). */
    ordinaryRatePct: z.number().min(0).max(50),
    /** Additional surtax rate (%) on capital income above threshold (+2%, total +5%). */
    additionalCapitalGainsRatePct: z.number().min(0).max(50),
  }),
  creditPoint: z.object({
    /** Annual value of one tax credit point in ILS (₪2,904). */
    annualValueIls: z.number().positive(),
    /** Monthly value of one tax credit point in ILS (₪242). */
    monthlyValueIls: z.number().positive(),
    /** Default credit points for an Israeli resident employee (2.25). */
    defaultResidentPoints: z.number().min(0).max(30),
  }),
  nationalInsurance: z.object({
    /** 60% of national average wage monthly ceiling for reduced tier (₪7,522/mo). */
    reducedTierMonthlyCeilingIls: z.number().positive(),
    /** Maximum monthly insurable income cap (₪50,695/mo); 0% above cap. */
    monthlyCapIls: z.number().positive(),
    /** Reduced-tier employee National Insurance rate (0.4%). */
    reducedNiRatePct: z.number().min(0).max(50),
    /** Reduced-tier employee Health Tax rate (3.1%). */
    reducedHealthRatePct: z.number().min(0).max(50),
    /** Full-tier employee National Insurance rate (7.0%). */
    fullNiRatePct: z.number().min(0).max(50),
    /** Full-tier employee Health Tax rate (5.0%). */
    fullHealthRatePct: z.number().min(0).max(50),
  }),
  capitalGains: z.object({
    /** Standard Israeli real capital gains tax rate (25%). */
    standardRatePct: z.number().min(0).max(60),
  }),
  recognizedCaps: z.object({
    /** Recognized monthly salary ceiling for tax-exempt Keren Hishtalmut (₪15,712/mo). */
    kerenHishtalmutMonthlyCapIls: z.number().positive(),
    /** Section 45a pension deposit tax credit rate (35%). */
    pensionSection45aCreditRatePct: z.number().min(0).max(100),
    /** Recognized monthly insured income cap for Section 45a credit (₪9,700/mo). */
    pensionSection45aRecognizedMonthlyIncomeCapIls: z.number().positive(),
    /** Maximum employee deposit rate qualifying for Section 45a credit (7%). */
    pensionSection45aEmployeeRateCapPct: z.number().min(0).max(100),
  }),
})

export const israelTaxTablesBundleSchema = z.object({
  schemaVersion: z.literal(1),
  tables: z.record(z.string(), israelTaxTableSchema),
})

export type IsraelIncomeTaxBracket = z.infer<typeof israelIncomeTaxBracketSchema>
export type IsraelTaxTable = z.infer<typeof israelTaxTableSchema>
export type IsraelTaxTablesBundle = z.infer<typeof israelTaxTablesBundleSchema>

const FROZEN_2025_2026_CORE = {
  currency: 'ILS' as const,
  incomeTaxBrackets: [
    { upToIls: 84120, ratePct: 10 },
    { upToIls: 120720, ratePct: 14 },
    { upToIls: 193800, ratePct: 20 },
    { upToIls: 269280, ratePct: 31 },
    { upToIls: 560280, ratePct: 35 },
    { upToIls: null, ratePct: 47 },
  ],
  surtax: {
    annualThresholdIls: 721560,
    ordinaryRatePct: 3,
    additionalCapitalGainsRatePct: 2,
  },
  creditPoint: {
    annualValueIls: 2904,
    monthlyValueIls: 242,
    defaultResidentPoints: 2.25,
  },
  nationalInsurance: {
    reducedTierMonthlyCeilingIls: 7522,
    monthlyCapIls: 50695,
    reducedNiRatePct: 0.4,
    reducedHealthRatePct: 3.1,
    fullNiRatePct: 7.0,
    fullHealthRatePct: 5.0,
  },
  capitalGains: {
    standardRatePct: 25,
  },
  recognizedCaps: {
    kerenHishtalmutMonthlyCapIls: 15712,
    pensionSection45aCreditRatePct: 35,
    pensionSection45aRecognizedMonthlyIncomeCapIls: 9700,
    pensionSection45aEmployeeRateCapPct: 7,
  },
}

export const ISRAEL_TAX_TABLES: Record<number, IsraelTaxTable> = {
  2025: israelTaxTableSchema.parse({
    taxYear: 2025,
    sourceNote:
      'Israel Tax Authority 2025 statutory tables (Amendment 277 surtax; brackets frozen 2025–2027).',
    ...FROZEN_2025_2026_CORE,
  }),
  2026: israelTaxTableSchema.parse({
    taxYear: 2026,
    sourceNote:
      'Israel Tax Authority 2026 statutory tables (Amendment 277 surtax; brackets frozen 2025–2027).',
    ...FROZEN_2025_2026_CORE,
  }),
}

export const SUPPORTED_ISRAEL_TAX_YEARS = [2025, 2026] as const
export type SupportedIsraelTaxYear = (typeof SUPPORTED_ISRAEL_TAX_YEARS)[number]
export const DEFAULT_ISRAEL_TAX_YEAR: SupportedIsraelTaxYear = 2026

export function getIsraelTaxTable(taxYear?: number): IsraelTaxTable {
  if (taxYear !== undefined && taxYear in ISRAEL_TAX_TABLES) {
    return ISRAEL_TAX_TABLES[taxYear]!
  }
  return ISRAEL_TAX_TABLES[DEFAULT_ISRAEL_TAX_YEAR]!
}
