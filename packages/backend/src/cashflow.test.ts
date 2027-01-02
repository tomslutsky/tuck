import { afterEach, describe, expect, it } from 'vitest'
import { createLocalBackend, getMonthlyCashFlow } from './index.ts'
import type { RawIngestionPayload } from '@tuck/shared'
import type { LocalBackend } from './index.ts'

describe('Monthly Cash Flow engine', () => {
  const backends: Array<LocalBackend> = []

  function boot() {
    const backend = createLocalBackend({ dbPath: ':memory:' })
    backends.push(backend)
    return backend
  }

  afterEach(() => {
    while (backends.length > 0) {
      backends.pop()?.close()
    }
  })

  it('uses recurring deposits across a job change, preserves history and respects overrides', async () => {
    const backend = boot()
    const caller = backend.createCaller()
    const credit = (date:string,description:string,amount:number)=>({
      type:'normal' as const, date:date+'T08:00:00Z',processedDate:date+'T08:00:00Z',
      originalAmount:amount,chargedAmount:amount,originalCurrency:'ILS',description,status:'completed' as const,
      category:'הכנסות ומשכורת',
    })
    await caller.sync.ingestBankBatch({
      batchId:'income-switch',source:{collector:'test',collectorVersion:'1',provider:'hapoalim',mode:'fixture'},
      coverage:{startDate:'2026-08-01',scrapedAt:'2027-01-10T12:00:00Z',combineInstallments:false},
      accounts:[{accountNumber:'001',currency:'ILS',txns:[
        ...['08','09','10'].map(m=>credit('2026-'+m+'-05','מעסיק קודם',9000)),
        credit('2026-11-05','מעסיק חדש',2200),
        credit('2026-12-05','מעסיק חדש',10000),
        credit('2027-01-05','מעסיק חדש',10200),
        ...['10','11','12'].map(m=>credit('2026-'+m+'-20','קצבת ילדים',150)),
      ]}]
    })
    const income=(day:string)=>backend.runQuery(getMonthlyCashFlow,{month:'2027-01',nowIso:'2027-01-'+day+'T12:00:00Z'}).income
    expect(income('01')).toMatchObject({actual:0,expected:10150,source:'recurring',confidence:'medium',possiblePayerChange:true})
    expect(income('06')).toMatchObject({actual:10200,expected:10350})
    expect(backend.runQuery(getMonthlyCashFlow,{month:'2026-11',nowIso:'2027-01-01'}).income.actual).toBe(2350)
    await caller.cashflow.updateSettings({expectedMonthlyIncome:11000})
    expect(income('01')).toMatchObject({source:'override',expected:11000})
  })

  it('separates income, fixed/variable spending, savings, card settlements, installments, earmarks and future_debits', async () => {
    const backend = boot()
    const caller = backend.createCaller()

    const bankBatch: RawIngestionPayload = {
      batchId: 'cf-bank-2026-12',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'hapoalim',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-10-01',
        scrapedAt: '2026-12-21T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '12-345-67890',
          currency: 'ILS',
          balance: 38_000,
          balanceDate: '2026-12-21',
          txns: [
            // Prior month (November) baseline
            {
              type: 'normal',
              identifier: 'nov-sal',
              date: '2026-11-10',
              processedDate: '2026-11-10',
              originalAmount: 25_000,
              originalCurrency: 'ILS',
              chargedAmount: 25_000,
              description: 'משכורת חודשית',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'nov-rent',
              date: '2026-11-01',
              processedDate: '2026-11-01',
              originalAmount: -7_000,
              originalCurrency: 'ILS',
              chargedAmount: -7_000,
              description: 'שכר דירה',
              status: 'completed',
            },
            // Current month (December)
            {
              type: 'normal',
              identifier: 'dec-sal',
              date: '2026-12-10',
              processedDate: '2026-12-10',
              originalAmount: 25_000,
              originalCurrency: 'ILS',
              chargedAmount: 25_000,
              description: 'משכורת חודשית',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'dec-rent',
              date: '2026-12-01',
              processedDate: '2026-12-01',
              originalAmount: -7_000,
              originalCurrency: 'ILS',
              chargedAmount: -7_000,
              description: 'שכר דירה',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'dec-ibkr',
              date: '2026-12-12',
              processedDate: '2026-12-12',
              originalAmount: -4_500,
              originalCurrency: 'ILS',
              chargedAmount: -4_500,
              description: 'העברה אינטראקטיב IBKR',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'dec-card-settle',
              date: '2026-12-02',
              processedDate: '2026-12-02',
              originalAmount: -8_400,
              originalCurrency: 'ILS',
              chargedAmount: -8_400,
              description: 'חיוב ויזה כאל',
              status: 'completed',
            },
          ],
        },
      ],
    }

    const cardBatch: RawIngestionPayload = {
      batchId: 'cf-card-2026-12',
      source: {
        collector: 'israeli-bank-scrapers',
        collectorVersion: '6.13.3',
        provider: 'visaCal',
        mode: 'fixture',
      },
      coverage: {
        startDate: '2026-10-01',
        scrapedAt: '2026-12-21T08:00:00.000Z',
        combineInstallments: false,
      },
      accounts: [
        {
          accountNumber: '4580',
          currency: 'ILS',
          balance: -6_850,
          txns: [
            // Prior month variable spending
            {
              type: 'normal',
              identifier: 'nov-groc',
              date: '2026-11-15',
              processedDate: '2026-12-02',
              originalAmount: -3_000,
              originalCurrency: 'ILS',
              chargedAmount: -3_000,
              description: 'שופרסל שלי',
              status: 'completed',
            },
            // December regular groceries
            {
              type: 'normal',
              identifier: 'dec-groc',
              date: '2026-12-14',
              processedDate: '2027-01-02',
              originalAmount: -2_200,
              originalCurrency: 'ILS',
              chargedAmount: -2_200,
              description: 'שופרסל שלי',
              status: 'completed',
            },
            // December installment (1 of 4)
            {
              type: 'installments',
              identifier: 'dec-ins',
              date: '2026-12-16',
              processedDate: '2027-01-02',
              originalAmount: -4_800,
              originalCurrency: 'ILS',
              chargedAmount: -1_200,
              description: 'ביטוח ישיר רכב',
              status: 'completed',
              installments: { number: 1, total: 4 },
            },
            // December vacation flight (will be linked to earmark)
            {
              type: 'normal',
              identifier: 'dec-flight',
              date: '2026-12-18',
              processedDate: '2027-01-02',
              originalAmount: -5_000,
              originalCurrency: 'ILS',
              chargedAmount: -5_000,
              description: 'אל על טיסה',
              status: 'completed',
            },
            // December one-off repair
            {
              type: 'normal',
              identifier: 'dec-repair',
              date: '2026-12-19',
              processedDate: '2027-01-02',
              originalAmount: -1_500,
              originalCurrency: 'ILS',
              chargedAmount: -1_500,
              description: 'מוסך התיקון',
              status: 'completed',
            },
            // December card refund that fully cancels a purchase
            {
              type: 'normal',
              identifier: 'dec-zara-buy',
              date: '2026-12-10',
              processedDate: '2027-01-02',
              originalAmount: -400,
              originalCurrency: 'ILS',
              chargedAmount: -400,
              description: 'ZARA TLV',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'dec-zara-refund',
              date: '2026-12-12',
              processedDate: '2027-01-02',
              originalAmount: 400,
              originalCurrency: 'ILS',
              chargedAmount: 400,
              description: 'ZARA TLV',
              status: 'completed',
            },
            // Card replacement transfer pair (auto-excluded as transfer)
            {
              type: 'normal',
              identifier: 'dec-card-xfer-out',
              date: '2026-12-20',
              processedDate: '2027-01-02',
              originalAmount: -4_987.27,
              originalCurrency: 'ILS',
              chargedAmount: -4_987.27,
              description: 'העברת חיובים לכרטיס תחליפי',
              category: 'ציוד ומשרד',
              status: 'completed',
            },
            {
              type: 'normal',
              identifier: 'dec-card-xfer-in',
              date: '2026-12-20',
              processedDate: '2027-01-02',
              originalAmount: 4_987.27,
              originalCurrency: 'ILS',
              chargedAmount: 4_987.27,
              description: 'העברת חיובים לכרטיס תחליפי',
              category: 'ציוד ומשרד',
              status: 'completed',
            },
          ],
        },
      ],
      futureDebits: [
        {
          amount: -6_850,
          amountCurrency: 'ILS',
          chargeDate: '2027-01-02',
        },
      ],
    }

    await caller.sync.ingestBankBatch(bankBatch)
    await caller.sync.ingestBankBatch(cardBatch)

    // Configure emergency floor + category target + vacation earmark
    await caller.cashflow.updateSettings({
      emergencyFloor: 10_000,
      expectedSalaryDay: 10,
      variableBudget: 6_000,
    })
    await caller.cashflow.setCategoryTarget({
      category: 'מזון וסופר',
      targetAmount: 3_500,
    })

    // Vacation earmark: started Oct 2026 -> 3 months (Oct, Nov, Dec) * 2,500 = 7,500 accrued
    const { id: vacationId } = await caller.cashflow.upsertEarmark({
      name: 'חופשה משפחתית',
      targetAmount: 30_000,
      targetDate: '2027-10',
      monthlyContribution: 2_500,
      initialBalance: 0,
      startMonth: '2026-10',
    })

    // Link flight transaction to vacation earmark & mark repair as one-off
    const txns = await caller.ledger.listTransactions({ limit: 50 })
    const flightTxn = txns.find((t) => t.description.includes('אל על'))!
    const repairTxn = txns.find((t) => t.description.includes('מוסך'))!

    await caller.ledger.updateTransactionHousehold({
      transactionId: flightTxn.id,
      category: 'פנאי וחופשות',
      earmarkId: vacationId,
    })
    await caller.ledger.updateTransactionHousehold({
      transactionId: repairTxn.id,
      category: 'תחבורה ורכב',
      oneOff: true,
    })

    const cf = backend.runQuery(getMonthlyCashFlow, {
      month: '2026-12',
      nowIso: '2026-12-21T10:00:00.000Z',
    })

    // Income
    expect(cf.income.actual).toBe(25_000)

    // Operating spending: rent (7,000) + insurance installment 1/4 (1,200) + groceries (2,200) = 10,400
    // (flight 5,000 released from earmark; repair 1,500 is one-off / below the line; Zara 400/-400 nets to 0!)
    expect(cf.spending.operating).toBe(10_400)
    expect(cf.spending.oneOff).toBe(1_500)
    expect(cf.spending.total).toBe(11_900)
    expect(cf.spending.target).toBe(6_000)
    expect(cf.spending.targetSource).toBe('budget')

    // Savings: IBKR actual transfer (4,500) is tracked separately from monthly
    // paycheck commitment unless plannedSavings is explicitly set; earmark contrib = 2,500.
    expect(cf.savings.actual).toBe(4_500)
    expect(cf.savings.earmarkContributionsThisMonth).toBe(2_500)
    expect(cf.savings.totalCommittedThisMonth).toBe(2_500)
    // Remaining to spend: 25,000 (income) - 2,500 (earmark) - 10,400 (operating) = 12,100
    expect(cf.spending.remainingToSpend).toBe(12_100)

    // Earmark balance: 3 * 2,500 = 7,500 accrued - 5,000 flight = 2,500 left locked in checking
    expect(cf.earmarks.items).toHaveLength(1)
    expect(cf.earmarks.items[0]!.accruedBalance).toBe(2_500)
    expect(cf.earmarks.items[0]!.spentThisMonth).toBe(5_000)
    expect(cf.earmarks.totalLockedInChecking).toBe(2_500)

    // Open installments ahead: 3 remaining * 1,200 = 3,600
    expect(cf.openInstallments.items).toHaveLength(1)
    expect(cf.openInstallments.totalRemainingAhead).toBe(3_600)

    // Card settlement excluded from spending, shown in excluded strip
    expect(cf.excluded.cardSettlementsTotal).toBe(8_400)

    // Forward cash floor: 38,000 - 6,850 (future_debits) - 10,000 (floor) - 2,500 (locked earmark) = 18,650
    expect(cf.forwardCash.checkingBalance).toBe(38_000)
    expect(cf.forwardCash.upcomingCardDebitsTotal).toBe(6_850)
    expect(cf.forwardCash.upcomingCardDebitsSource).toBe('future_debits')
    expect(cf.forwardCash.emergencyFloor).toBe(10_000)
    expect(cf.forwardCash.lockedEarmarks).toBe(2_500)
    expect(cf.forwardCash.freeAboveFloor).toBe(18_650)

    // Category target surfaced cleanly
    const groceriesCat = cf.categories.find((c) => c.category === 'מזון וסופר')
    expect(groceriesCat?.target).toBe(3_500)
    expect(groceriesCat?.avg3m).toBe(3_000)

    // Pause December contribution on vacation earmark -> drops contrib to 0, balance to 0
    await caller.cashflow.setEarmarkMonthOverride({
      earmarkId: vacationId,
      monthKey: '2026-12',
      amount: 0,
    })
    const cfPaused = backend.runQuery(getMonthlyCashFlow, {
      month: '2026-12',
      nowIso: '2026-12-21T10:00:00.000Z',
    })
    expect(cfPaused.earmarks.items[0]!.thisMonthContribution).toBe(0)
    expect(cfPaused.earmarks.items[0]!.isOverriddenThisMonth).toBe(true)
    expect(cfPaused.earmarks.items[0]!.accruedBalance).toBe(0)
    expect(cfPaused.forwardCash.freeAboveFloor).toBe(21_150)

    // Re-ingest a fresh batch covering the same card txns -> household overlay preserved!
    await caller.sync.ingestBankBatch({
      ...cardBatch,
      batchId: 'cf-card-2026-12-resync',
    })
    const txnsAfterResync = await caller.ledger.listTransactions({ limit: 50 })
    const flightAfter = txnsAfterResync.find((t) =>
      t.description.includes('אל על'),
    )!
    const repairAfter = txnsAfterResync.find((t) =>
      t.description.includes('מוסך'),
    )!
    expect(flightAfter.household?.earmarkId).toBe(vacationId)
    expect(repairAfter.household?.oneOff).toBe(true)
  })
})
