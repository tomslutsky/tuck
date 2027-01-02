import { isCardAccount, normalizeProviderCurrency } from '@tuck/shared'
import { and, eq } from 'drizzle-orm'
import { getMonthlyCashFlow, toIsraelDateKey } from './cashflow.ts'
import { convertToIls } from './fx.ts'
import { fromMinorUnits } from './money.ts'
import { getPensionOverview } from './pension.ts'
import { listRecurringCharges } from './recurring.ts'
import {
  insightDismissals,
  normalizedAccounts,
  normalizedCashBalances,
} from './schema.ts'
import { defineMutation, defineQuery } from './server.ts'
import { getNetWealthBreakdown } from './wealthTax.ts'
import type { MonthlyCashFlowDto } from './cashflow.ts'
import type { PensionOverviewDto } from './pension.ts'
import type { RecurringChargesResultDto } from './recurring.ts'
import type { NetWealthBreakdownDto } from './wealthTax.ts'

export type InsightKey =
  | 'cashflow.subscription_price_hike'
  | 'cashflow.open_installments_tail'
  | 'cashflow.cash_floor_pressure'
  | 'cashflow.net_runway'
  | 'pension.management_fees'
  | 'equity.section_102_and_concentration'
  | 'wealth.idle_checking_cash'
  | 'wealth.hidden_tax_and_fx'

export type InsightDomain = 'cashflow' | 'pension' | 'equity' | 'wealth'

export type InsightSeverity = 'info' | 'attention' | 'warning'

export type InsightLinkTo =
  | '/cashflow'
  | '/recurring'
  | '/pension'
  | '/equity'
  | '/accounts'
  | '/investments'

export interface InsightDto {
  key: InsightKey
  domain: InsightDomain
  severity: InsightSeverity
  /** Deterministic fingerprint of material inputs; changes auto-resurface dismissed insights. */
  fingerprint: string
  /** Numeric impact score used for deterministic ranking (higher surfaces first). */
  impactScore: number
  headlineHe: string
  summaryHe: string
  calculationHe: string
  assumptionsHe: Array<string>
  linkTo: InsightLinkTo
  linkLabelHe: string
  dismissed: boolean
  dismissedAt: number | null
}

export interface InsightsResultDto {
  asOfDate: string
  active: Array<InsightDto>
  dismissed: Array<InsightDto>
  totalCount: number
  disclaimerHe: string
}

export interface GetInsightsInput {
  /** Optional ISO date YYYY-MM-DD (Asia/Jerusalem) for deterministic evaluation/tests. */
  asOfDate?: string
}

export interface DismissInsightInput {
  insightKey: InsightKey
  fingerprint: string
}

export interface RestoreInsightInput {
  insightKey: InsightKey
}

export const INSIGHTS_DISCLAIMER_HE =
  'חישוב אריתמטי אוטומטי מהנתונים שלכם בלבד — אינו מהווה ייעוץ השקעות, פנסיוני או מס.'

const WHOLE_NUMBER_FMT = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

function formatWholeIls(amount: number) {
  return `₪${WHOLE_NUMBER_FMT.format(Math.round(Math.abs(amount)))}`
}

function formatPct(pct: number, digits = 2) {
  return `${Number(pct.toFixed(digits))}%`
}

function parseIsoDateUtc(dateKey: string) {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}

function diffDays(earlierDateKey: string, laterDateKey: string) {
  return Math.round(
    (parseIsoDateUtc(laterDateKey) - parseIsoDateUtc(earlierDateKey)) /
      86_400_000,
  )
}

function formatShortDateHe(isoDate: string) {
  const [y, m, d] = isoDate.slice(0, 10).split('-')
  return d && m && y ? `${d}.${m}.${y}` : isoDate
}

interface InsightCandidate {
  key: InsightKey
  domain: InsightDomain
  severity: InsightSeverity
  fingerprint: string
  impactScore: number
  headlineHe: string
  summaryHe: string
  calculationHe: string
  assumptionsHe: Array<string>
  linkTo: InsightLinkTo
  linkLabelHe: string
}

interface InsightsEvalContext {
  asOfDate: string
  cashflow: MonthlyCashFlowDto
  recurring: RecurringChargesResultDto
  pension: PensionOverviewDto
  netWealth: NetWealthBreakdownDto
  hasCheckingAccount: boolean
  usdBankAndBrokerageCashIls: number
}

type InsightRule = (ctx: InsightsEvalContext) => InsightCandidate | null

// ---------------------------------------------------------------------------
// 1. Cashflow: Quiet subscription price hikes
// ---------------------------------------------------------------------------

