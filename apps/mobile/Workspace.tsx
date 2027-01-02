import { createContext, useContext, useMemo, useState } from 'react'
import {
  FlatList,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  ArrowLeftRight,
  ChartNoAxesColumn,
  ChevronLeft,
  House,
  Moon,
  SlidersHorizontal,
  Sun,
  Wallet,
} from 'lucide-react-native'
import type { HomeNative } from './HomeNative'
import type { MobileSnapshot } from '@tuck/shared/mobile'

const tabs = ['בית', 'תזרים', 'תנועות', 'הון']
const icons = [House, ChartNoAxesColumn, ArrowLeftRight, Wallet]
function makeTheme(dark: boolean) {
  const colors = [
    dark ? '#77d7b7' : '#146656',
    '#e99a68',
    '#83b9a7',
    '#9b94cc',
    '#d1b046',
  ]
  const ink = dark ? '#f0f6f1' : '#142f2a',
    muted = dark ? '#abc2b9' : '#546c65'
  const background = dark ? '#101d1b' : '#f8f8f3',
    surface = dark ? '#172b27' : '#ffffff'
  return {
    colors,
    ink,
    muted,
    background,
    surface,
    accent: colors[0],
    s: makeStyles(dark, ink, muted),
  }
}
const lightTheme = makeTheme(false),
  darkTheme = makeTheme(true)
const Theme = createContext(lightTheme)
const monthName = (key: string) =>
  new Date(key + '-01T12:00Z').toLocaleDateString('he-IL', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jerusalem',
  })
