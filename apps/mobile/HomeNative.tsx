import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  Eye,
  EyeOff,
  ChevronUp,
  Info,
  Moon,
  Sun,
} from 'lucide-react-native'
import * as svg from 'react-native-svg'
import type { MobileSnapshot } from '@tuck/shared/mobile'
import { homeModel } from './homeModel'

const light = {
  ink: '#142f2a',
  muted: '#546c65',
  accent: '#106951',
  paper: '#fbfbf7',
  soft: '#e8f2e9',
  line: '#dfe7df',
  warm: '#f7eee2',
  warning: '#804616',
  negative: '#a03830',
}
const night = {
  ink: '#f0f6f1',
  muted: '#acc3bb',
  accent: '#8cdec1',
  paper: '#101d1b',
  soft: '#203b34',
  line: '#2a443e',
  warm: '#362d26',
  warning: '#f2c090',
  negative: '#ffada4',
}
const Palette = createContext(light)
const dayFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'numeric',
  timeZone: 'Asia/Jerusalem',
})
const monthFormat = new Intl.DateTimeFormat('he-IL', {
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jerusalem',
})
const stampFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  timeZone: 'Asia/Jerusalem',
})
const formatDay = (iso: string) =>
  dayFormat.format(new Date(iso + 'T12:00:00Z'))
const formatStamp = (iso: string) => stampFormat.format(new Date(iso))
const formatMonth = (key: string) =>
  monthFormat.format(new Date(key + '-01T12:00:00Z'))
const currencyFormatters = new Map<string, Intl.NumberFormat>()
function money(value: number, currency: string, signed: boolean) {
  const key = currency + (signed ? ':signed' : '')
  let formatter = currencyFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat('he-IL', {
      style: 'currency',
      currency,
      signDisplay: signed ? 'exceptZero' : 'auto',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })
    currencyFormatters.set(key, formatter)
  }
  return formatter.format(value)
}

function Copy({
  children,
  tone = 'muted',
}: {
  children: ReactNode
  tone?: 'muted' | 'ink' | 'accent'
}) {
  const colors = useContext(Palette)
  return <Text style={[s.copy, { color: colors[tone] }]}>{children}</Text>
}

function Heading({
  children,
  large = false,
}: {
  children: ReactNode
  large?: boolean
}) {
  const { ink } = useContext(Palette)
  return (
    <Text
      accessibilityRole="header"
      style={[s.heading, large && s.introHeading, { color: ink }]}
    >
      {children}
    </Text>
  )
}

function Link({
  label,
  onPress,
  expanded,
}: {
  label: string
  onPress: () => void
  expanded?: boolean
}) {
  const { accent } = useContext(Palette)
  const Icon =
    expanded === undefined ? ChevronLeft : expanded ? ChevronUp : ChevronDown
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [s.link, pressed && s.pressed]}
    >
      <Text style={[s.linkText, { color: accent }]}>{label}</Text>
      <Icon size={16} color={accent} />
    </Pressable>
  )
}

function Item({
  title,
  hint,
  value,
  glyph,
  expanded,
  negative,
  onPress,
}: {
  title: string
  hint?: string
  value: string
  glyph?: ReactNode
  expanded?: boolean
  negative?: boolean
  onPress?: () => void
}) {
  const {
    ink,
    line,
    muted,
    soft,
    negative: negativeColor,
  } = useContext(Palette)
  const Icon =
    expanded === undefined ? ChevronLeft : expanded ? ChevronUp : ChevronDown
  const content = (
    <>
      {glyph && (
        <View style={[s.glyph, { backgroundColor: soft }]}>{glyph}</View>
      )}
      <View style={s.itemLabel}>
        <Text style={[s.itemTitle, { color: ink }]}>{title}</Text>
        {hint && <Copy>{hint}</Copy>}
      </View>
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={[
          s.value,
          s.itemValue,
          { color: negative ? negativeColor : ink },
        ]}
      >
        {value}
      </Text>
      {onPress && <Icon size={16} color={muted} />}
    </>
  )
  if (!onPress)
    return <View style={[s.item, { borderColor: line }]}>{content}</View>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        s.item,
        { borderColor: line },
        pressed && s.pressed,
      ]}
    >
      {content}
    </Pressable>
  )
}

type Plan = NonNullable<NonNullable<ReturnType<typeof homeModel>>['plan']>
type Amount = (value: number, currency?: string, signed?: boolean) => string