const evaluateSubscriptionPriceHike: InsightRule = ({ recurring }) => {
  const hiked = recurring.items.filter(
    (item) => item.status === 'active' && item.priceIncreased,
  )
  if (hiked.length === 0) return null

  const totalMonthlyDelta = hiked.reduce((sum, item) => {
    const monthlyDelta =
      item.cadence === 'bimonthly'
        ? item.priceChangeIls / 2
        : item.cadence === 'annual'
          ? item.priceChangeIls / 12
          : item.priceChangeIls
    return sum + Math.max(0, monthlyDelta)
  }, 0)
  const totalAnnualDelta = totalMonthlyDelta * 12

  if (totalMonthlyDelta < 10 && totalAnnualDelta < 120) return null

  const sorted = [...hiked].sort((a, b) => b.priceChangeIls - a.priceChangeIls)
  const topNames = sorted
    .slice(0, 3)
    .map((item) => `${item.displayName} (+${formatWholeIls(item.priceChangeIls)})`)
    .join(', ')
  const extraCount = sorted.length > 3 ? ` ועוד ${sorted.length - 3}` : ''

  const fingerprint = sorted
    .map((i) => `${i.merchantKey}:${Math.round(i.priceChangeIls / 10) * 10}`)
    .sort()
    .join('|')

  return {
    key: 'cashflow.subscription_price_hike',
    domain: 'cashflow',
    severity: 'attention',
    fingerprint,
    impactScore: Math.round(totalAnnualDelta * 3 + 5_000),
    headlineHe:
      hiked.length === 1
        ? `מנוי אחד התייקר לאחרונה (+${formatWholeIls(totalMonthlyDelta)}/חודש · ${formatWholeIls(totalAnnualDelta)}/שנה)`
        : `${hiked.length} מנויים התייקרו לאחרונה (+${formatWholeIls(totalMonthlyDelta)}/חודש · ${formatWholeIls(totalAnnualDelta)}/שנה)`,
    summaryHe: `התייקרויות שזוהו: ${topNames}${extraCount}.`,
    calculationHe:
      'השוואת החיוב האחרון לחציון של עד 3 החיובים הקודמים באותו בית עסק, מנורמל לשנה לפי תדירות החיוב.',
    assumptionsHe: [
      'בחיובים במט״ח ההשוואה מתבצעת במטבע המקורי כדי למנוע התראות שווא משינויי שער.',
      'שינוי מחיר שנמשך 3 חיובים רצופים ומעלה נחשב כמחיר בסיס חדש.',
    ],
    linkTo: '/recurring',
    linkLabelHe: 'למנויים וקבועים',
  }
}

// ---------------------------------------------------------------------------
// 2. Cashflow: Open installments committed into future months
// ---------------------------------------------------------------------------

const evaluateOpenInstallmentsTail: InsightRule = ({ cashflow }) => {
  const { items, totalRemainingAhead } = cashflow.openInstallments
  if (items.length === 0 || totalRemainingAhead < 2_000) return null

  const nextMonthTotal = items.reduce(
    (sum, item) => sum + item.monthlyAmount,
    0,
  )
  const maxRemainingCount = Math.max(...items.map((i) => i.remainingCount))

  return {
    key: 'cashflow.open_installments_tail',
    domain: 'cashflow',
    severity: 'info',
    fingerprint: `cnt:${items.length}|rem:${Math.round(totalRemainingAhead / 1_000)}`,
    impactScore: Math.round(totalRemainingAhead * 0.5),
    headlineHe: `${formatWholeIls(totalRemainingAhead)} בתשלומים פתוחים כבר רשומים על החודשים הבאים`,
    summaryHe: `מתוכם ${formatWholeIls(nextMonthTotal)} בחודש הבא על פני ${items.length} עסקאות תשלומים (עד ${maxRemainingCount} חודשים קדימה).`,
    calculationHe:
      'סכום (תשלומים שנותרו × סכום תשלום חודשי) עבור כל עסקאות התשלומים הפעילות שהופיעו החודש.',
    assumptionsHe: [
      'מבוסס על עסקאות תשלומים שנקלטו מכרטיסי האשראי בחודש הנוכחי בלבד.',
      'אינו כולל תשלומים שטרם ירדו החודש או התחייבויות חוץ־כרטיסיות.',
    ],
    linkTo: '/cashflow',
    linkLabelHe: 'לתזרים החודשי',
  }
}

// ---------------------------------------------------------------------------
// 3. Cashflow: Forward checking pressure below emergency floor
// ---------------------------------------------------------------------------

