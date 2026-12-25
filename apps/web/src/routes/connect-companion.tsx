import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  AuthLoading,
  Authenticated,
  Unauthenticated,
  useMutation,
  useQuery,
} from 'convex/react'
import { AlertCircle, CheckCircle2, Laptop, ShieldCheck } from 'lucide-react'
import { AuthGateCard } from '~/components/AuthGateCard'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { api } from '../../../../convex/_generated/api'

interface ConnectCompanionSearch {
  port?: number
  state?: string
  device?: string
}

export const Route = createFileRoute('/connect-companion')({
  validateSearch: (search: Record<string, unknown>): ConnectCompanionSearch => {
    const rawPort = Number(search.port)
    return {
      port:
        Number.isInteger(rawPort) && rawPort >= 1024 && rawPort <= 65535
          ? rawPort
          : undefined,
      state:
        typeof search.state === 'string' && search.state.length >= 16
          ? search.state
          : undefined,
      device:
        typeof search.device === 'string' && search.device.trim()
          ? search.device.trim().slice(0, 80)
          : 'Mac Companion',
    }
  },
  component: ConnectCompanionPage,
})

function ConnectCompanionPage() {
  return (
    <>
      <AuthLoading>
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4 py-12">
          <Skeleton className="h-56 w-full rounded-xl" />
        </main>
      </AuthLoading>

      <Unauthenticated>
        <AuthGateCard />
      </Unauthenticated>

      <Authenticated>
        <ApproveCompanionCard />
      </Authenticated>
    </>
  )
}

function ApproveCompanionCard() {
  const { port, state, device } = Route.useSearch()
  const me = useQuery(api.users.currentUser)
  const createLinkCode = useMutation(api.companionKeys.createCompanionLinkCode)
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const siteUrl = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '')

  const isValidRequest = Boolean(port && state && siteUrl)

  async function handleApprove() {
    if (!port || !state || !siteUrl) return
    setSubmitting(true)
    setError(null)
    try {
      const { code } = await createLinkCode({ deviceLabel: device })
      const callbackUrl = new URL(`http://127.0.0.1:${port}/callback`)
      callbackUrl.searchParams.set('code', code)
      callbackUrl.searchParams.set('state', state)
      callbackUrl.searchParams.set('siteUrl', siteUrl)
      setDone(true)
      window.location.assign(callbackUrl.toString())
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'לא ניתן להנפיק קוד חיבור. נסו שוב.',
      )
      setSubmitting(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4 py-12">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Laptop className="size-4 text-primary" />
              אישור חיבור FamFin Companion
            </CardTitle>
            {me?.username && <Badge variant="secondary">{me.username}</Badge>}
          </div>
          <CardDescription>
            אפליקציית הסנכרון המקומית מבקשת גישה להזנת נתונים לחשבון משק הבית
            שלכם.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {!isValidRequest ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>קישור חיבור לא תקין</AlertTitle>
              <AlertDescription>
                פתחו את הליך החיבור מחדש מתוך אפליקציית FamFin Companion.
              </AlertDescription>
            </Alert>
          ) : done ? (
            <Alert>
              <CheckCircle2 />
              <AlertTitle>החיבור אושר</AlertTitle>
              <AlertDescription>
                מעביר את האישור חזרה לאפליקציית ה־Companion… אפשר לסגור לשונית
                זו לאחר שהחלון מתעדכן.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">מכשיר</span>
                  <span className="font-medium text-foreground">{device}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">הרשאות</span>
                  <span className="font-medium text-foreground">
                    העלאת תנועות ותכנית סנכרון בלבד
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  יונפק מפתח API ייעודי וניתן לביטול בכל עת. ה־Companion אינו
                  מקבל גישה לקריאת היסטוריית החשבון או לסיסמת FamFin שלכם.
                </span>
              </div>
            </>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>שגיאה</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        {isValidRequest && !done && (
          <CardFooter>
            <Button
              className="w-full"
              disabled={submitting}
              onClick={() => void handleApprove()}
            >
              {submitting && <Spinner data-icon="inline-start" />}
              אישור וחיבור ה־Companion
            </Button>
          </CardFooter>
        )}
      </Card>
    </main>
  )
}