const cardBatchSize = 8

function CardBreakdown({
  rows,
  amount,
  transactions,
}: {
  rows: MobileSnapshot['transactions']
  amount: Amount
  transactions: (id: string) => void
}) {
  const { soft } = useContext(Palette)
  const [limit, setLimit] = useState(cardBatchSize)
  return (
    <View style={[s.panel, { backgroundColor: soft }]}>
      {rows.slice(0, limit).map((t) => (
        <Item
          key={t.id}
          title={t.description}
          hint={formatDay(t.date)}
          value={amount(t.amount, t.currency, true)}
          onPress={() => transactions(t.id)}
        />
      ))}
      {rows.length > limit && (
        <Link
          label={`הצגת עוד עסקאות (${rows.length - limit})`}
          onPress={() => setLimit((count) => count + cardBatchSize)}
        />
      )}
    </View>
  )
}

function Metric({
  label,
  value,
  negative,
  prominent,
}: {
  label: string
  value: string
  negative?: boolean
  prominent?: boolean
}) {
  const colors = useContext(Palette)
  return (
    <View style={s.metric}>
      <Copy>{label}</Copy>
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={[
          s.metricValue,
          prominent && s.metricProminent,
          { color: negative ? colors.negative : colors.ink },
        ]}
      >
        {value}
      </Text>
    </View>
  )
}

function WealthTrend({
  history,
  amount,
}: {
  history: NonNullable<MobileSnapshot['wealth']['history']>
  amount: Amount
}) {
  const { accent } = useContext(Palette)
  if (history.length < 2) return null
  const start = history[0],
    end = history[history.length - 1]
  const low = Math.min(...history.map((h) => h.amount))
  const range = Math.max(1, Math.max(...history.map((h) => h.amount)) - low)
  const duration = Date.parse(end.date) - Date.parse(start.date)
  if (duration <= 0) return null
  const points = history
    .map((h) =>
      [
        4 + (292 * (Date.parse(h.date) - Date.parse(start.date))) / duration,
        55 - (48 * (h.amount - low)) / range,
      ].join(','),
    )
    .join(' ')
  return (
    <View>
      <svg.Svg width="100%" height={64} viewBox="0 0 300 62">
        <svg.Polyline
          points={points}
          stroke={accent}
          strokeWidth={2.4}
          fill="none"
          strokeLinejoin="round"
        />
      </svg.Svg>
      <Copy>
        שינוי מאז {formatStamp(start.date)} ·{' '}
        {amount(end.amount - start.amount, 'ILS', true)}
      </Copy>
    </View>
  )
}