const evaluateCashFloorPressure: InsightRule = ({
  cashflow,
  hasCheckingAccount,
}) => {
  if (!hasCheckingAccount) return null
  const {
    checkingBalance,
    upcomingCardDebitsTotal,
    emergencyFloor,
    lockedEarmarks,
    freeAboveFloor,
    nextSalaryDate,
  } = cashflow.forwardCash

  if (emergencyFloor <= 0 && lockedEarmarks <= 0) return null
  if (freeAboveFloor > -500) return null

  const shortfall = Math.abs(freeAboveFloor)

  return {
    key: 'cashflow.cash_floor_pressure',
    domain: 'cashflow',
    severity: 'warning',
    fingerprint: `short:${Math.round(shortfall / 500)}|deb:${Math.round(upcomingCardDebitsTotal / 500)}`,
    impactScore: Math.round(shortfall * 3 + 50_000),
    headlineHe: `חיובי האשראי הצפויים מורידים את העו״ש ב־${formatWholeIls(shortfall)} מתחת לרצפת החירום`,
    summaryHe: `יתרת עו״ש ${formatWholeIls(checkingBalance)} פחות ${formatWholeIls(upcomingCardDebitsTotal)} חיובי אשראי צפויים${lockedEarmarks > 0 ? ` ו־${formatWholeIls(lockedEarmarks)} ייעודים` : ''} מול רצפת חירום של ${formatWholeIls(emergencyFloor)}.`,
    calculationHe:
      'יתרת עו״ש נוכחית − חיובי אשראי צפויים − ייעודים סגורים בעו״ש − רצפת החירום שהגדרתם.',
    assumptionsHe: [
      `החישוב משקף את המרווח הצפוי לפני מועד המשכורת הבא (${formatShortDateHe(nextSalaryDate)}).`,
      'לא נכללות הכנסות עתידיות שטרם נכנסו לעו״ש.',
    ],
    linkTo: '/cashflow',
    linkLabelHe: 'לתזרים החודשי',
  }
}

// ---------------------------------------------------------------------------
// 4. Cashflow + Wealth: Post-tax liquid runway (months of operating spend)
// ---------------------------------------------------------------------------

const evaluateNetRunway: InsightRule = ({ cashflow, netWealth }) => {
  const avg3m = cashflow.spending.avg3m
  const accessibleNet = netWealth.totals.accessibleNetIls
  if (avg3m < 1_000 || accessibleNet < 5_000) return null

  const runwayMonths = accessibleNet / avg3m
  if (!Number.isFinite(runwayMonths) || runwayMonths < 1) return null

  const formattedMonths =
    runwayMonths >= 12
      ? `${Math.round(runwayMonths)} חודשים`
      : `${Number(runwayMonths.toFixed(1))} חודשים`

  const isLow = runwayMonths < 3

  return {
    key: 'cashflow.net_runway',
    domain: 'cashflow',
    severity: isLow ? 'attention' : 'info',
    fingerprint: `m:${Math.round(runwayMonths)}`,
    impactScore: isLow ? 25_000 : 4_000,
    headlineHe: `בקצב ההוצאה השוטף, ההון הנזיל אחרי מס מספיק ל־${formattedMonths}`,
    summaryHe: `הון נגיש נטו של ${formatWholeIls(accessibleNet)} חלקי ממוצע הוצאה שוטפת של ${formatWholeIls(avg3m)}/חודש (ללא פנסיה ומניות חסומות ב־102).`,
    calculationHe:
      'הון נגיש נטו (עו״ש נקי + תיק השקעות נטו + RSU משוחררות נטו + קרנות השתלמות/גמל נזילות נטו) ÷ ממוצע הוצאה שוטפת ב־3 החודשים האחרונים.',
    assumptionsHe: [
      'מבוסס על הוצאות שוטפות בלבד (ללא הוצאות שסומנו כחד־פעמיות).',
      'כולל הערכת מס רווחי הון וגמל לפי פרופיל המס שהגדרתם.',
    ],
    linkTo: '/cashflow',
    linkLabelHe: 'לתזרים החודשי',
  }
}

// ---------------------------------------------------------------------------
// 5. Pension: Annual management fees from accumulation + inactive funds
// ---------------------------------------------------------------------------

