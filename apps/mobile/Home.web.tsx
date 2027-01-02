import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Coffee,
  CornerDownLeft,
  Eye,
  EyeOff,
  Info,
  Moon,
  ShoppingBasket,
  Sun,
} from 'lucide-react'
import { snapshot } from './demo'

const month = snapshot.months[0]
const ledger = snapshot.transactions
const cards = ['MAX • 02', 'כאל • 03']
// January demo only. The paid rent is already in the ledger, the bill is still due.
const today = 17
const rent = ledger.find(
  (t) => t.date.startsWith(month.key) && t.description === 'שכר דירה',
)!
const electricity = 500
const fixed = -rent.amount + electricity
const variable = ledger.filter(
  (t) =>
    t.date.startsWith(month.key) &&
    t !== rent &&
    t.category !== 'חד פעמי' &&
    t.category !== 'הכנסה',
)
const regular = Array.from({ length: today + 1 }, (_, day) =>
  variable
    .filter((t) => Number(t.date.slice(-2)) <= day)
    .reduce((sum, t) => sum - t.amount, 0),
)
const spent = regular[today]
const categories = [...new Set(variable.map((t) => t.category))].map(
  (name) => ({ name, items: variable.filter((t) => t.category === name) }),
)
// Illustrative cumulative variable spending for a typical January.
const typical = [
  0, 60, 160, 230, 250, 340, 490, 520, 610, 780, 910, 990, 1170, 1320, 1410,
  1580, 1690, 1770, 1950, 2130, 2340, 2580, 2700, 2860, 3030, 3450, 3660, 3900,
  4010, 4250, 4490, 4610,
]
const number = new Intl.NumberFormat('he-IL')
// Fictional plan and three-month comparison for the January preview.
const end = typical.length - 1
const savings = 4000
const budget = month.income - savings - month.oneOff - fixed
const remaining = budget - spent
const forecast = typical.map((v, i) =>
  i <= today ? regular[i] : spent + v - typical[today],
)
const margin = budget - forecast[end]
const x = (day: number) => 6 + ((day - 1) * 306) / (end - 1)
const y = (amount: number) =>
  112 - (amount * 92) / Math.max(budget, ...forecast)
const path = (values: Array<number>, start: number, stop: number) =>
  values
    .slice(start, stop + 1)
    .map((v, i) => (i ? 'L' : 'M') + x(i + start) + ' ' + y(v))
    .join(' ')
// Fictional August–December balances for the demo.
const history = [306000, 312000, 310500, 319000, 324000, snapshot.wealth.total]
const bank = 28500
const debits = month.debits.reduce((sum, d) => sum + d.amount, 0)