function SpendingChart({
  month,
  today,
  days,
  plan,
  amount,
  hidden,
}: {
  month: string
  today: number
  days: number
  plan: Plan
  amount: Amount
  hidden: boolean
}) {
  const { accent, paper, line, soft, warning } = useContext(Palette)
  const [width, setWidth] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const last = plan.forecast ? days : today
  const day = Math.min(last, selected ?? today)
  const future = day > today
  const value = future ? plan.forecast?.[day] : plan.daily[day]
  const forecasts = plan.forecast?.slice(today, days + 1) ?? []
  const amounts = [
    0,
    plan.budget,
    ...plan.daily.slice(0, today + 1),
    ...forecasts,
  ]
  const low = Math.min(...amounts)
  const high = Math.max(...amounts)
  const inset = 6
  const span = Math.max(1, width - inset * 2)
  const x = (index: number) => inset + (index * span) / days
  const y = (n: number) => 112 - ((n - low) * 98) / Math.max(1, high - low)
  const plot = (values: number[], from: number) =>
    values
      .map((n, i) => `${i === 0 ? 'M' : 'L'}${x(i + from)} ${y(n)}`)
      .join(' ')
  const actual = plot(plan.daily.slice(0, today + 1), 0)
  const label = (n: number) =>
    formatDay(`${month}-${String(n).padStart(2, '0')}`)
  const readout = `${future ? 'הוצאות צפויות' : 'הוצאות משתנות'} עד ${label(Math.max(1, day))}`
  function select(index: number) {
    setSelected(Math.max(1, Math.min(last, index)))
  }
  function selectAt(pixel: number) {
    select(Math.round(((pixel - inset) / span) * days))
  }

  return (
    <View style={s.chart}>
      <Metric
        label={readout}
        value={value == null ? '—' : amount(value)}
        prominent
      />
      <View style={s.metrics}>
        <Metric label="תקציב להוצאות משתנות" value={amount(plan.budget)} />
        {plan.forecast && (
          <Metric
            label="הוצאות צפויות בסוף החודש"
            value={amount(plan.forecast[days])}
          />
        )}
      </View>
      {!hidden && (
        <>
          <View
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={s.plot}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="הוצאות משתנות מצטברות לפי יום"
            accessibilityValue={{
              text: readout + (value == null ? '' : ' · ' + amount(value)),
            }}
            accessibilityActions={[
              { name: 'increment' },
              { name: 'decrement' },
            ]}
            onAccessibilityAction={(e) =>
              select(day + (e.nativeEvent.actionName === 'increment' ? 1 : -1))
            }
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {width > 12 && (
                <svg.Svg width={width} height={120}>
                  <svg.Defs>
                    <svg.LinearGradient
                      id="spending"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <svg.Stop
                        offset="0"
                        stopColor={accent}
                        stopOpacity={0.22}
                      />
                      <svg.Stop
                        offset="1"
                        stopColor={accent}
                        stopOpacity={0.02}
                      />
                    </svg.LinearGradient>
                  </svg.Defs>
                  {plan.forecast && (
                    <svg.Rect
                      x={x(today)}
                      y={14}
                      width={x(days) - x(today)}
                      height={98}
                      fill={soft}
                    />
                  )}
                  <svg.Path
                    d={`M${inset} 14H${x(days)} M${inset} 63H${x(days)} M${inset} 112H${x(days)}`}
                    stroke={line}
                  />
                  <svg.Path
                    d={`M${inset} ${y(plan.budget)}H${x(days)}`}
                    stroke={warning}
                    strokeOpacity={0.85}
                    strokeDasharray="2 4"
                  />
                  <svg.Path
                    d={`${actual} V${y(0)} H${inset} Z`}
                    fill="url(#spending)"
                  />
                  <svg.Path
                    d={actual}
                    fill="none"
                    stroke={accent}
                    strokeWidth={2.8}
                    strokeLinejoin="round"
                  />
                  {forecasts.length > 1 && (
                    <svg.Path
                      d={plot(forecasts, today)}
                      fill="none"
                      stroke={accent}
                      strokeWidth={2.4}
                      strokeDasharray="5 4"
                    />
                  )}
                  <svg.Path
                    d={`M${x(day)} 14V112`}
                    stroke={accent}
                    strokeOpacity={0.5}
                  />
                  {value != null && (
                    <svg.Circle
                      cx={x(day)}
                      cy={y(value)}
                      r={5}
                      fill={accent}
                      stroke={paper}
                      strokeWidth={2}
                    />
                  )}
                </svg.Svg>
              )}
            </View>
            <View
              style={StyleSheet.absoluteFill}
              accessible={false}
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => selectAt(e.nativeEvent.locationX)}
              onResponderMove={(e) => selectAt(e.nativeEvent.locationX)}
            />
          </View>
          <View style={s.axis}>
            <Copy>{label(1)}</Copy>
            <Copy>{label(days)}</Copy>
          </View>
          <View style={s.chartLegend}>
            <Copy tone="accent">━ בפועל</Copy>
            {forecasts.length > 1 && <Copy tone="accent">╌ תחזית</Copy>}
            <Text style={[s.copy, { color: warning }]}>┈ תקציב</Text>
          </View>
          <Copy>
            {future && value != null
              ? `יתרה צפויה ב־${label(day)} · ${amount(plan.budget - value)}`
              : 'גרירה לבחירת תאריך'}
          </Copy>
        </>
      )}
    </View>
  )
}

