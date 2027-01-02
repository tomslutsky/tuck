import { z } from 'zod'

// Keep this entry point portable. Android only needs Zod and the display contract.
const name = z.string().min(1)
const item = z.strictObject({ name, amount: z.number() })
const lastFour = z.string().regex(/^\d{4}$/)
const debit = z.strictObject({
  date: z.iso.date().nullable(),
  amount: z.number(),
  provider: name.optional(),
  lastFour: lastFour.optional(),
  source: z.enum(['reported', 'reconciled', 'open']).optional(),
  transactionIds: z.array(name).optional(),
})
const plan = z.strictObject({
  incomeSource: z.enum(['actual', 'override', 'avg3m', 'recurring']).optional(),
  incomeConfidence: z.enum(['low', 'medium', 'high']).optional(),
  possiblePayerChange: z.boolean().optional(),
  salaryDay: z.number().int().min(1).max(31).optional(),
  savingsConfigured: z.boolean().optional(),
  averageToDate: z.number().optional(),
  income: z.number(),
  savings: z.number(),
  checking: z.number().nullable(),
  fixed: z.array(
    item.extend({
      date: z.iso.date().nullable(),
      paid: z.boolean(),
      source: z
        .enum(['recorded', 'scheduled', 'pending', 'estimated'])
        .optional(),
      installment: z.boolean().optional(),
      priorUnconfirmed: z.boolean().optional(),
    }),
  ),
  categories: z.array(item),
  daily: z.array(z.number()).min(29).max(32),
  forecast: z.array(z.number()).min(29).max(32).nullable(),
})
const month = z.strictObject({
  plan: plan.optional(),
  key: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  income: z.number(),
  operating: z.number(),
  oneOff: z.number(),
  categories: z.array(item),
  debits: z.array(debit),
})

const transaction = z.strictObject({
  id: name,
  date: z.iso.date(),
  description: z.string(),
  category: name,
  amount: z.number(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  pending: z.boolean(),
  account: name,
  lastFour: lastFour.optional(),
  installment: z.string().optional(),
})

export const mobileSnapshotSchema = z.strictObject({
  generatedAt: z.iso.datetime({ offset: true }),
  coverage: z.array(z.strictObject({ name, date: z.iso.date().nullable() })),
  partial: z.boolean(),
  months: z.array(month),
  transactions: z.array(transaction).max(25_000),
  wealth: z.strictObject({
    history: z
      .array(z.strictObject({ date: z.iso.date(), amount: z.number() }))
      .max(366)
      .optional(),
    total: z.number(),
    asOf: z.iso.date(),
    items: z.array(item),
    notes: z.array(z.string()),
  }),
})

export type MobileSnapshot = z.infer<typeof mobileSnapshotSchema>
