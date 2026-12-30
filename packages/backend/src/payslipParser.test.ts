import { describe, expect, it } from 'vitest'
import {
  parsePayslipPdf,
  parsePayslipText,
  reverseHebrewPhrases,
  reverseHebrewWords,
} from './payslipParser.ts'

describe('payslipParser', () => {
  it('reverses visual-order Hebrew phrases and words cleanly', () => {
    expect(reverseHebrewPhrases('וטורב רכש 38,000.00')).toBe(
      'שכר ברוטו 38,000.00',
    )
    expect(reverseHebrewPhrases('יוכיז תודוקנ 3.25')).toBe('נקודות זיכוי 3.25')
    expect(reverseHebrewWords('רכש וטורב 38,000.00')).toBe(
      'שכר ברוטו 38,000.00',
    )
  })

  it('parses a synthetic Hilan (חילן) payslip fixture in logical Hebrew', () => {
    const fixture = `
      חילן - תלוש שכר לחודש 03/2026
      חודש שכר: מרץ 2026
      שכר ברוטו: 38,500.00
      ברוטו למס הכנסה: 37,200.00
      ברוטו מצטבר: 115,500.00
      נקודות זיכוי: 3.25
      אחוז מס שולי: 35%
      מס הכנסה: 8,140.50
      ביטוח לאומי: 2,202.00
      ביטוח בריאות: 1,782.00
      פנסיה עובד: 2,310.00
      פנסיה מעסיק: 2,502.50
      קרן השתלמות עובד: 392.80
      קרן השתלמות מעסיק: 1,178.40
      נטו לתשלום: 23,672.70
    `
    const parsed = parsePayslipText(fixture)
    expect(parsed.vendor).toBe('hilan')
    expect(parsed.payMonth).toBe('2026-03')
    expect(parsed.monthlyGrossIls).toBe(38500)
    expect(parsed.taxableGrossIls).toBe(37200)
    expect(parsed.ytdGrossIls).toBe(115500)
    expect(parsed.creditPoints).toBe(3.25)
    expect(parsed.marginalTaxRatePct).toBe(35)
    expect(parsed.incomeTaxIls).toBe(8140.5)
    expect(parsed.bituachLeumiIls).toBe(2202)
    expect(parsed.healthTaxIls).toBe(1782)
    expect(parsed.pensionEmployeeIls).toBe(2310)
    expect(parsed.pensionEmployerIls).toBe(2502.5)
    expect(parsed.hishtalmutEmployeeIls).toBe(392.8)
    expect(parsed.hishtalmutEmployerIls).toBe(1178.4)
    expect(parsed.netSalaryIls).toBe(23672.7)
    expect(parsed.confidence.monthlyGrossIls).toBe('high')
    expect(parsed.confidence.creditPoints).toBe('high')
    expect(parsed.warnings).toHaveLength(0)
  })

  it('parses a synthetic Malam (מלם) payslip with reversed visual-order RTL Hebrew', () => {
    const fixture = `
      םלמ רכש תכרעמ
      05/2026 רכש שדוח
      42,000.00 וטורב רכש
      41,100.00 סמל וטורב
      210,000.00 רבטצמ וטורב
      4.75 יוכיז תודוקנ
      35% ילוש סמ
      9,320.00 הסנכה סמ
      2,447.00 ימואל חוטיב
      1,957.00 תואירב חוטיב
      2,520.00 דבוע היסנפ
      2,730.00 קיסעמ היסנפ
      392.80 דבוע ש"הק
      1,178.40 קיסעמ ש"הק
      25,363.20 םולשתל וטנ
    `
    const parsed = parsePayslipText(fixture)
    expect(parsed.vendor).toBe('malam')
    expect(parsed.payMonth).toBe('2026-05')
    expect(parsed.monthlyGrossIls).toBe(42000)
    expect(parsed.taxableGrossIls).toBe(41100)
    expect(parsed.ytdGrossIls).toBe(210000)
    expect(parsed.creditPoints).toBe(4.75)
    expect(parsed.marginalTaxRatePct).toBe(35)
    expect(parsed.incomeTaxIls).toBe(9320)
    expect(parsed.bituachLeumiIls).toBe(2447)
    expect(parsed.healthTaxIls).toBe(1957)
    expect(parsed.pensionEmployeeIls).toBe(2520)
    expect(parsed.pensionEmployerIls).toBe(2730)
    expect(parsed.hishtalmutEmployeeIls).toBe(392.8)
    expect(parsed.hishtalmutEmployerIls).toBe(1178.4)
    expect(parsed.netSalaryIls).toBe(25363.2)
  })

  it('parses a synthetic Synel (סינאל) payslip fixture', () => {
    const fixture = `
      Synel Harmony Payroll - סינאל
      תקופת שכר 2026-01
      סה"כ ברוטו 28,000
      שכר חייב במס 27,500
      שכר מצטבר 28,000
      נק' זיכוי 2.25
      מדרגת מס 35
      מס הכנסה 4,850
      דמי ביטוח לאומי 1,467
      דמי בריאות 1,257
      תגמולי עובד 1,680
      תגמולי מעביד 1,820
      השתלמות עובד 392.80
      השתלמות מעביד 1,178.40
      שכר נטו 18,353.20
    `
    const parsed = parsePayslipText(fixture)
    expect(parsed.vendor).toBe('synel')
    expect(parsed.payMonth).toBe('2026-01')
    expect(parsed.monthlyGrossIls).toBe(28000)
    expect(parsed.taxableGrossIls).toBe(27500)
    expect(parsed.ytdGrossIls).toBe(28000)
    expect(parsed.creditPoints).toBe(2.25)
    expect(parsed.marginalTaxRatePct).toBe(35)
    expect(parsed.pensionEmployeeIls).toBe(1680)
    expect(parsed.pensionEmployerIls).toBe(1820)
    expect(parsed.netSalaryIls).toBe(18353.2)
  })

  it('parses a synthetic Michpal (מיכפל) payslip fixture', () => {
    const fixture = `
      מיכפל 2000 בע"מ
      לשכר חודש 11.2025
      ברוטו לתשלום 19,500.00
      הכנסה מצטברת 214,500.00
      נ. זיכוי 2.75
      מס הכנסה 2,110.00
      ב. לאומי 872.00
      ב. בריאות 832.00
      גמל עובד 1,170.00
      גמל מעסיק 1,267.50
      נטו להעברה 14,516.00
    `
    const parsed = parsePayslipText(fixture)
    expect(parsed.vendor).toBe('michpal')
    expect(parsed.payMonth).toBe('2025-11')
    expect(parsed.monthlyGrossIls).toBe(19500)
    expect(parsed.ytdGrossIls).toBe(214500)
    expect(parsed.creditPoints).toBe(2.75)
    expect(parsed.incomeTaxIls).toBe(2110)
    expect(parsed.bituachLeumiIls).toBe(872)
    expect(parsed.healthTaxIls).toBe(832)
    expect(parsed.pensionEmployeeIls).toBe(1170)
    expect(parsed.pensionEmployerIls).toBe(1267.5)
    expect(parsed.netSalaryIls).toBe(14516)
  })

  it('rejects non-PDF base64 payloads cleanly', async () => {
    const notPdf = Buffer.from('hello world', 'utf8').toString('base64')
    await expect(parsePayslipPdf(notPdf)).rejects.toThrow(/PDF/)
  })
})
