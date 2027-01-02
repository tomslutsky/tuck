import { isCardAccount, normalizeProviderCurrency } from '@tuck/shared'
import { createAliasMap } from './adapter.ts'
import { formatIsraelDate } from './snapshotBuilder.ts'
import type { AccountSummaryDto, MonthlyCashFlowDto } from '@tuck/backend'
import type { TuckSnapshot } from '@tuck/shared'
import type { MobileSnapshot } from '@tuck/shared/mobile'

type Debit = MobileSnapshot['months'][number]['debits'][number]
const cents = (n: number) => Math.round(n * 100)

// Neither raw identifiers nor bank account suffixes cross this boundary.
function suffix(account: string) {
  return /^(?:\d{4}|\d{13,19}|[*xX•]+\d{4})$/.test(account)
    ? account.slice(-4)
    : undefined
}

export function attachCardDetails(
  mobile: MobileSnapshot,
  raw: TuckSnapshot,
  accounts: AccountSummaryDto[],
  upcoming: MonthlyCashFlowDto['forwardCash']['upcomingDebits'],
) {
  const asOf = formatIsraelDate(raw.generatedAt)
  const alias = createAliasMap(
    'account',
    accounts.map((a) => a.provider + ':' + a.accountNumber),
  )
  const cards = accounts.filter(isCardAccount).map((a) => ({
    provider: a.provider,
    alias: alias(a.provider + ':' + a.accountNumber),
    lastFour: suffix(a.accountNumber),
    balance: a.balance,
    currency: normalizeProviderCurrency(a.currency),
    cycles: new Map<
      string,
      { minor: number; ids: string[]; currency: string; valid: boolean }
    >(),
  }))
  const byAlias = new Map(cards.map((c) => [c.alias, c]))
  for (const [index, tx] of raw.transactions.entries()) {
    const card = byAlias.get(tx.accountAlias)
    if (!card || card.provider !== tx.provider) continue
    const row = mobile.transactions[index]
    if (card.lastFour) {
      row.lastFour = card.lastFour
      row.account = card.provider + ' • ' + card.lastFour
    }
    if (tx.status !== 'completed') continue
    const date = formatIsraelDate(tx.processedDate)
    if (date < asOf || date <= formatIsraelDate(tx.date)) continue
    const cycle = card.cycles.get(date) ?? {
      minor: 0,
      ids: [],
      currency: row.currency,
      valid: true,
    }
    cycle.minor -= cents(tx.chargedAmount)
    cycle.valid &&= cycle.currency === row.currency
    cycle.ids.push(tx.id)
    card.cycles.set(date, cycle)
  }
  const used = new Set<string>()
  const debits: Debit[] = []
  for (const d of upcoming) {
    if (d.amountIls == null || (d.chargeDate && d.chargeDate < asOf)) continue
    const open = d.source === 'open_card_balance'
    const candidates = cards.filter((c) => c.provider === d.provider)
    const matches = candidates.filter((c) => {
      if (open)
        return (
          !used.has(c.alias) &&
          c.balance != null &&
          c.currency === d.currency &&
          -cents(c.balance) === cents(d.amount)
        )
      const cycle = d.chargeDate && c.cycles.get(d.chargeDate)
      return (
        cycle &&
        cycle.valid &&
        cycle.currency === d.currency &&
        cycle.minor === cents(d.amount)
      )
    })
    // Equal open balances each represent one account; reported totals may instead span multiple cards.
    const duplicate =
      !open &&
      upcoming.some(
        (other) =>
          other !== d &&
          other.provider === d.provider &&
          other.chargeDate === d.chargeDate &&
          other.amount === d.amount &&
          other.currency === d.currency,
      )
    const card = open
      ? matches[0]
      : !duplicate && matches.length === 1
        ? matches[0]
        : undefined
    if (open && card) used.add(card.alias)
    const date = open && card ? [...card.cycles.keys()].sort()[0] : d.chargeDate
    const cycle = date && card?.cycles.get(date)
    const linked =
      cycle &&
      cycle.valid &&
      cycle.currency === d.currency &&
      cycle.minor === cents(d.amount)
    debits.push({
      provider: d.provider,
      amount: d.amountIls,
      date: linked ? date : d.chargeDate,
      source: open ? (linked ? 'reconciled' : 'open') : 'reported',
      ...(card?.lastFour ? { lastFour: card.lastFour } : {}),
      ...(linked ? { transactionIds: cycle.ids } : {}),
    })
  }
  mobile.months[0].debits = debits.sort((a, b) =>
    (a.date ?? 'z').localeCompare(b.date ?? 'z'),
  )
}