const evaluatePensionManagementFees: InsightRule = ({ pension }) => {
  const accountsWithFees = pension.accounts.filter(
    (acc) =>
      acc.balance > 0 &&
      acc.feeAccumulationPct !== undefined &&
      acc.feeAccumulationPct > 0,
  )
  if (accountsWithFees.length === 0) return null

  let totalAnnualFeeIls = 0
  let totalFeeBearingBalance = 0
  let inactiveAnnualFeeIls = 0
  let inactiveCount = 0
  let highestFeeAccount = accountsWithFees[0]!

  for (const acc of accountsWithFees) {
    const feePct = acc.feeAccumulationPct!
    const annualFee = acc.balance * (feePct / 100)
    totalAnnualFeeIls += annualFee
    totalFeeBearingBalance += acc.balance
    if (acc.status === 'inactive') {
      inactiveAnnualFeeIls += annualFee
      inactiveCount += 1
    }
    if (feePct > (highestFeeAccount.feeAccumulationPct ?? 0)) {
      highestFeeAccount = acc
    }
  }

  if (totalAnnualFeeIls < 500 && inactiveAnnualFeeIls < 250) return null

  const weightedAvgPct =
    totalFeeBearingBalance > 0
      ? (totalAnnualFeeIls / totalFeeBearingBalance) * 100
      : 0

  const hasInactiveFees = inactiveCount > 0 && inactiveAnnualFeeIls >= 100
  const maxFeePct = highestFeeAccount.feeAccumulationPct ?? 0

  return {
    key: 'pension.management_fees',
    domain: 'pension',
    severity:
      inactiveAnnualFeeIls >= 500 || maxFeePct >= 0.7 ? 'attention' : 'info',
    fingerprint: `tot:${Math.round(totalAnnualFeeIls / 250)}|inact:${inactiveCount}:${Math.round(inactiveAnnualFeeIls / 250)}`,
    impactScore: Math.round(totalAnnualFeeIls * 2 + inactiveAnnualFeeIls * 2),
    headlineHe: hasInactiveFees
      ? `דמי הניהול מצבירה בקופות שלכם מסתכמים ב־~${formatWholeIls(totalAnnualFeeIls)}/שנה (מתוכם ${formatWholeIls(inactiveAnnualFeeIls)} ב־${inactiveCount === 1 ? 'קופה אחת לא פעילה' : `${inactiveCount} קופות לא פעילות`})`
      : `דמי הניהול מצבירה בקופות שלכם מסתכמים ב־~${formatWholeIls(totalAnnualFeeIls)}/שנה`,
    summaryHe: `שיעור משוקלל של ${formatPct(weightedAvgPct)} מצבירה; השיעור הגבוה ביותר הוא ${formatPct(maxFeePct)} ב־${highestFeeAccount.providerName} (${highestFeeAccount.planName}).`,
    calculationHe:
      'סכום (יתרת קופה × אחוז דמי ניהול מצבירה) עבור כל הקופות עם נתון דמי ניהול בקובץ המסלקה.',
    assumptionsHe: [
      'חישוב שנתי לפי היתרות האחרונות מהמסלקה, ללא דמי ניהול מהפקדה שוטפת.',
      'קופות ללא נתון דמי ניהול במסלקה לא נכללו בסכום.',
    ],
    linkTo: '/pension',
    linkLabelHe: 'לפנסיה וגמל',
  }
}

// ---------------------------------------------------------------------------
// 6. Equity: Section 102 early-sale tax gap + single-employer concentration
// ---------------------------------------------------------------------------