export function HomeNative({
  data,
  demo,
  dark,
  toggle,
  settings,
  hidden,
  hide,
  cashflow,
  transactions,
  wealth,
}: {
  data: MobileSnapshot
  demo: boolean
  dark: boolean
  toggle: () => void
  settings?: () => void
  hidden: boolean
  hide: () => void
  cashflow: (month?: string) => void
  transactions: (id?: string) => void
  wealth: () => void
}) {
  const palette = dark ? night : light
  const { accent, ink, muted, paper, soft, warm, line, warning, negative } =
    palette
  const [sources, showSources] = useState(false)
  const [panel, showPanel] = useState('')
  const [allFixed, showAllFixed] = useState(false)
  const model = useMemo(() => homeModel(data), [data])
  const month = model?.month
  const plan = model?.plan
  const totalFixed = plan?.fixed.reduce((sum, item) => sum + item.amount, 0)
  const estimates =
    plan?.fixed.filter((item) => item.source === 'estimated') ?? []
  const forecast =
    plan?.forecast && model?.current ? plan.forecast[model.days] : null
  const debits = month?.debits ?? []
  const [expandedDebit, setExpandedDebit] = useState<string | null>(null)
  const byId = useMemo(
    () => new Map(data.transactions.map((t) => [t.id, t])),
    [data.transactions],
  )
  const debitTotal = debits.reduce((sum, item) => sum + item.amount, 0)
  const checking = plan?.checking
  const amount: Amount = (value, currency = 'ILS', signed = false) =>
    hidden ? '••••' : money(value, currency, signed)
  const flip = (id: string) => showPanel(panel === id ? '' : id)

  return (
    <Palette.Provider value={palette}>
      <ScrollView
        style={{ flex: 1, backgroundColor: paper }}
        contentContainerStyle={s.content}
      >
        <View style={s.mast}>
          <Text style={[s.brand, { color: ink }]}>
            Tuck<Text style={{ color: accent }}>.</Text>
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: sources }}
            onPress={() => showSources(!sources)}
            style={s.stamp}
          >
            <Text style={[s.stampText, { color: muted }]}>
              {demo ? 'נתוני הדגמה' : 'הופק ב־' + formatStamp(data.generatedAt)}
            </Text>
            <ChevronDown size={14} color={accent} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'הצגת סכומים' : 'הסתרת סכומים'}
            onPress={hide}
            style={s.icon}
          >
            {hidden ? (
              <EyeOff size={21} color={ink} />
            ) : (
              <Eye size={21} color={ink} />
            )}
          </Pressable>
        </View>
        {demo && settings && <Link label="חיבור למק" onPress={settings} />}
        {data.partial && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: sources }}
            onPress={() => showSources(!sources)}
            style={[s.notice, { backgroundColor: warm }]}
          >
            <Info size={17} color={warning} />
            <Text style={[s.copy, { color: warning }]}>
              כיסוי חלקי · עדכניות המקורות
            </Text>
            {sources ? (
              <ChevronUp size={16} color={warning} />
            ) : (
              <ChevronDown size={16} color={warning} />
            )}
          </Pressable>
        )}
        {sources && (
          <View style={[s.panel, { backgroundColor: soft }]}>
            <Heading>עדכניות המקורות</Heading>
            {data.coverage.length === 0 && (
              <Copy>אין מידע על עדכניות המקורות</Copy>
            )}
            {data.coverage.map((item, index) => (
              <Item
                key={index}
                title={item.name}
                value={item.date ? formatStamp(item.date) : 'לא ידוע'}
              />
            ))}
            <View style={s.spread}>
              {settings && (
                <Link label="סנכרון וחיבור למק" onPress={settings} />
              )}
              <Pressable
                accessibilityRole="button"
                onPress={toggle}
                style={s.link}
              >
                {dark ? (
                  <Sun size={16} color={accent} />
                ) : (
                  <Moon size={16} color={accent} />
                )}
                <Text style={[s.linkText, { color: accent }]}>
                  {dark ? 'מצב בהיר' : 'מצב כהה'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
        <View style={[s.section, { borderColor: line }]}>
          {model && month && plan ? (
            <>
              <Heading large>
                {estimates.length ||
                plan.incomeSource === 'avg3m' ||
                plan.incomeSource === 'recurring'
                  ? 'יתרה משוערת להוצאות משתנות'
                  : 'יתרה להוצאות משתנות'}
              </Heading>
              <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[
                  s.balance,
                  { color: !hidden && plan.remaining < 0 ? negative : accent },
                ]}
              >
                {amount(plan.remaining)}
              </Text>
              <Copy tone="ink">
                {model.current
                  ? `${formatMonth(month.key)} · נותרו ${model.days - model.today} ימים עד סוף החודש`
                  : formatMonth(month.key)}
              </Copy>
              {model.current &&
                plan.salaryDay != null &&
                model.today > plan.salaryDay &&
                plan.income > month.income && (
                  <View style={[s.outlook, { backgroundColor: warm }]}>
                    <Copy tone="ink">
                      מועד השכר שהוגדר עבר. היתרה כוללת{' '}
                      {amount(plan.income - month.income)} שטרם התקבלו לפי
                      הנתונים הזמינים.
                    </Copy>
                  </View>
                )}
              {forecast != null && (
                <View style={[s.outlook, { backgroundColor: soft }]}>
                  <Metric
                    label="יתרה צפויה בסוף החודש"
                    value={amount(plan.budget - forecast)}
                    negative={!hidden && plan.budget - forecast < 0}
                  />
                </View>
              )}
              <SpendingChart
                key={month.key}
                month={month.key}
                today={model.today}
                days={model.days}
                plan={plan}
                amount={amount}
                hidden={hidden}
              />
              {plan.averageToDate != null && (
                <Copy>
                  ממוצע ההוצאות המשתנות עד {model.today} בחודש בשלושת החודשים
                  הקודמים · {amount(plan.averageToDate)}
                </Copy>
              )}
              <View style={s.spread}>
                <Link
                  label="חישוב היתרה"
                  expanded={panel === 'formula'}
                  onPress={() => flip('formula')}
                />
                <Link
                  label="הוצאות לפי קטגוריה"
                  expanded={panel === 'categories'}
                  onPress={() => flip('categories')}
                />
              </View>
              {panel === 'formula' && (
                <View style={[s.panel, { backgroundColor: soft }]}>
                  <Item
                    title={
                      plan.incomeSource === 'actual'
                        ? 'הכנסות בפועל'
                        : 'הכנסות צפויות'
                    }
                    hint={
                      plan.incomeSource === 'recurring'
                        ? (plan.possiblePayerChange
                            ? 'זוהה שינוי אפשרי במקור ההכנסה. הצפי מבוסס על המקור החדש ועל הפקדות חוזרות נוספות.'
                            : 'לפי ההפקדות שהתקבלו והכנסות חוזרות שטרם התקבלו.') +
                          (plan.incomeConfidence === 'medium'
                            ? ' רמת ביטחון בינונית.'
                            : '')
                        : plan.incomeSource === 'avg3m'
                          ? 'לפי ממוצע החודשים הקודמים'
                          : plan.incomeSource === 'override'
                            ? 'לפי הגדרת התזרים'
                            : undefined
                    }
                    value={amount(plan.income)}
                  />
                  {plan.income > month.income && (
                    <Item title="מתוך זה התקבלו" value={amount(month.income)} />
                  )}
                  <Item
                    title="חיסכון והקצאות"
                    hint={
                      plan.savingsConfigured === false
                        ? 'לא הוגדר יעד חיסכון חודשי'
                        : undefined
                    }
                    value={amount(-plan.savings)}
                  />
                  <Item
                    title="הוצאות קבועות ותשלומים"
                    value={amount(-(totalFixed ?? 0))}
                  />
                  <Item
                    title="הוצאות חד־פעמיות"
                    value={amount(-month.oneOff)}
                  />
                  <Item
                    title="תקציב להוצאות משתנות"
                    value={amount(plan.budget)}
                  />
                  <Item
                    title="הוצאות משתנות שנרשמו"
                    value={amount(-plan.spent)}
                  />
                  <Item
                    title="יתרה להוצאות משתנות"
                    value={amount(plan.remaining)}
                  />
                </View>
              )}
              {panel === 'categories' && (
                <View style={[s.panel, { backgroundColor: soft }]}>
                  <Item
                    title="סך ההוצאות המשתנות שנרשמו"
                    value={amount(plan.spent)}
                  />
                  {plan.categories.length === 0 && (
                    <Copy>אין הוצאות משתנות בחלוקה לפי קטגוריה</Copy>
                  )}
                  {plan.categories.map(({ name, amount: spent }) => (
                    <Item key={name} title={name} value={amount(spent)} />
                  ))}
                </View>
              )}
              <Link label="לתזרים החודשי" onPress={() => cashflow(month.key)} />
            </>
          ) : month ? (
            <>
              <Heading large>הוצאות שוטפות</Heading>
              <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[s.balance, { color: accent }]}
              >
                {amount(month.operating)}
              </Text>
              <Copy tone="ink">
                {formatMonth(month.key)} · הוצאות חד־פעמיות בנפרד ·{' '}
                {amount(month.oneOff)}
              </Copy>
              <Copy>
                הסכום כולל הוצאות קבועות ומשתנות. כדי לראות יתרה להוצאות משתנות,
                רעננו את הנתונים מהמק.
              </Copy>
              {settings && <Link label="לסנכרון ורענון" onPress={settings} />}
              <Link label="לתזרים החודשי" onPress={() => cashflow(month.key)} />
            </>
          ) : (
            <>
              <Heading large>אין נתוני תזרים לחודש מכוסה</Heading>
              {settings && <Link label="לסנכרון ורענון" onPress={settings} />}
            </>
          )}
        </View>
        {plan && (
          <View style={[s.section, { borderColor: line }]}>
            <View style={s.spread}>
              <Heading>הוצאות קבועות ותשלומים</Heading>
              <Text style={[s.value, { color: ink }]}>
                {amount(totalFixed ?? 0)}
              </Text>
            </View>
            <Copy>הסכום כבר הופחת מהתקציב.</Copy>
            {estimates.length > 0 && (
              <Copy>
                מתוכו{' '}
                {amount(estimates.reduce((sum, item) => sum + item.amount, 0))}{' '}
                לפי הערכה על סמך חיובים קודמים.
              </Copy>
            )}
            {plan.fixed.length === 0 && <Copy>אין הוצאות קבועות בתוכנית</Copy>}
            {(allFixed ? plan.fixed : plan.fixed.slice(0, 3)).map(
              (item, index) => (
                <View
                  key={index}
                  style={
                    item.source === 'estimated' && [
                      s.estimate,
                      { backgroundColor: warm },
                    ]
                  }
                >
                  <Item
                    title={item.name}
                    hint={
                      (item.priorUnconfirmed
                        ? 'הערכה · החיוב הקודם לא אותר'
                        : item.source === 'estimated'
                          ? 'הערכה לפי חיוב קודם'
                          : item.source === 'pending'
                            ? 'בהמתנה'
                            : item.source === 'scheduled'
                              ? 'חיוב מתוכנן'
                              : item.paid
                                ? 'נרשם'
                                : 'טרם שולם') +
                      (item.installment ? ' · עסקת תשלומים' : '') +
                      (item.date ? ' · ' + formatDay(item.date) : '')
                    }
                    value={amount(item.amount)}
                  />
                </View>
              ),
            )}
            {plan.fixed.length > 3 && (
              <Link
                label={
                  allFixed
                    ? 'הצגת פחות'
                    : `הצגת כל ההוצאות (${plan.fixed.length})`
                }
                expanded={allFixed}
                onPress={() => showAllFixed(!allFixed)}
              />
            )}
          </View>
        )}
        {month && (
          <View style={[s.section, { borderColor: line }]}>
            <View style={s.spread}>
              <Heading>חיובי אשראי קרובים</Heading>
              {debits.length > 0 && (
                <Text style={[s.value, { color: ink }]}>
                  {amount(debitTotal)}
                </Text>
              )}
            </View>
            {debits.length === 0 ? (
              <Copy>אין מידע על חיובים קרובים בעותק הנוכחי</Copy>
            ) : (
              <Copy>חיובי הכרטיסים אינם מופחתים שוב מהתקציב.</Copy>
            )}
            {debits.map((item, index) => {
              const rows = (item.transactionIds ?? []).flatMap(
                (id) => byId.get(id) ?? [],
              )
              const debitKey = month.key + ':' + index
              const expanded = debitKey === expandedDebit
              const title =
                [
                  item.provider,
                  item.lastFour && !hidden ? '•• ' + item.lastFour : null,
                ]
                  .filter(Boolean)
                  .join(' ') || 'חיוב אשראי'
              const hint = [
                item.date ? formatDay(item.date) : 'ללא תאריך',
                item.source === 'reconciled'
                  ? 'מועד משוער לפי העסקאות'
                  : item.source === 'open'
                    ? 'יתרה פתוחה'
                    : 'דיווח מהמקור',
                rows.length > 0 ? rows.length + ' עסקאות' : null,
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <View key={debitKey}>
                  <Item
                    title={title}
                    hint={hint}
                    value={amount(item.amount)}
                    expanded={rows.length ? expanded : undefined}
                    onPress={
                      rows.length
                        ? () => setExpandedDebit(expanded ? null : debitKey)
                        : undefined
                    }
                  />
                  {expanded && (
                    <CardBreakdown
                      rows={rows}
                      amount={amount}
                      transactions={transactions}
                    />
                  )}
                </View>
              )
            })}
            {checking != null && (
              <View style={[s.panel, { backgroundColor: soft }]}>
                <Item
                  title="יתרת עו״ש לפי העותק"
                  value={amount(checking)}
                  negative={!hidden && checking < 0}
                />
                {debits.length > 0 && (
                  <Item
                    title="יתרה משוערת לאחר החיובים שמוצגים כאן"
                    value={amount(checking - debitTotal)}
                    negative={!hidden && checking - debitTotal < 0}
                  />
                )}
              </View>
            )}
          </View>
        )}
        <View style={[s.section, { borderColor: line }]}>
          <View style={s.spread}>
            <Heading>תנועות אחרונות</Heading>
            <Link label="לכל התנועות" onPress={() => transactions()} />
          </View>
          {data.transactions.length === 0 && (
            <Copy>אין תנועות בעותק הנוכחי</Copy>
          )}
          {data.transactions
            .filter((t) => t.date <= data.wealth.asOf)
            .slice(0, 3)
            .map((item) => {
              const Icon = item.amount > 0 ? ArrowDownLeft : ArrowUpRight
              return (
                <Item
                  key={item.id}
                  title={item.description}
                  hint={[
                    formatDay(item.date),
                    item.category,
                    item.lastFour && !hidden && item.account,
                    item.pending && 'בהמתנה',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  value={amount(item.amount, item.currency, true)}
                  glyph={<Icon size={18} color={accent} />}
                  onPress={() => transactions(item.id)}
                />
              )
            })}
        </View>
        <View style={[s.section, { borderColor: line }]}>
          <View style={s.spread}>
            <Heading>שווי הנכסים לפני מס</Heading>
            <Link label="לפירוט ההון" onPress={wealth} />
          </View>
          <View style={[s.panel, { backgroundColor: soft }]}>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={[s.wealth, { color: accent }]}
            >
              {amount(data.wealth.total)}
            </Text>
            <Copy>נכון ל־{formatStamp(data.wealth.asOf)}</Copy>
            {!hidden && data.wealth.history && (
              <WealthTrend history={data.wealth.history} amount={amount} />
            )}
          </View>
        </View>
      </ScrollView>
    </Palette.Provider>
  )
}

const s = StyleSheet.create({
  // In an RTL paragraph Android mirrors left/right. Use logical text edges.
  content: { direction: 'rtl', paddingHorizontal: 16, paddingBottom: 24 },
  mast: { flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: 8 },
  brand: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -1,
    marginEnd: 'auto',
  },
  stamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 48,
    flexShrink: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    minHeight: 48,
    borderRadius: 10,
  },
  stampText: { fontSize: 13, textAlign: 'start' },
  icon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    paddingVertical: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  heading: {
    fontSize: 21,
    fontWeight: '700',
    textAlign: 'start',
    flexShrink: 1,
  },
  introHeading: { fontSize: 23, letterSpacing: -0.4 },
  balance: {
    fontSize: 55,
    fontWeight: '800',
    letterSpacing: -1.8,
    textAlign: 'start',
    fontVariant: ['tabular-nums'],
  },
  outlook: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignSelf: 'stretch',
  },
  spread: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  copy: { fontSize: 14, lineHeight: 21, textAlign: 'start', flexShrink: 1 },
  chart: { marginTop: 12, gap: 6 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { flexGrow: 1, minWidth: 0, gap: 2 },
  metricValue: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'start',
    fontVariant: ['tabular-nums'],
  },
  metricProminent: { fontSize: 25 },
  chartLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  plot: { direction: 'ltr', height: 120 },
  axis: {
    direction: 'ltr',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  link: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  linkText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'start',
    flexShrink: 1,
  },
  pressed: { opacity: 0.6 },
  panel: { padding: 13, borderRadius: 14, marginVertical: 5, gap: 3 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 48,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemLabel: { flex: 1, minWidth: 0 },
  itemValue: { maxWidth: '48%', flexShrink: 1 },
  itemTitle: { fontWeight: '600', fontSize: 16, textAlign: 'start' },
  value: {
    fontWeight: '700',
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    textAlign: 'end',
  },
  glyph: {
    width: 36,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  estimate: { borderRadius: 12, paddingHorizontal: 10 },
  wealth: {
    fontSize: 34,
    fontWeight: '800',
    textAlign: 'start',
    fontVariant: ['tabular-nums'],
  },
})
