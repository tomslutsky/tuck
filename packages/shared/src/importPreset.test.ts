import { describe, expect, it } from 'vitest'
import {
  applyImportPreset,
  importPresetSchema,
  parseDelimitedTable,
} from './index.ts'

describe('parseDelimitedTable', () => {
  it('parses UTF-8 BOM CSV with quoted fields, escaped quotes, and Hebrew text', () => {
    const csv = [
      '\uFEFFתאריך,תיאור,סכום,יתרה',
      '15/03/2026,"סופרמרקט ""השכונה"", תל אביב",-245.90,12450.10',
      '16/03/2026,"קפה בוקר",-18.00,12432.10',
    ].join('\r\n')

    const table = parseDelimitedTable(csv)
    expect(table.headers).toEqual(['תאריך', 'תיאור', 'סכום', 'יתרה'])
    expect(table.rows).toHaveLength(2)
    expect(table.rows[0]['תיאור']).toBe('סופרמרקט "השכונה", תל אביב')
    expect(table.rows[0]['סכום']).toBe('-245.90')
  })

  it('auto-detects semicolon and tab delimiters', () => {
    const semi = 'Date;Description;Amount\n2026-03-01;Bakery;-12.5\n'
    expect(parseDelimitedTable(semi).rows[0]).toEqual({
      Date: '2026-03-01',
      Description: 'Bakery',
      Amount: '-12.5',
    })

    const tsv = 'Date\tDescription\tAmount\n2026-03-02\tTransit\t-6.0\n'
    expect(parseDelimitedTable(tsv).rows[0]).toEqual({
      Date: '2026-03-02',
      Description: 'Transit',
      Amount: '-6.0',
    })
  })

  it('applies skipRows before header parsing and delimiter detection so title rows work like parseXlsxTable', () => {
    const csvWithBanner = [
      'Monthly Card Statement',
      'Exported on 2026-03-20',
      'Date;Description;Amount',
      '2026-03-01;Bakery;-12.50',
      '2026-03-02;Transit;-6.00',
    ].join('\n')

    const table = parseDelimitedTable(csvWithBanner, { skipRows: 2 })
    expect(table.headers).toEqual(['Date', 'Description', 'Amount'])
    expect(table.rows).toEqual([
      { Date: '2026-03-01', Description: 'Bakery', Amount: '-12.50' },
      { Date: '2026-03-02', Description: 'Transit', Amount: '-6.00' },
    ])

    const batch = applyImportPreset(table.rows, {
      schema: 'famfin.preset/v1',
      name: 'Card Export With Banner',
      target: 'bank/v1',
      provider: 'north_card',
      accountKind: 'card',
      accountNumber: 'CARD-4242',
      currency: 'ILS',
      skipRows: 2,
      dateFormat: 'YYYY-MM-DD',
      amountMode: 'signed',
      columns: {
        date: 'Date',
        description: 'Description',
        amount: 'Amount',
      },
    })
    expect(batch.kind).toBe('bank/v1')
    if (batch.kind === 'bank/v1') {
      // Must NOT double-skip rows after parseDelimitedTable already skipped the banner
      expect(batch.payload.accounts[0]?.txns).toHaveLength(2)
    }
  })
})