const evaluateEquity102AndConcentration: InsightRule = ({
  asOfDate,
  netWealth,
}) => {
  const { grants, totalVestedGrossIls, vestedLocked102GrossIls } =
    netWealth.equity
  if (grants.length === 0 || totalVestedGrossIls <= 0) return null

  const lockedGrantsWithPenalty = grants.filter(
    (g) => !g.isReleased102 && (g.earlySalePenaltyIls ?? 0) > 0,
  )
  const totalEarlySalePenaltyIls = lockedGrantsWithPenalty.reduce(
    (sum, g) => sum + (g.earlySalePenaltyIls ?? 0),
    0,
  )

  // Find earliest upcoming 102 release date among locked grants with penalty
  let nearestReleaseGrant: (typeof lockedGrantsWithPenalty)[number] | null =
    null
  let nearestDays: number | null = null
  for (const g of lockedGrantsWithPenalty) {
    if (!g.effectiveLockupDate || g.effectiveLockupDate <= asOfDate) continue
    const days = diffDays(asOfDate, g.effectiveLockupDate)
    if (nearestDays === null || days < nearestDays) {
      nearestDays = days
      nearestReleaseGrant = g
    }
  }

  // Single-employer concentration across accessible + locked-102 vested wealth
  const grossBySymbol = new Map<string, number>()
  for (const g of grants) {
    if (g.grossIls && g.grossIls > 0) {
      const sym = g.employerSymbol.toUpperCase()
      grossBySymbol.set(sym, (grossBySymbol.get(sym) ?? 0) + g.grossIls)
    }
  }
  let topSymbol = ''
  let topSymbolGrossIls = 0
  for (const [sym, gross] of grossBySymbol) {
    if (gross > topSymbolGrossIls) {
      topSymbol = sym
      topSymbolGrossIls = gross
    }
  }

  const totalLiquidPlusLocked102Gross =
    netWealth.totals.accessibleGrossIls + vestedLocked102GrossIls
  const employerSharePct =
    totalLiquidPlusLocked102Gross > 0
      ? Math.round((topSymbolGrossIls / totalLiquidPlusLocked102Gross) * 100)
      : 0

  const has102Signal = totalEarlySalePenaltyIls >= 2_000
  const hasConcentrationSignal =
    employerSharePct >= 25 && topSymbolGrossIls >= 20_000

  if (!has102Signal && !hasConcentrationSignal) return null

  const primarySymbol =
    nearestReleaseGrant?.employerSymbol.toUpperCase() || topSymbol || 'RSU'

  let headlineHe: string
  let summaryHe: string

  if (has102Signal && nearestDays !== null && nearestDays <= 365) {
    headlineHe = `בעוד ${nearestDays} ימים משתחררות מניות ${primarySymbol} מנעילת 102 — פער המס המשוער: ~${formatWholeIls(totalEarlySalePenaltyIls)}`
    summaryHe = hasConcentrationSignal
      ? `הפער הוא בין מס שולי מלא במכירה מוקדמת למסלול הוני 102 (${formatShortDateHe(nearestReleaseGrant!.effectiveLockupDate!)}). בנוסף, ${employerSharePct}% מההון הנגיש והחסום ב־102 מרוכזים ב־${topSymbol}.`
      : `הפער המשוער הוא בין מכירה לפני תום שנתיים (${formatShortDateHe(nearestReleaseGrant!.effectiveLockupDate!)}) למכירה במסלול הוני סעיף 102.`
  } else if (has102Signal) {
    headlineHe = `מניות ${primarySymbol} בנעילת 102: פער המס המשוער בין מכירה היום למכירה לאחר השחרור הוא ~${formatWholeIls(totalEarlySalePenaltyIls)}`
    summaryHe = hasConcentrationSignal
      ? `בנוסף, ${employerSharePct}% מההון הנגיש והחסום ב־102 מרוכזים במניית ${topSymbol} (${formatWholeIls(topSymbolGrossIls)}).`
      : `חושב על בסיס שווי מניות שהבשילו ועדיין בנעילת 102 (${formatWholeIls(vestedLocked102GrossIls)}).`
  } else {
    headlineHe = `${employerSharePct}% מההון הנגיש שלכם מרוכזים במניית מעסיק אחת (${topSymbol})`
    summaryHe = `שווי ברוטו של מניות ${topSymbol} שהבשילו: ${formatWholeIls(topSymbolGrossIls)} מתוך ${formatWholeIls(totalLiquidPlusLocked102Gross)} הון נגיש וחסום ב־102.`
  }

  const isUrgent =
    (has102Signal && nearestDays !== null && nearestDays <= 90) ||
    employerSharePct >= 35

  return {
    key: 'equity.section_102_and_concentration',
    domain: 'equity',
    severity: isUrgent ? 'attention' : 'info',
    fingerprint: `pen:${Math.round(totalEarlySalePenaltyIls / 1_000)}|date:${nearestReleaseGrant?.effectiveLockupDate ?? 'none'}|conc:${Math.round(employerSharePct / 5) * 5}`,
    impactScore: Math.round(
      Math.max(totalEarlySalePenaltyIls, topSymbolGrossIls * 0.05) +
        (nearestDays !== null && nearestDays <= 90 ? 15_000 : 0),
    ),
    headlineHe,
    summaryHe,
    calculationHe:
      'השוואת מס שולי מלא על כל השווי (מכירה מוקדמת) מול פיצול סעיף 102 (מס שולי עד מחיר הענקה + מס רווחי הון על העלייה), וחלק המניה בסך ההון הנגיש והחסום ב־102.',
    assumptionsHe: [
      `שיעור מס שולי אפקטיבי: ${formatPct(netWealth.effectiveRates.ordinaryTaxRatePct, 1)}, מס רווחי הון: ${formatPct(netWealth.effectiveRates.capitalGainsTaxRatePct, 1)}.`,
      'החישוב אינפורמטיבי בלבד ואינו המלצה למכור או להחזיק מניות.',
    ],
    linkTo: '/equity',
    linkLabelHe: 'למניות עובדים',
  }
}

// ---------------------------------------------------------------------------
// 7. Wealth: Free unallocated cash sitting in checking (pure fact, no advice)
// ---------------------------------------------------------------------------

