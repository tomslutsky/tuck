import { mobileSnapshotSchema } from '@tuck/shared/mobile'
import type { MobileSnapshot } from '@tuck/shared/mobile'

type Tx = MobileSnapshot['transactions'][number]
const rows: Array<[string, string, string, number, Partial<Tx>?]> = [
  ['2027-01-17', 'קפה במורד', 'מסעדות', -46, { pending: true }],
  ['2027-01-16', 'שוק הצפון', 'מזון', -362],
  ['2027-01-15', 'סטודיו נייר', 'בית', 120],
  ['2027-01-14', 'רכבת', 'תחבורה', -210],
  ['2027-01-12', 'סטודיו נייר', 'בית', -240],
  ['2027-01-11', 'מרכז האופניים', 'חד פעמי', -600, { installment: '2/3' }],
  ['2027-01-10', 'מטבח הגינה', 'מסעדות', -194],
  ['2027-01-08', 'מכולת הפינה', 'מזון', -468],
  ['2027-01-04', 'שכר דירה', 'דיור', -2800],
  ['2027-01-01', 'משכורת', 'הכנסה', 12400],
  ['2026-12-26', 'שוק הצפון', 'מזון', -1250],
  ['2026-12-10', 'מטבח הגינה', 'מסעדות', -370],
  ['2026-12-04', 'שכר דירה', 'דיור', -2800],
  ['2026-12-01', 'משכורת', 'הכנסה', 12100],
]
export const snapshot = mobileSnapshotSchema.parse({
  generatedAt: '2027-01-17T16:30:00Z',
  partial: false,
  coverage: [
    { name: 'בנק • 01', date: '2027-01-17' },
    { name: 'MAX • 02', date: '2027-01-17' },
    { name: 'כאל • 03', date: '2027-01-17' },
  ],
  months: [
    {
      key: '2027-01',
      income: 12400,
      operating: 4200,
      oneOff: 600,
      categories: [
        { name: 'דיור', amount: 2800 },
        { name: 'מזון', amount: 830 },
        { name: 'מסעדות', amount: 240 },
        { name: 'תחבורה', amount: 210 },
        { name: 'בית', amount: 120 },
      ],
      debits: [
        { date: '2027-01-20', amount: 1624 },
        { date: '2027-01-25', amount: 330 },
      ],
    },
    {
      key: '2026-12',
      income: 12100,
      operating: 4420,
      oneOff: 0,
      categories: [
        { name: 'דיור', amount: 2800 },
        { name: 'מזון', amount: 1250 },
        { name: 'מסעדות', amount: 370 },
      ],
      debits: [],
    },
  ],
  transactions: rows.map(([date, description, category, amount, extra], i) => ({
    id: 'demo-' + i,
    date,
    description,
    category,
    amount,
    account:
      category === 'דיור' || category === 'הכנסה' || i === 0
        ? 'בנק • 01'
        : [2, 3, 4].includes(i)
          ? 'כאל • 03'
          : 'MAX • 02',
    currency: 'ILS',
    pending: false,
    ...extra,
  })),
  wealth: {
    total: 328500,
    asOf: '2027-01-17',
    items: [
      { name: 'בנק • 01', amount: 28500 },
      { name: 'תיק השקעות', amount: 95000 },
      { name: 'פנסיה • לא נזילה', amount: 205000 },
    ],
    notes: ['יתרת הפנסיה נכונה ל־31.12.2026', 'שווי ההשקעות נכון ל־17.1.2027'],
  },
} satisfies MobileSnapshot)
