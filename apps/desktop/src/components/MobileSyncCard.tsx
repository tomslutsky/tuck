import { useEffect, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import QRCode from 'qrcode'
import { deviceLabel, mobileToken, mobileUrl } from '../../electron/mobileTypes'
import { Disclosure } from './Disclosure'
import { Button } from './ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from './ui/field'
import { Input } from './ui/input'
import { Switch } from './ui/switch'
import type { MobileCommand, MobileStatus } from '../../electron/mobileTypes'

type Submit = (command: MobileCommand) => Promise<boolean>
const labels = {
  baseUrl: 'כתובת שרת המובייל (HTTPS)',
  token: 'אסימון ניהול למובייל',
  label: 'שם המכשיר',
}
const validation = {
  baseUrl: mobileUrl,
  token: mobileToken,
  label: deviceLabel,
}
function MobileForm({
  action,
  status,
  submit,
  busy,
}: {
  action: 'configure' | 'invite'
  status: MobileStatus
  submit: Submit
  busy: boolean
}) {
  const fields: Array<keyof typeof labels> =
    action === 'configure' ? ['baseUrl', 'token'] : ['label']
  const form = useForm({
    defaultValues: {
      baseUrl: status.baseUrl,
      token: '',
      label: 'Android ' + (status.devices.length + 1),
    },
    onSubmit: async ({ value }) => {
      const success = await submit(
        action === 'configure'
          ? { type: action, baseUrl: value.baseUrl, token: value.token }
          : { type: action, label: value.label },
      )
      if (success) form.reset()
    },
  })
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <FieldGroup>
        {fields.map((name) => (
          <form.Field
            key={name}
            name={name}
            validators={{ onSubmit: validation[name] }}
          >
            {(field) => {
              const invalid = !field.state.meta.isValid
              const id = 'mobile-' + name
              return (
                <Field data-invalid={invalid}>
                  <FieldLabel htmlFor={id}>{labels[name]}</FieldLabel>
                  <Input
                    id={id}
                    dir={name === 'label' ? 'auto' : 'ltr'}
                    autoComplete="off"
                    type={name === 'token' ? 'password' : 'text'}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    disabled={busy}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? id + '-error' : undefined}
                  />
                  {invalid && (
                    <FieldError
                      id={id + '-error'}
                      errors={field.state.meta.errors}
                    />
                  )}
                </Field>
              )
            }}
          </form.Field>
        ))}
        <Button className="self-start" type="submit" disabled={busy}>
          {action === 'configure' ? 'שמירת הגדרות' : 'יצירת קוד QR'}
        </Button>
      </FieldGroup>
    </form>
  )
}
function InviteQR({ qr }: { qr: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true
    void QRCode.toDataURL(qr, { width: 360 })
      .then((url) => {
        if (active) setSrc(url)
      })
      .catch(() => {
        if (active) setSrc('error')
      })
    return () => {
      active = false
    }
  }, [qr])
  if (src === 'error')
    return <p role="alert">לא ניתן להציג את הקוד. יש ליצור הזמנה חדשה.</p>
  return src ? (
    <img
      className="max-w-full self-center"
      src={src}
      alt="קוד לסריקה באפליקציית Tuck"
    />
  ) : null
}
const date = (time: number) => new Date(time).toLocaleString('he-IL')
export function MobileSyncCard() {
  const [status, setStatus] = useState<MobileStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState('')
  const bridge = window.tuck
  useEffect(() => {
    if (!bridge || busy) return
    let active = true
    async function refresh() {
      try {
        const next = await bridge!.mobileSync({ type: 'status' })
        if (active) setStatus(next)
      } catch {
        if (active) setError('לא ניתן לקרוא את הגדרות המובייל מהאחסון המאובטח.')
      }
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [bridge, busy])
  if (!bridge) return null
  const submit: Submit = async (command) => {
    setBusy(true)
    setError('')
    try {
      const next = await bridge.mobileSync(command)
      setStatus(next)
      setError(next.error ?? '')
      return !next.error
    } catch {
      setError('הפעולה נכשלה. יש לבדוק את ההגדרות ואת הגישה לאחסון המאובטח.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const invite = status?.invitation
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>
            <label htmlFor="mobile-enabled">סנכרון למובייל</label>
          </CardTitle>
          <Switch
            id="mobile-enabled"
            disabled={!status?.baseUrl || busy}
            checked={status?.enabled ?? false}
            onCheckedChange={(enabled) =>
              void submit({ type: 'toggle', enabled })
            }
          />
        </div>
        <CardDescription>
          כל מכשיר Android מחובר מקבל עותק מוצפן לקריאה בלבד של בית, תזרים,
          תנועות והון. כיבוי או ניתוק לא מוחקים עותקים שכבר הורדו.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {status && (
          <>
            {status.baseUrl ? (
              <Disclosure
                title={
                  <>
                    הגדרות שרת · <bdi>{status.baseUrl}</bdi>
                  </>
                }
              >
                <MobileForm
                  key={status.baseUrl}
                  action="configure"
                  {...{ status, submit, busy }}
                />
              </Disclosure>
            ) : (
              <MobileForm action="configure" {...{ status, submit, busy }} />
            )}
            {status.devices.map((device) => (
              <div
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <strong className="break-all">
                    <bdi>{device.label}</bdi>
                  </strong>
                  <p className="text-muted-foreground">
                    חיבור · {date(device.pairedAt)} ·{' '}
                    {device.lastUpload
                      ? 'העלאה אחרונה · ' + date(device.lastUpload)
                      : 'טרם הועלה עותק'}
                  </p>
                  {device.pending && (
                    <p role="status">
                      {device.pending === 'revoke'
                        ? 'הניתוק עדיין לא אושר בשרת. ייתכן שהגישה עדיין פעילה.'
                        : device.pending === 'toggle'
                          ? status.enabled
                            ? 'ממתינים לאישור ההפעלה בשרת.'
                            : 'הכיבוי עדיין לא אושר בשרת. ייתכן שהגישה עדיין פעילה.'
                          : 'ממתינים להעלאה.'}{' '}
                      ניסיון נוסף יתבצע אוטומטית.
                    </p>
                  )}
                </div>
                {device.pending !== 'revoke' &&
                  (confirm === device.id ? (
                    <div className="flex gap-2">
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => {
                          setConfirm('')
                          void submit({ type: 'revoke', id: device.id })
                        }}
                      >
                        ניתוק לצמיתות
                      </Button>
                      <Button variant="ghost" onClick={() => setConfirm('')}>
                        ביטול
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirm(device.id)}
                    >
                      ניתוק מכשיר
                    </Button>
                  ))}
              </div>
            ))}
            {status.enabled && (
              <>
                {status.devices.some((d) => d.pending !== 'revoke') && (
                  <Button
                    className="self-start"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void submit({ type: 'publish' })}
                  >
                    פרסום עכשיו
                  </Button>
                )}
                {invite ? (
                  <div className="flex flex-col gap-3 border-t pt-3">
                    {invite.invalid ? (
                      <p role="alert">
                        לא ניתן לאמת את הסריקה. בטלו את ההזמנה וצרו קוד חדש.
                      </p>
                    ) : invite.verified ? (
                      <>
                        <p role="status">
                          לאשר את החיבור של <bdi>{invite.label}</bdi>? המכשיר
                          יקבל גישה לקריאה לכל ארבעת המסכים, כולל תנועות והון.
                          אשרו רק אם סרקתם כעת את הקוד בעצמכם.
                        </p>
                        <Button
                          className="self-start"
                          disabled={busy}
                          onClick={() =>
                            void submit({ type: 'approve', id: invite.id })
                          }
                        >
                          אישור חיבור
                        </Button>
                      </>
                    ) : (
                      <>
                        <p>
                          סרקו באפליקציית Tuck במכשיר <bdi>{invite.label}</bdi>{' '}
                          עד {date(invite.expiresAt)}. אין לשתף את הקוד.
                        </p>
                        <InviteQR key={invite.id} qr={invite.qr} />
                      </>
                    )}
                    <Button
                      className="self-start"
                      disabled={busy}
                      variant="outline"
                      onClick={() =>
                        void submit({ type: 'revoke', id: invite.id })
                      }
                    >
                      ביטול הזמנה
                    </Button>
                  </div>
                ) : (
                  <MobileForm action="invite" {...{ status, submit, busy }} />
                )}
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