const evaluateIdleCheckingCash: InsightRule = ({
  cashflow,
  netWealth,
  hasCheckingAccount,
}) => {
  if (!hasCheckingAccount) return null
  const {
    checkingGrossIls,
    upcomingCardDebitsIls,
    netCheckingIls,
    emergencyFloorIls,
    lockedEarmarksIls,
    freeCheckingIls,
  } = netWealth.bank

  const hasConfiguredFloor = emergencyFloorIls > 0
  const assumedBufferIls = hasConfiguredFloor
    ? emergencyFloorIls
    : Math.max(30_000, Math.round(cashflow.spending.avg3m * 3))

  const idleCashIls = hasConfiguredFloor
    ? freeCheckingIls
    : Math.max(0, netCheckingIls - lockedEarmarksIls - assumedBufferIls)

  if (idleCashIls < 25_000) return null

  return {
    key: 'wealth.idle_checking_cash',
    domain: 'wealth',
    severity: 'info',
    fingerprint: `idle:${Math.round(idleCashIls / 5_000)}|floor:${hasConfiguredFloor ? 1 : 0}`,
    impactScore: Math.round(idleCashIls * 0.04),
    headlineHe: hasConfiguredFloor
      ? `${formatWholeIls(idleCashIls)} פנויים בעו״ש מעבר לחיובי האשראי, הייעודים ורצפת החירום`
      : `${formatWholeIls(idleCashIls)} פנויים בעו״ש מעבר לחיובי האשראי הקרובים ומרווח ביטחון משוער`,
    summaryHe: `יתרת עו״ש ${formatWholeIls(checkingGrossIls)} פחות ${formatWholeIls(upcomingCardDebitsIls)} חיובי אשראי צפויים${lockedEarmarksIls > 0 ? `, ${formatWholeIls(lockedEarmarksIls)} ייעודים` : ''} ו־${formatWholeIls(assumedBufferIls)} ${hasConfiguredFloor ? 'רצפת חירום' : 'מרווח ביטחון (3 חודשי הוצאה / מינימום ₪30,000)'}.`,
    calculationHe:
      'יתרת עו״ש − חיובי אשראי צפויים − ייעודים סגורים בעו״ש − רצפת החירום (או מרווח של 3 חודשי הוצאה / ₪30,000 אם לא הוגדרה רצפה).',
    assumptionsHe: [
      'יתרות בעו״ש אינן נושאות ריבית ברוב החשבונות.',
      'הנתון מוצג כעובדה מתוך היתרות שלכם בלבד ואינו מהווה המלצת השקעה.',
    ],
    linkTo: '/accounts',
    linkLabelHe: 'לחשבונות',
  }
}

// ---------------------------------------------------------------------------
// 8. Wealth: Gross-vs-Net hidden tax + USD FX sensitivity
// ---------------------------------------------------------------------------

