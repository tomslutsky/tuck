import type { MobileSnapshot } from '@tuck/shared/mobile'

export function homeModel(data: MobileSnapshot) {
  const month = [...data.months].sort((a, b) => b.key.localeCompare(a.key))[0]
  if (!month) return null
  const [year, index] = month.key.split('-').map(Number)
  const days = new Date(Date.UTC(year, index, 0)).getUTCDate()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(data.generatedAt))
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  const current = month.key === part('year') + '-' + part('month')
  const today = current ? Number(part('day')) : days
  const base = { month, today, days, current }
  const p = month.plan
  if (
    !p ||
    p.daily.length !== days + 1 ||
    (p.forecast && p.forecast.length !== days + 1)
  )
    return { ...base, plan: null }
  const cents = (v: number) => Math.round(v * 100)
  const fixed = p.fixed.reduce((sum, row) => sum + cents(row.amount), 0)
  const budget =
    cents(p.income) - cents(p.savings) - cents(month.oneOff) - fixed
  const spent = cents(p.daily[today])
  return {
    ...base,
    plan: {
      ...p,
      budget: budget / 100,
      spent: spent / 100,
      remaining: (budget - spent) / 100,
    },
  }
}
