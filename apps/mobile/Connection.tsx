import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { usePreventScreenCapture } from 'expo-screen-capture'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as sync from './sync'
import type { PhonePairing } from '@tuck/shared/mobileSync'
import type { MobileSnapshot } from '@tuck/shared/mobile'

function Action({
  label,
  onPress,
  disabled,
}: {
  label: string
  onPress: () => void
  disabled: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[s.button, disabled && { opacity: 0.5 }]}
    >
      <Text style={{ color: 'white', fontSize: 17, textAlign: 'center' }}>
        {label}
      </Text>
    </Pressable>
  )
}
export function Connection({
  render,
}: {
  render: (
    data: MobileSnapshot | undefined,
    settings: () => void,
  ) => React.ReactNode
}) {
  usePreventScreenCapture()
  const [state, save] = useState<Awaited<ReturnType<typeof sync.checkpoint>>>()
  const [data, show] = useState<MobileSnapshot>()
  const [visible, settings] = useState(false)
  const [scanning, scan] = useState(false)
  const [permission, request] = useCameraPermissions()
  const [message, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const epoch = useRef(0)
  const keys = useRef<PhonePairing | null>(null)
  useEffect(() => {
    sync
      .checkpoint()
      .then(save)
      .catch(() => {
        settings(true)
        notify('לא ניתן לקרוא את מצב החיבור')
      })
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        epoch.current++
        keys.current = null
        show(undefined)
        scan(false)
        notify('')
      }
    })
    return () => {
      sub.remove()
      epoch.current++
      keys.current = null
    }
  }, [])
  async function run(
    task: (active: () => boolean) => Promise<void>,
    failure: string,
  ) {
    if (running.current) return
    running.current = true
    setBusy(true)
    notify('')
    const version = epoch.current
    const active = () =>
      version === epoch.current && AppState.currentState === 'active'
    try {
      await task(active)
    } catch {
      if (active()) notify(failure)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function update() {
    if (!state) return
    void run(
      async (active) => {
        const pairing = keys.current ?? (await sync.unlock(state))
        if (!active()) return
        keys.current = pairing
        let restore = false
        if (!data && state.sequence) {
          try {
            const cached = await sync.cached(pairing, state)
            if (!active()) return
            show(cached)
            settings(false)
          } catch {
            restore = true
          }
        }
        const result = await sync.refresh(pairing, state, restore)
        if (result) save(result.state)
        if (!active()) return
        if (result) {
          show(result.snapshot)
          settings(false)
          notify('העדכון התקבל')
        } else if (!data && !state.sequence) notify('ממתין לאישור במק')
        else notify('אין עדכון חדש')
      },
      state.sequence
        ? 'לא ניתן לעדכן. אם קיים עותק פתוח הוא נשמר.'
        : 'לא התקבל עדכון. יש לאשר במק ולפרסם את הנתונים.',
    )
  }
  useEffect(() => {
    if (!state?.expiresAt || state.sequence || !keys.current || busy) return
    if (state.expiresAt < Date.now()) {
      notify('אם טרם אישרתם במק, מחקו את החיבור המקומי וסרקו הזמנה חדשה.')
      return
    }
    const timer = setTimeout(() => {
      if (keys.current && AppState.currentState === 'active') update()
    }, 3000)
    return () => clearTimeout(timer)
  }, [state, busy])
  function remove() {
    Alert.alert(
      'למחוק את החיבור מהמכשיר?',
      'העותק המקומי יימחק. יש לבטל את המכשיר גם במק.',
      [
        { text: 'ביטול' },
        {
          text: 'מחיקה',
          onPress: () =>
            void run(async () => {
              await sync.disconnect()
              keys.current = null
              save(null)
              show(undefined)
              settings(false)
            }, 'המחיקה לא הושלמה'),
        },
      ],
    )
  }
  if (state === undefined && !visible) return <SafeAreaView />
  if (!visible && (data || state === null))
    return render(data, () => settings(true))
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: '#f8f8f3', direction: 'rtl' }}
    >
      <ScrollView
        contentContainerStyle={{ direction: 'rtl', padding: 24, gap: 16 }}
      >
        <Text style={s.heading}>סנכרון עם המק</Text>
        {state === null ? (
          <>
            <Text style={s.text}>
              במק פותחים את הגדרות הסנכרון למובייל ומוסיפים מכשיר. סורקים רק קוד
              שמוצג במק שלך.
            </Text>
            {scanning && permission?.granted ? (
              <CameraView
                style={{ height: 310 }}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data: qr }) => {
                  scan(false)
                  void run(async (active) => {
                    const result = await sync.pair(qr)
                    save(result.state)
                    if (active()) keys.current = result.pairing
                  }, 'הצימוד נכשל. יש לוודא שהוגדרה פתיחה ביומטרית ולסרוק קוד חדש.')
                }}
              />
            ) : (
              <Action
                label="סריקת QR"
                disabled={busy}
                onPress={async () => {
                  if (permission?.granted || (await request()).granted)
                    scan(true)
                  else notify('נדרשת הרשאה למצלמה')
                }}
              />
            )}
          </>
        ) : (
          state && (
            <>
              {state.sequence === 0 && keys.current && (
                <Text style={s.text}>
                  הסריקה הושלמה. אשרו את החיבור במק. הנתונים יופיעו כאן לאחר
                  האישור.
                </Text>
              )}
              {state.receivedAt && (
                <Text style={s.text}>
                  הורדה אחרונה ·{' '}
                  {new Date(state.receivedAt).toLocaleString('he-IL')}
                </Text>
              )}
              <Action
                label={keys.current ? 'בדיקה לעדכון' : 'פתיחה מאובטחת'}
                disabled={busy}
                onPress={update}
              />
            </>
          )
        )}
        {busy && <Text style={s.text}>רגע…</Text>}
        {!!message && (
          <Text accessibilityLiveRegion="polite" style={s.text}>
            {message}
          </Text>
        )}
        {(data || state === null) && (
          <Action
            disabled={false}
            label={data ? 'חזרה' : 'חזרה להדגמה'}
            onPress={() => {
              settings(false)
              scan(false)
            }}
          />
        )}
        {state !== null && (
          <Action
            label="מחיקת החיבור המקומי"
            disabled={busy}
            onPress={remove}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  )
}
const s = StyleSheet.create({
  heading: {
    textAlign: 'start',
    fontSize: 27,
    fontWeight: '700',
    color: '#142f2a',
  },
  text: { textAlign: 'start', fontSize: 17, lineHeight: 26, color: '#142f2a' },
  button: { backgroundColor: '#146656', borderRadius: 16, padding: 16 },
})