const evaluateHiddenTaxAndFx: InsightRule = ({
  netWealth,
  usdBankAndBrokerageCashIls,
}) => {
  const hiddenTaxIls = netWealth.totals.estimatedTaxTotalIls
  const hasTaxSignal = hiddenTaxIls >= 10_000

  const usdEntry = netWealth.fxRatesToIls.USD
  const usdRate = usdEntry?.rate ?? 0

  let usdExposureIls = usdBankAndBrokerageCashIls
  for (const pos of netWealth.brokerage.positions) {
    if (normalizeProviderCurrency(pos.currency) === 'USD') {
      usdExposureIls += pos.grossIls
    }
  }
  for (const grant of netWealth.equity.grants) {
    if (
      grant.grossIls &&
      grant.grossIls > 0 &&
      normalizeProviderCurrency(grant.quoteCurrency) === 'USD'
    ) {
      usdExposureIls += grant.grossIls
    }
  }

  const denominator =
    netWealth.totals.accessibleGrossIls +
    netWealth.equity.vestedLocked102GrossIls
  const usdSharePct =
    denominator > 0 ? Math.round((usdExposureIls / denominator) * 100) : 0
  const deltaPer10AgorotIls =
    usdRate > 0 ? Math.round((usdExposureIls / usdRate) * 0.1) : 0

  const hasUsdSignal =
    usdRate > 0 && usdSharePct >= 25 && usdExposureIls >= 30_000

  if (!hasTaxSignal && !hasUsdSignal) return null

  const taxParts: Array<string> = []
  if (netWealth.brokerage.estimatedTaxIls >= 500) {
    taxParts.push(
      `תיק השקעות ${formatWholeIls(netWealth.brokerage.estimatedTaxIls)}`,
    )
  }
  if (netWealth.equity.totalVestedEstimatedTaxIls >= 500) {
    taxParts.push(
      `RSU ${formatWholeIls(netWealth.equity.totalVestedEstimatedTaxIls)}`,
    )
  }
  if (netWealth.pension.gemelEstimatedTaxIls >= 500) {
    taxParts.push(
      `גמל להשקעה ${formatWholeIls(netWealth.pension.gemelEstimatedTaxIls)}`,
    )
  }

  let headlineHe: string
  let summaryHe: string

  if (hasTaxSignal && hasUsdSignal) {
    headlineHe = `מס עתידי משוער של ~${formatWholeIls(hiddenTaxIls)} · ${usdSharePct}% מההון הנגיש צמוד לדולר`
    summaryHe = `${taxParts.length > 0 ? `פירוט המס: ${taxParts.join(', ')}. ` : ''}כל שינוי של 10 אג׳ בשער הדולר (כיום ₪${usdRate.toFixed(2)}) משנה את השווי השקלי בכ־±${formatWholeIls(deltaPer10AgorotIls)}.`
  } else if (hasTaxSignal) {
    headlineHe = `מס עתידי משוער של ~${formatWholeIls(hiddenTaxIls)} כלול בהון הברוטו שלכם`
    summaryHe =
      taxParts.length > 0
        ? `פירוט הערכת המס במימוש: ${taxParts.join(', ')}.`
        : `הפער בין ההון הברוטו (${formatWholeIls(netWealth.totals.grossTotalIls)}) להון הנטו המשוער (${formatWholeIls(netWealth.totals.netTotalIls)}).`
  } else {
    headlineHe = `${usdSharePct}% מההון הנגיש שלכם צמוד לדולר (כל 10 אג׳ בשער = ±${formatWholeIls(deltaPer10AgorotIls)})`
    summaryHe = `שווי הנכסים הדולריים: ${formatWholeIls(usdExposureIls)} לפי שער יציג ₪${usdRate.toFixed(2)} מתוך ${formatWholeIls(denominator)} הון נגיש וחסום ב־102.`
  }

  const assumptionsHe: Array<string> = []
  if (hasTaxSignal) {
    assumptionsHe.push(
      `מס רווחי הון משוער: ${formatPct(netWealth.effectiveRates.capitalGainsTaxRatePct, 1)}, מס שולי: ${formatPct(netWealth.effectiveRates.ordinaryTaxRatePct, 1)}, גמל להשקעה: ${formatPct(netWealth.effectiveRates.gemelEffectiveTaxRatePct, 1)}.`,
    )
  }
  if (hasUsdSignal && usdEntry) {
    assumptionsHe.push(
      `חשיפת הדולר כוללת חשבונות בנק דולריים, מזומן ואחזקות דולריות בברוקר ומניות עובדים (שער מיום ${formatShortDateHe(usdEntry.asOfDate)}).`,
    )
  }

  return {
    key: 'wealth.hidden_tax_and_fx',
    domain: 'wealth',
    severity: 'info',
    fingerprint: `tax:${Math.round(hiddenTaxIls / 5_000)}|usd:${Math.round(usdSharePct / 5) * 5}`,
    impactScore: Math.round(
      Math.max(
        hasTaxSignal ? hiddenTaxIls * 0.08 : 0,
        hasUsdSignal ? deltaPer10AgorotIls * 2 : 0,
      ),
    ),
    headlineHe,
    summaryHe,
    calculationHe:
      'סיכום המס העתידי המשוער במימוש (רווחי הון, RSU וגמל להשקעה) וחישוב משקל הנכסים הנקובים בדולר מול ההון הנגיש והחסום ב־102.',
    assumptionsHe,
    linkTo: '/investments',
    linkLabelHe: 'לתיק ההשקעות',
  }
}

const INSIGHT_RULES: ReadonlyArray<InsightRule> = [
  evaluateCashFloorPressure,
  evaluateSubscriptionPriceHike,
  evaluatePensionManagementFees,
  evaluateEquity102AndConcentration,
  evaluateOpenInstallmentsTail,
  evaluateIdleCheckingCash,
  evaluateHiddenTaxAndFx,
  evaluateNetRunway,
]

const SEVERITY_PRIORITY: Record<InsightSeverity, number> = {
  warning: 0,
  attention: 1,
  info: 2,
}