describe('applyImportPreset', () => {
  it('maps signed Hebrew CSV rows with DD/MM/YYYY dates into a validated bank/v1 batch', () => {
    const csv = [
      'תאריך,תיאור,סכום,יתרה,אסמכתא,הערה',
      '15/03/2026,שופרסל שלי,-312.40,"14,200.60",REF-101,קניות שבועיות',
      '20/03/2026,משכורת חודשית,18500.00,"32,700.60",REF-102,',
    ].join('\n')

    const { rows } = parseDelimitedTable(csv)
    const preset = importPresetSchema.parse({
      schema: 'famfin.preset/v1',
      name: 'Fictional Israeli Bank CSV',
      target: 'bank/v1',
      provider: 'fictional_bank',
      accountKind: 'bank',
      accountNumber: '12-345-67890',
      currency: 'ILS',
      dedupStrategy: 'movement',
      dateFormat: 'DD/MM/YYYY',
      amountMode: 'signed',
      columns: {
        date: 'תאריך',
        description: 'תיאור',
        amount: 'סכום',
        balance: 'יתרה',
        reference: 'אסמכתא',
        memo: 'הערה',
      },
    })

    const batch = applyImportPreset(rows, preset, {
      batchId: 'preset-test-bank-01',
      scrapedAt: '2026-03-21T08:00:00Z',
    })

    expect(batch.schema).toBe('famfin.batch/v1')
    expect(batch.kind).toBe('bank/v1')
    if (batch.kind === 'bank/v1') {
      expect(batch.payload.batchId).toBe('preset-test-bank-01')
      expect(batch.payload.source.provider).toBe('fictional_bank')
      expect(batch.payload.source.accountKind).toBe('bank')
      expect(batch.payload.source.dedupStrategy).toBe('movement')
      expect(batch.payload.coverage.startDate).toBe('2026-03-15')

      const account = batch.payload.accounts[0]
      expect(account.accountNumber).toBe('12-345-67890')
      expect(account.balance).toBe(32700.6)
      expect(account.balanceDate).toBe('2026-03-20')
      expect(account.txns).toHaveLength(2)
      expect(account.txns[0]).toMatchObject({
        date: '2026-03-15',
        originalAmount: -312.4,
        chargedAmount: -312.4,
        originalCurrency: 'ILS',
        description: 'שופרסל שלי',
        identifier: 'REF-101',
        memo: 'קניות שבועיות',
      })
      expect(account.txns[1]).toMatchObject({
        date: '2026-03-20',
        originalAmount: 18500,
        description: 'משכורת חודשית',
      })
    }
  })

  it('maps debit_credit rows with YYYY-MM-DD dates and skipRows into bank/v1', () => {
    const csv = [
      'Date,Description,Debit,Credit,Category',
      'SUMMARY,Opening Balance,,,',
      '2026-02-01,Electric Utility,420.00,,Utilities',
      '2026-02-05,Tax Refund,,1250.50,Income',
    ].join('\n')

    const { rows } = parseDelimitedTable(csv)
    const batch = applyImportPreset(
      rows,
      {
        schema: 'famfin.preset/v1',
        name: 'Debit/Credit Bank Export',
        target: 'bank/v1',
        provider: 'north_bank',
        accountKind: 'card',
        accountNumber: 'CARD-9999',
        currency: 'USD',
        skipRows: 1,
        dateFormat: 'YYYY-MM-DD',
        amountMode: 'debit_credit',
        columns: {
          date: 'Date',
          description: 'Description',
          debit: 'Debit',
          credit: 'Credit',
          category: 'Category',
        },
      },
      { scrapedAt: '2026-02-10T09:00:00Z' },
    )

    expect(batch.kind).toBe('bank/v1')
    if (batch.kind === 'bank/v1') {
      const txns = batch.payload.accounts[0].txns
      expect(txns).toHaveLength(2)
      expect(txns[0].chargedAmount).toBe(-420)
      expect(txns[0].category).toBe('Utilities')
      expect(txns[1].chargedAmount).toBe(1250.5)
      expect(txns[1].category).toBe('Income')
    }
  })

  it('maps brokerage CSV rows into a validated brokerage/v1 batch', () => {
    const csv = [
      'Trade Date,Action,Symbol,Qty,Price,Amount,Currency,Description,Ref',
      '2026-01-10,Buy,VTI,5,280.00,-1400.00,USD,Bought VTI,TRD-1',
      '2026-02-15,Dividend,VTI,,,18.75,USD,Quarterly Dividend,DIV-1',
      '2026-02-15,Withholding Tax,VTI,,,-4.69,USD,US Tax Withheld,TAX-1',
    ].join('\n')

    const { rows } = parseDelimitedTable(csv)
    const batch = applyImportPreset(rows, {
      schema: 'famfin.preset/v1',
      name: 'Fictional Broker CSV',
      target: 'brokerage/v1',
      provider: 'northstar_broker',
      accountNumber: 'NS-1001',
      currency: 'USD',
      dateFormat: 'YYYY-MM-DD',
      amountMode: 'signed',
      columns: {
        date: 'Trade Date',
        action: 'Action',
        symbol: 'Symbol',
        quantity: 'Qty',
        price: 'Price',
        amount: 'Amount',
        currency: 'Currency',
        description: 'Description',
        reference: 'Ref',
      },
    })

    expect(batch.kind).toBe('brokerage/v1')
    if (batch.kind === 'brokerage/v1') {
      expect(batch.payload.provider).toBe('northstar_broker')
      expect(batch.payload.coverageStart).toBe('2026-01-10')
      expect(batch.payload.coverageEnd).toBe('2026-02-15')
      const activities = batch.payload.accounts[0].activities
      expect(activities).toHaveLength(3)
      expect(activities[0]).toMatchObject({
        externalId: 'TRD-1',
        activityType: 'buy',
        symbol: 'VTI',
        quantity: 5,
        price: 280,
        amount: -1400,
        currency: 'USD',
      })
      expect(activities[1].activityType).toBe('dividend')
      expect(activities[2].activityType).toBe('withholding_tax')
    }
  })

  it('derives deterministic content-based batchId when caller omits batchId', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-03-01,Bakery,-12.50',
      '2026-03-02,Transit,-6.00',
    ].join('\n')
    const { rows } = parseDelimitedTable(csv)
    const preset = {
      schema: 'famfin.preset/v1' as const,
      name: 'Deterministic Preset',
      target: 'bank/v1' as const,
      provider: 'revolut',
      accountKind: 'bank' as const,
      accountNumber: 'REV-1',
      currency: 'EUR',
      dateFormat: 'YYYY-MM-DD' as const,
      amountMode: 'signed' as const,
      columns: {
        date: 'Date',
        description: 'Description',
        amount: 'Amount',
      },
    }

    const first = applyImportPreset(rows, preset, {
      scrapedAt: '2026-03-05T10:00:00Z',
    })
    const second = applyImportPreset(rows, preset, {
      scrapedAt: '2026-03-09T18:30:00Z',
    })
    const modified = applyImportPreset(
      [...rows, { Date: '2026-03-03', Description: 'Tea', Amount: '-4.00' }],
      preset,
      { scrapedAt: '2026-03-05T10:00:00Z' },
    )

    expect(first.kind).toBe('bank/v1')
    expect(second.kind).toBe('bank/v1')
    expect(modified.kind).toBe('bank/v1')
    if (
      first.kind === 'bank/v1' &&
      second.kind === 'bank/v1' &&
      modified.kind === 'bank/v1'
    ) {
      expect(first.payload.batchId).toBe(second.payload.batchId)
      expect(first.payload.batchId).not.toBe(modified.payload.batchId)
      expect(first.payload.batchId).toMatch(/^preset-revolut-[0-9a-f]{16}$/)
    }
  })
})