export function Home({
  dark,
  toggle,
  cashflow,
  transactions,
  wealth,
}: {
  dark: boolean
  toggle: () => void
  cashflow: () => void
  transactions: (id?: string) => void
  wealth: () => void
}) {
  const [hidden, hide] = useState(false)
  const [panel, show] = useState('')
  const [category, setCategory] = useState('')
  const [day, setDay] = useState(today)
  const selected = variable.filter((t) => Number(t.date.slice(-2)) === day)
  const flip = (id: string) => show(panel === id ? '' : id)
  const amount = (n: number, signed = false) => (
    <bdi className="money" dir="ltr">
      {hidden
        ? '••••'
        : (n < 0 ? '−' : signed ? '+' : '') + '₪' + number.format(Math.abs(n))}
    </bdi>
  )
  return (
    <div className={'home' + (dark ? ' night' : '')} dir="rtl">
      <div className="mast">
        <strong dir="ltr">
          Tuck<span>.</span>
        </strong>
        <button
          className="stamp"
          onClick={() => flip('sync')}
          aria-expanded={panel === 'sync'}
        >
          <Check size={14} /> הדגמה · עודכן ב־18:30 <ChevronDown size={13} />
        </button>
        <button
          aria-label={hidden ? 'הצגת סכומים' : 'הסתרת סכומים'}
          onClick={() => hide(!hidden)}
        >
          {hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {panel === 'sync' && (
        <div className="detail">
          נתוני הדגמה ל־17 בינואר 2027
          <button className="link" onClick={toggle}>
            {dark ? <Sun /> : <Moon />}
            {dark ? 'מצב בהיר' : 'מצב כהה'}
          </button>
          {snapshot.coverage.map((c) => (
            <div className="spread" key={c.name}>
              <span>{c.name}</span>
              <bdi>17.01.2027</bdi>
            </div>
          ))}
        </div>
      )}
      <section className="intro">
        <h1>יתרה להוצאות משתנות</h1>
        <div className="balance">{amount(remaining)}</div>
        <p>נותרו {end - today} ימים עד סוף ינואר</p>
        <div className="outlook">
          יתרה צפויה בסוף החודש{' '}
          <strong className="margin">כ־{amount(margin)}</strong>
        </div>
        <div className="chart">
          <div className="spread readout" aria-live="polite">
            <b>
              {day > today ? 'הוצאות צפויות' : 'הוצאות'} עד{' '}
              {day === today ? 'היום' : day + ' בינואר'} {amount(forecast[day])}
            </b>
            <span>גרירה לבחירת תאריך</span>
          </div>
          <div className="plot">
            <svg viewBox="0 0 318 120" aria-hidden="true">
              <defs>
                <linearGradient id="mint" x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".21" />
                  <stop
                    offset="1"
                    stopColor="currentColor"
                    stopOpacity=".015"
                  />
                </linearGradient>
              </defs>
              <rect
                x={x(today)}
                y="20"
                width={312 - x(today)}
                height="92"
                fill="currentColor"
                opacity=".045"
              />
              <path
                d="M6 20H312 M6 66H312 M6 112H312"
                stroke="currentColor"
                opacity=".16"
              />
              <text
                x="6"
                y="14"
                fontSize="11"
                fill="var(--secondary)"
                textAnchor="end"
              >
                תקציב {hidden ? '••••' : '₪' + number.format(budget)}
              </text>
              <text
                x="252"
                y="14"
                fontSize="11"
                fill="currentColor"
                textAnchor="middle"
              >
                תחזית {hidden ? '••••' : '₪' + number.format(forecast[end])}
              </text>
              <path
                d={path(regular, 1, today) + ' V112 H6 Z'}
                fill="url(#mint)"
              />
              <path
                d={path(regular, 1, today)}
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d={path(forecast, today, end)}
                stroke="currentColor"
                strokeWidth="2.4"
                strokeDasharray="5 4"
                fill="none"
              />
              <path
                d={'M' + x(today) + ' 20V112'}
                stroke="currentColor"
                opacity=".5"
                strokeDasharray="2 3"
              />
              {day !== today && (
                <path
                  d={'M' + x(day) + ' 20V112'}
                  stroke="currentColor"
                  opacity=".5"
                />
              )}
              <circle
                cx={x(day)}
                cy={y(forecast[day])}
                r="4.5"
                stroke="var(--paper)"
                strokeWidth="2"
                fill="currentColor"
              />
              <circle
                cx={x(end)}
                cy={y(forecast[end])}
                r="3"
                fill="currentColor"
              />
            </svg>
            <input
              type="range"
              min="1"
              max={end}
              value={day}
              dir="ltr"
              aria-label="הוצאות משתנות מצטברות לפי יום"
              aria-valuetext={day + ' בינואר'}
              onChange={(e) => setDay(+e.target.value)}
            />
          </div>
          <div className="spread axis" dir="ltr">
            <span>1.1</span>
            <span>היום · 17.1</span>
            <span>31.1</span>
          </div>
        </div>
        {day === today ? (
          <p className="comparison">
            {amount(typical[today] - spent)} פחות מההוצאה הממוצעת עד אותו שלב
            בחודש, לפי שלושת החודשים האחרונים.
          </p>
        ) : day > today ? (
          <p className="comparison">
            יתרה צפויה ב־{day} בינואר · {amount(budget - forecast[day])}
          </p>
        ) : selected.length ? (
          selected.map((t) => (
            <button
              key={t.id}
              className="spread link"
              onClick={() => transactions(t.id)}
            >
              <span>
                {t.description} · {day} בינואר
              </span>
              {amount(t.amount)}
              <ChevronLeft />
            </button>
          ))
        ) : (
          <p className="comparison">לא נרשמו הוצאות משתנות ב־{day} בינואר.</p>
        )}
        <div className="spread caption">
          <button onClick={() => flip('why')} aria-expanded={panel === 'why'}>
            <Info size={15} /> חישוב היתרה
          </button>
          <button
            className="link"
            onClick={() => flip('categories')}
            aria-expanded={panel === 'categories'}
          >
            הוצאות לפי קטגוריה <ChevronLeft />
          </button>
        </div>
        {panel === 'categories' && (
          <div className="detail">
            <b className="spread">הוצאות משתנות עד היום {amount(spent)}</b>
            {categories.map(({ name, items }) => (
              <div key={name}>
                <button
                  className="spread sub"
                  aria-expanded={category === name}
                  onClick={() => setCategory(category === name ? '' : name)}
                >
                  <span>{name}</span>
                  <b>{amount(items.reduce((sum, t) => sum - t.amount, 0))}</b>
                  {category === name ? (
                    <ChevronDown size={16} />
                  ) : (
                    <ChevronLeft size={16} />
                  )}
                </button>
                {category === name &&
                  items.map((t) => (
                    <button
                      key={t.id}
                      className="spread"
                      onClick={() => transactions(t.id)}
                    >
                      {t.description}
                      {amount(t.amount, true)}
                    </button>
                  ))}
              </div>
            ))}
            <button className="link" onClick={cashflow}>
              לתזרים החודשי <ChevronLeft />
            </button>
          </div>
        )}
        {panel === 'why' && (
          <div className="detail">
            <div className="spread">
              <span>הכנסות בינואר</span>
              {amount(month.income)}
            </div>
            <div className="spread">
              <span>יעד חיסכון</span>
              {amount(-savings)}
            </div>
            <div className="spread">
              <span>הוצאות קבועות</span>
              {amount(-fixed)}
            </div>
            <div className="spread">
              <span>אופניים · תשלום 2 מתוך 3</span>
              {amount(-month.oneOff)}
            </div>
            <div className="spread">
              <span>תקציב להוצאות משתנות</span>
              {amount(budget)}
            </div>
            <div className="spread">
              <span>הוצאות משתנות עד היום</span>
              {amount(-spent)}
            </div>
            <b className="spread formula">
              <span>יתרה להוצאות משתנות</span>
              {amount(remaining)}
            </b>
            הוצאות עד היום כוללות עסקאות בהמתנה. עד סוף ינואר צפויות הוצאות
            משתנות נוספות בסך כ־{amount(forecast[end] - spent)}, לפי ממוצע
            ההוצאות באותם ימים בשלושת החודשים האחרונים.
          </div>
        )}
      </section>
      <section className="fixed">
        <div className="spread">
          <h2>הוצאות קבועות</h2>
          <b>{amount(fixed)}</b>
        </div>
        <small>
          ההוצאות הקבועות של החודש כבר הופחתו מהתקציב, גם אם טרם שולמו.
        </small>
        <button className="spread rent" onClick={() => transactions(rent.id)}>
          <span>
            שכר דירה<small>שולם ב־4 בינואר</small>
          </span>
          <b>{amount(-rent.amount)}</b>
          <ChevronLeft />
        </button>
        <div className="spread bill">
          <span>
            חשמל<small>צפוי ב־22 בינואר</small>
          </span>
          <b>{amount(electricity)}</b>
        </div>
      </section>
      <section className="bank">
        <div className="spread">
          <h2>חיובי אשראי קרובים</h2>
          <b>{amount(debits)}</b>
        </div>
        <small>העסקאות בכרטיסים כבר כלולות בהוצאות החודש.</small>
        {month.debits.map((d, i) => {
          const id = 'debit' + i
          return (
            <div key={id}>
              <button
                className="item"
                onClick={() => flip(id)}
                aria-expanded={panel === id}
              >
                <span className="cal">
                  <b>{d.date?.slice(-2)}</b>ינו׳
                </span>
                <span>
                  <b>
                    <bdi dir="ltr">{cards[i]}</bdi>
                  </b>
                  <small>{i ? 'יום שני' : 'יום רביעי'}</small>
                </span>
                {amount(-d.amount)}
                {panel === id ? <ChevronDown /> : <ChevronLeft />}
              </button>
              {panel === id && (
                <div className="detail">
                  {ledger
                    .filter(
                      (t) =>
                        t.account === cards[i] && t.date.startsWith(month.key),
                    )
                    .map((t) => (
                      <button
                        key={t.id}
                        className="spread sub"
                        onClick={() => transactions(t.id)}
                      >
                        {t.description}
                        {amount(t.amount)}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )
        })}
        <div className="bankTotals">
          <div className="spread">
            <span>יתרה נוכחית בעו״ש המשותף</span>
            {amount(bank)}
          </div>
          <b className="spread">
            <span>יתרה לאחר שני החיובים</span>
            {amount(bank - debits)}
          </b>
        </div>
      </section>
      <section>
        <div className="spread">
          <h2>תנועות אחרונות</h2>
          <button className="link" onClick={() => transactions()}>
            לכל התנועות <ChevronLeft />
          </button>
        </div>
        {ledger.slice(0, 3).map((t, i) => {
          const Icon = [Coffee, ShoppingBasket, CornerDownLeft][i]
          return (
            <button
              className="item"
              key={t.id}
              onClick={() => transactions(t.id)}
            >
              <span className="glyph">
                <Icon />
              </span>
              <span>
                <b>{t.description}</b>
                <small>
                  {+t.date.slice(-2)} בינואר ·{' '}
                  {t.pending
                    ? 'בהמתנה · נכלל בחישוב'
                    : t.amount > 0
                      ? 'החזר'
                      : t.category}
                </small>
              </span>
              <b className={t.amount > 0 ? 'credit' : ''}>
                {amount(t.amount, true)}
              </b>
              <ChevronLeft />
            </button>
          )
        })}
      </section>
      <section className="networth">
        <div className="spread">
          <h2>שווי הנכסים</h2>
          <button className="link" onClick={wealth}>
            לפירוט ההון <ChevronLeft />
          </button>
        </div>
        <div className="spread assets">
          <div>
            <strong>{amount(snapshot.wealth.total)}</strong>
            <small>
              עלייה של{' '}
              {amount(snapshot.wealth.total - history[history.length - 2])}{' '}
              מתחילת ינואר
            </small>
          </div>
          {!hidden && (
            <svg
              viewBox="0 0 110 48"
              role="img"
              aria-label="שווי הנכסים מאוגוסט עד ינואר"
            >
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                points={history
                  .map((v, i) =>
                    [4 + i * 20, 44 - (v - history[0]) / 600].join(','),
                  )
                  .join(' ')}
              />
            </svg>
          )}
        </div>
      </section>
    </div>
  )
}