export const listInsights = defineQuery(
  (ctx, input: GetInsightsInput = {}): InsightsResultDto => {
    const asOfDate =
      input.asOfDate ?? toIsraelDateKey(new Date().toISOString())
    const monthKey = asOfDate.slice(0, 7)

    const cashflow = getMonthlyCashFlow.handler(ctx, {
      month: monthKey,
      nowIso: asOfDate,
    })
    const recurring = listRecurringCharges.handler(ctx, { asOfDate })
    const pension = getPensionOverview.handler(ctx)
    const netWealth = getNetWealthBreakdown.handler(ctx, { asOfDate })

    const accounts = ctx.db
      .select()
      .from(normalizedAccounts)
      .where(eq(normalizedAccounts.householdId, ctx.householdId))
      .all()

    const hasCheckingAccount = accounts.some(
      (acc) =>
        !isCardAccount(acc) &&
        !acc.savingsAccount &&
        acc.accountKind !== 'savings' &&
        acc.balanceMinor !== null,
    )

    const cashBalances = ctx.db
      .select()
      .from(normalizedCashBalances)
      .where(eq(normalizedCashBalances.householdId, ctx.householdId))
      .all()

    let usdBankAndBrokerageCashIls = 0
    for (const acc of accounts) {
      if (isCardAccount(acc) || acc.balanceMinor === null) continue
      if (normalizeProviderCurrency(acc.currency) !== 'USD') continue
      const ils = convertToIls(
        fromMinorUnits(acc.balanceMinor),
        'USD',
        netWealth.fxRatesToIls,
      )
      if (ils !== null && ils > 0) usdBankAndBrokerageCashIls += ils
    }
    for (const cash of cashBalances) {
      if (normalizeProviderCurrency(cash.currency) !== 'USD') continue
      const ils = convertToIls(
        fromMinorUnits(cash.endingCashMinor),
        'USD',
        netWealth.fxRatesToIls,
      )
      if (ils !== null && ils > 0) usdBankAndBrokerageCashIls += ils
    }

    const evalCtx: InsightsEvalContext = {
      asOfDate,
      cashflow,
      recurring,
      pension,
      netWealth,
      hasCheckingAccount,
      usdBankAndBrokerageCashIls,
    }

    const candidates: Array<InsightCandidate> = []
    for (const rule of INSIGHT_RULES) {
      const candidate = rule(evalCtx)
      if (candidate) candidates.push(candidate)
    }

    candidates.sort((a, b) => {
      const sevDiff =
        SEVERITY_PRIORITY[a.severity] - SEVERITY_PRIORITY[b.severity]
      if (sevDiff !== 0) return sevDiff
      if (b.impactScore !== a.impactScore) return b.impactScore - a.impactScore
      return a.key.localeCompare(b.key)
    })

    const dismissalRows = ctx.db
      .select()
      .from(insightDismissals)
      .where(eq(insightDismissals.householdId, ctx.householdId))
      .all()

    const dismissalByKey = new Map(
      dismissalRows.map((row) => [row.insightKey, row]),
    )

    const active: Array<InsightDto> = []
    const dismissed: Array<InsightDto> = []

    for (const candidate of candidates) {
      const row = dismissalByKey.get(candidate.key)
      const isDismissed = Boolean(row && row.fingerprint === candidate.fingerprint)
      const dto: InsightDto = {
        ...candidate,
        dismissed: isDismissed,
        dismissedAt: isDismissed ? (row?.dismissedAt ?? null) : null,
      }
      if (isDismissed) {
        dismissed.push(dto)
      } else {
        active.push(dto)
      }
    }

    return {
      asOfDate,
      active,
      dismissed,
      totalCount: active.length + dismissed.length,
      disclaimerHe: INSIGHTS_DISCLAIMER_HE,
    }
  },
)

export const dismissInsight = defineMutation(
  (ctx, input: DismissInsightInput) => {
    const now = Date.now()
    ctx.db
      .insert(insightDismissals)
      .values({
        householdId: ctx.householdId,
        insightKey: input.insightKey,
        fingerprint: input.fingerprint,
        dismissedAt: now,
      })
      .onConflictDoUpdate({
        target: [insightDismissals.householdId, insightDismissals.insightKey],
        set: {
          fingerprint: input.fingerprint,
          dismissedAt: now,
        },
      })
      .run()

    return {
      insightKey: input.insightKey,
      fingerprint: input.fingerprint,
      dismissedAt: now,
    }
  },
  { domain: 'insights' },
)

export const restoreInsight = defineMutation(
  (ctx, input: RestoreInsightInput) => {
    ctx.db
      .delete(insightDismissals)
      .where(
        and(
          eq(insightDismissals.householdId, ctx.householdId),
          eq(insightDismissals.insightKey, input.insightKey),
        ),
      )
      .run()

    return { insightKey: input.insightKey }
  },
  { domain: 'insights' },
)

export const restoreAllInsights = defineMutation(
  (ctx) => {
    const deleted = ctx.db
      .delete(insightDismissals)
      .where(eq(insightDismissals.householdId, ctx.householdId))
      .run()
    return { restoredCount: deleted.changes }
  },
  { domain: 'insights' },
)