const date = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
const money = (value: number, currency = 'ILS') =>
  '\u2066' +
  value.toLocaleString('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }) +
  '\u2069'
function Row({
  title,
  value,
  hint,
  onPress,
}: {
  title: string
  value: string
  hint?: string
  onPress?: () => void
}) {
  const { s, muted } = useContext(Theme)
  return (
    <Pressable
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      style={({ pressed }) => [s.row, s.line, pressed && { opacity: 0.6 }]}
    >
      <View style={s.rowDetails}>
        <Text style={[s.label, s.detailText]}>{title}</Text>
        {hint && <Text style={[s.note, s.detailText]}>{hint}</Text>}
      </View>
      <Text style={[s.label, s.value]}>{value}</Text>
      {onPress && <ChevronLeft color={muted} size={17} />}
    </Pressable>
  )
}
function Breakdown({
  items,
  select,
}: {
  items: Array<{ name: string; amount: number }>
  select?: (name: string) => void
}) {
  const { s, colors } = useContext(Theme)
  const positive = items
    .map((item, i) => ({ ...item, color: colors[i % colors.length] }))
    .filter((i) => i.amount > 0)
  return (
    <View>
      {positive.length > 0 && (
        <View style={[s.row, { height: 12, gap: 3, marginVertical: 14 }]}>
          {positive.map((item, i) => (
            <View
              key={i}
              style={{
                height: 12,
                flex: item.amount,
                borderRadius: 4,
                backgroundColor: item.color,
              }}
            />
          ))}
        </View>
      )}
      {items.map((item, i) => (
        <View key={i} style={s.row}>
          <View
            style={{
              width: 9,
              height: 9,
              borderRadius: 5,
              backgroundColor: colors[i % colors.length],
            }}
          />
          <View style={{ flex: 1 }}>
            <Row
              title={item.name}
              value={money(item.amount)}
              onPress={select ? () => select(item.name) : undefined}
            />
          </View>
        </View>
      ))}
    </View>
  )
}
function Filters({
  options,
  value,
  choose,
  label = (v) => v,
}: {
  options: Array<string>
  value: string
  choose: (v: string) => void
  label?: (v: string) => string
}) {
  const { s } = useContext(Theme)
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 6, paddingVertical: 6 }}
    >
      {options.map((v) => (
        <Pressable
          key={v}
          accessibilityRole="button"
          accessibilityState={{ selected: value === v }}
          onPress={() => choose(v)}
          style={[s.pill, value === v && { backgroundColor: '#146656' }]}
        >
          <Text style={[s.label, value === v && { color: 'white' }]}>
            {label(v)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  )
}
function filterOptions(data: MobileSnapshot) {
  const accounts = [...new Set(data.transactions.map((t) => t.account))]
  const months = [...data.months].sort((a, b) => b.key.localeCompare(a.key))
  const periods = [...new Set(data.transactions.map((t) => t.date.slice(0, 7)))]
    .sort()
    .reverse()
  const categories = [...new Set(data.transactions.map((t) => t.category))]

  return { months, periods, categories, accounts }
}

type PreviewHome = (props: {
  dark: boolean
  toggle: () => void
  cashflow: () => void
  transactions: (id?: string) => void
  wealth: () => void
}) => React.ReactNode

type HomeEntry =
  | { previewHome: PreviewHome; nativeHome?: never }
  | { previewHome?: never; nativeHome: typeof HomeNative }

export function Workspace({
  data,
  settings,
  demo = false,
  previewHome,
  nativeHome: NativeHome,
}: HomeEntry & {
  data: MobileSnapshot
  settings?: () => void
  demo?: boolean
}) {
  const [dark, toggleDark] = useState(false)
  const [hidden, setHidden] = useState(false)
  const theme = dark ? darkTheme : lightTheme
  const { s, ink, muted, accent, background, surface } = theme
  const [advanced, setAdvanced] = useState(false)
  const [kind, setKind] = useState('')
  const [account, setAccount] = useState('')
  const { months, periods, categories, accounts } = useMemo(
    () => filterOptions(data),
    [data],
  )
  const [tab, open] = useState(0)
  const [key, setKey] = useState(months[0]?.key ?? '')
  const [period, setPeriod] = useState('')
  const [category, setCategory] = useState('')
  const [query, search] = useState('')
  const [expanded, expand] = useState('')
  const month =
    tab === 1 ? (months.find((m) => m.key === key) ?? months[0]) : months[0]
  function clearFilters() {
    setKind('')
    setAccount('')
    setCategory('')
    setPeriod('')
    search('')
    expand('')
    setAdvanced(false)
  }
  function drill(name: string) {
    clearFilters()
    if (month) setPeriod(month.key)
    setCategory(name)
    open(2)
  }
  function cashflow(monthKey = month?.key) {
    if (monthKey) setKey(monthKey)
    open(1)
  }

  function transactions(id?: string) {
    clearFilters()
    if (id) {
      const tx = data.transactions.find((t) => t.id === id)
      if (tx) {
        search(tx.description)
        expand(id)
      }
    }
    open(2)
  }

  const needle = query
    .trim()
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
  const results = useMemo(
    () =>
      data.transactions.filter(
        (t) =>
          (!period || t.date.startsWith(period)) &&
          (!category || t.category === category) &&
          (!account || account === t.account) &&
          (!kind ||
            (kind === 'בהמתנה' && t.pending) ||
            (kind === 'תשלומים' && !!t.installment) ||
            (kind === 'זיכויים והכנסות' && t.amount > 0) ||
            (kind === 'חיובים' && t.amount < 0)) &&
          (!needle ||
            [
              t.description,
              t.category,
              t.account,
              t.currency,
              String(t.amount),
              date(t.date),
            ].some((v) => v.toLowerCase().includes(needle))),
      ),
    [needle, period, category, account, kind, data],
  )
  const wealth = data.wealth
  return (
    <Theme.Provider value={theme}>
      <SafeAreaView
        style={{ flex: 1, direction: 'rtl', backgroundColor: background }}
      >
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        {tab === 0 ? (
          previewHome ? (
            previewHome({
              dark,
              toggle: () => toggleDark(!dark),
              cashflow,
              transactions,
              wealth: () => open(3),
            })
          ) : (
            <NativeHome
              demo={demo}
              data={data}
              dark={dark}
              toggle={() => toggleDark(!dark)}
              settings={settings}
              hidden={hidden}
              hide={() => setHidden(!hidden)}
              cashflow={cashflow}
              transactions={transactions}
              wealth={() => open(3)}
            />
          )
        ) : (
          <>
            <View
              style={[s.row, { justifyContent: 'space-between', padding: 20 }]}
            >
              <Text style={{ fontWeight: '900', fontSize: 26, color: ink }}>
                Tuck
              </Text>
              <View style={[s.row, { gap: 14 }]}>
                {settings ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={settings}
                    hitSlop={10}
                  >
                    <Text style={s.note}>
                      {demo
                        ? 'הדגמה · חיבור למק'
                        : 'סנכרון · הופק ' + date(data.generatedAt)}{' '}
                      ‹
                    </Text>
                  </Pressable>
                ) : (
                  <Text style={s.note}>
                    {demo || previewHome
                      ? 'נתוני הדגמה'
                      : 'הופק · ' + date(data.generatedAt)}
                  </Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={dark ? 'מצב בהיר' : 'מצב כהה'}
                  hitSlop={8}
                  onPress={() => toggleDark(!dark)}
                >
                  {dark ? (
                    <Sun size={21} color={ink} />
                  ) : (
                    <Moon size={21} color={ink} />
                  )}
                </Pressable>
              </View>
            </View>
            {months.length === 0 && tab === 1 ? (
              <View style={{ flex: 1, padding: 20 }}>
                <Text style={s.section}>אין נתוני תזרים לחודש מכוסה</Text>
              </View>
            ) : tab === 2 ? (
              <View style={{ flex: 1, paddingHorizontal: 20 }}>
                <View style={[s.row, { justifyContent: 'space-between' }]}>
                  <Text style={s.title}>תנועות</Text>
                  <Pressable
                    style={s.row}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: advanced }}
                    onPress={() => setAdvanced(!advanced)}
                  >
                    <SlidersHorizontal size={18} color={accent} />
                    <Text style={[s.label, { color: accent }]}>
                      סינון{kind || account ? ' •' : ''}
                    </Text>
                  </Pressable>
                </View>
                <TextInput
                  style={[
                    s.pill,
                    {
                      fontSize: 17,
                      textAlign: 'right',
                      color: ink,
                      marginVertical: 8,
                    },
                  ]}
                  placeholder="חיפוש לפי עסק, סכום או תאריך"
                  accessibilityLabel="חיפוש תנועות"
                  placeholderTextColor={muted}
                  value={query}
                  onChangeText={search}
                />
                <Filters
                  options={['', ...periods]}
                  value={period}
                  choose={setPeriod}
                  label={(v) => (v ? monthName(v) : 'כל החודשים')}
                />
                <Filters
                  options={['', ...categories]}
                  value={category}
                  choose={setCategory}
                  label={(v) => v || 'כל הקטגוריות'}
                />
                {advanced && (
                  <>
                    <Filters
                      options={[
                        '',
                        'חיובים',
                        'זיכויים והכנסות',
                        'בהמתנה',
                        'תשלומים',
                      ]}
                      label={(v) => v || 'כל הסוגים'}
                      value={kind}
                      choose={setKind}
                    />
                    <Filters
                      options={['', ...accounts]}
                      label={(v) => v || 'כל החשבונות'}
                      value={account}
                      choose={setAccount}
                    />
                  </>
                )}
                <View
                  style={[
                    s.row,
                    { justifyContent: 'space-between', minHeight: 38 },
                  ]}
                >
                  <Text style={s.note}>
                    {results.length === 1
                      ? 'תנועה אחת'
                      : results.length + ' תנועות'}{' '}
                    {data.partial ? '· היסטוריה חלקית' : ''}
                  </Text>
                  {!!(query || kind || account || category || period) && (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={6}
                      onPress={clearFilters}
                    >
                      <Text style={[s.label, { color: accent }]}>ניקוי</Text>
                    </Pressable>
                  )}
                </View>
                <FlatList
                  data={results}
                  keyExtractor={(t) => t.id}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text style={s.section}>אין התאמות בנתונים הזמינים</Text>
                  }
                  renderItem={({ item: t }) => (
                    <View>
                      <Row
                        title={t.description}
                        value={money(t.amount, t.currency)}
                        hint={[
                          date(t.date),
                          t.category,
                          t.pending ? 'בהמתנה' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        onPress={() => expand(expanded === t.id ? '' : t.id)}
                      />
                      {expanded === t.id && (
                        <Text style={s.pill}>
                          {[
                            t.account,
                            t.pending ? 'בהמתנה' : 'הושלמה',
                            t.installment && 'תשלום ' + t.installment,
                          ]
                            .filter(Boolean)
                            .join('  ·  ')}
                        </Text>
                      )}
                    </View>
                  )}
                />
              </View>
            ) : (
              <ScrollView
                key={tab}
                contentContainerStyle={{
                  paddingHorizontal: 20,
                  paddingBottom: 30,
                }}
              >
                {tab === 1 && (
                  <Filters
                    options={months.map((m) => m.key)}
                    value={key}
                    choose={setKey}
                    label={monthName}
                  />
                )}
                <View style={s.hero}>
                  <Text style={s.soft}>
                    {tab === 3
                      ? 'שווי נקי'
                      : 'הוצאות שוטפות  ·  ' + monthName(month.key)}
                  </Text>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={s.amount}>
                    {money(tab === 3 ? wealth.total : month.operating)}
                  </Text>
                  {tab === 3 ? (
                    <Text style={s.soft}>נכון ל־{date(wealth.asOf)}</Text>
                  ) : (
                    <>
                      <Text style={s.soft}>
                        הוצאות חד־פעמיות בנפרד · {money(month.oneOff)}
                      </Text>
                    </>
                  )}
                </View>
                {tab === 1 && (
                  <>
                    <Row title="הכנסות בפועל" value={money(month.income)} />
                    <Row
                      title="סך ההוצאות"
                      hint="כולל הוצאות חד־פעמיות"
                      value={money(month.operating + month.oneOff)}
                    />
                    <Row
                      title="הכנסות פחות הוצאות"
                      hint="לפי הפעילות שנקלטה"
                      value={money(
                        month.income - month.operating - month.oneOff,
                      )}
                    />
                    <Text style={s.section}>הוצאות שוטפות לפי קטגוריה</Text>
                    <Breakdown items={month.categories} select={drill} />
                  </>
                )}
                {tab === 3 && (
                  <>
                    <Text style={s.section}>הרכב ההון</Text>
                    <Breakdown items={wealth.items} />
                    {wealth.notes.length > 0 && (
                      <Text style={s.section}>מקורות ותאריכי שווי</Text>
                    )}
                    {wealth.notes.map((n, i) => (
                      <Text style={s.note} key={i}>
                        {n}
                      </Text>
                    ))}
                  </>
                )}
              </ScrollView>
            )}
          </>
        )}
        <View
          style={[s.row, { backgroundColor: surface, paddingVertical: 10 }]}
        >
          {icons.map((Icon, i) => (
            <Pressable
              key={i}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === i }}
              onPress={() => open(i)}
              style={{ alignItems: 'center', flex: 1, gap: 4 }}
            >
              <Icon
                color={tab === i ? accent : muted}
                strokeWidth={tab === i ? 2.6 : 1.6}
              />
              <Text
                style={{
                  color: tab === i ? accent : muted,
                  fontWeight: tab === i ? '800' : '400',
                }}
              >
                {tabs[i]}
              </Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </Theme.Provider>
  )
}
function makeStyles(dark: boolean, ink: string, muted: string) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    rowDetails: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 3 },
    detailText: {
      textAlign: 'start',
      maxWidth: '100%',
      writingDirection: 'rtl',
    },
    value: { textAlign: 'end', fontVariant: ['tabular-nums'] },
    line: {
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderColor: dark ? '#29403a' : '#e4e8df',
    },
    title: { textAlign: 'start', fontSize: 30, fontWeight: '800', color: ink },
    section: {
      textAlign: 'start',
      fontSize: 21,
      fontWeight: '700',
      marginTop: 26,
      color: ink,
    },
    label: { textAlign: 'start', fontWeight: '600', fontSize: 16, color: ink },
    note: { textAlign: 'start', fontSize: 14, lineHeight: 23, color: muted },
    pill: {
      textAlign: 'start',
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 15,
      backgroundColor: dark ? '#223a34' : '#e6ede6',
      color: ink,
    },
    hero: {
      padding: 22,
      backgroundColor: dark ? '#204b40' : '#142f2a',
      borderRadius: 24,
      marginTop: 8,
    },
    soft: { textAlign: 'start', color: '#d5e6df', fontSize: 16 },
    amount: {
      color: 'white',
      fontSize: 46,
      fontWeight: '700',
      marginVertical: 10,
      textAlign: 'start',
    },
  })
}
