import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  Check,
  CircleAlert,
  History,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { CredentialsForm } from '~/components/CredentialsForm'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Alert, AlertDescription } from '~/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '~/components/ui/alert-dialog'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '~/components/ui/empty'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import { Separator } from '~/components/ui/separator'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import { companionKeys, getBridge } from '~/lib/collectorClient'
import {
  formatCoverage,
  formatFriendlyError,
  formatRelativeTime,
} from '~/lib/format'
import { useConnectionStates } from '~/lib/hooks'
import { backendKeys, useUpdateConnection } from '~/lib/trpc'

interface ConnectionPageProps {
  connectionId: string
}

export function ConnectionPage({ connectionId }: ConnectionPageProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { active, isRunning, triggerSync } = useSyncActivity()
  const { connections, isLoading } = useConnectionStates()
  const updateConnection = useUpdateConnection()

  const item = connections.find((c) => c.connection.id === connectionId)

  const [labelDraft, setLabelDraft] = useState('')
  const [labelSaved, setLabelSaved] = useState(false)
  const [deleteWithData, setDeleteWithData] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (item) {
      setLabelDraft(item.connection.label)
    }
  }, [item?.connection.id, item?.connection.label])

  const deleteConnectionMutation = useMutation({
    mutationFn: async (deleteData: boolean) => {
      return await getBridge().deleteConnection(connectionId, deleteData)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: backendKeys.all })
      void queryClient.invalidateQueries({ queryKey: companionKeys.all })
      void navigate({ to: '/sources' })
    },
    onError: (err) => {
      setActionError(
        formatFriendlyError(err, 'מחיקת החיבור נכשלה. נסו שוב.'),
      )
    },
  })

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-48 rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (!item) {
    return (
      <Card>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>החיבור המבוקש לא נמצא</EmptyTitle>
            <EmptyDescription>
              ייתכן שהחיבור נמחק או שהכתובת אינה תקפה.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link to="/sources" />}
            >
              <ArrowRight data-icon="inline-start" />
              חזרה למקורות וסנכרון
            </Button>
          </EmptyContent>
        </Empty>
      </Card>
    )
  }

  const isThisRunning =
    active?.connectionId === item.connection.id ||
    (!active?.connectionId && active?.provider === item.provider.id)
  const lastSyncAt =
    item.plan?.lastSuccessfulSyncAt ?? item.connection.lastSyncAt
  const coverage = formatCoverage(
    item.plan?.earliestCoveredDate,
    item.plan?.latestCoveredDate,
  )
  const subtitle = lastSyncAt
    ? [
        `סונכרן ${formatRelativeTime(lastSyncAt)}`,
        coverage ? `טווח ${coverage}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'פרטי התחברות מקומיים ואפשרויות סנכרון.'

  const labelDirty = labelDraft.trim() !== item.connection.label.trim()

  async function handleSaveLabel() {
    setActionError(null)
    setLabelSaved(false)
    try {
      await updateConnection.mutateAsync({
        connectionId: item!.connection.id,
        label: labelDraft.trim(),
      })
      setLabelSaved(true)
      window.setTimeout(() => setLabelSaved(false), 2500)
    } catch (err) {
      setActionError(
        formatFriendlyError(err, 'שמירת התווית נכשלה. נסו שוב.'),
      )
    }
  }

  async function handleToggleEnabled(enabled: boolean) {
    setActionError(null)
    try {
      await updateConnection.mutateAsync({
        connectionId: item!.connection.id,
        enabled,
      })
    } catch (err) {
      setActionError(
        formatFriendlyError(err, 'עדכון מצב החיבור נכשל. נסו שוב.'),
      )
    }
  }

  async function handleManualLoginChange(manualLogin: boolean) {
    setActionError(null)
    try {
      await updateConnection.mutateAsync({
        connectionId: item!.connection.id,
        manualLogin,
      })
    } catch (err) {
      setActionError(
        formatFriendlyError(err, 'עדכון הגדרת ההתחברות הידנית נכשל.'),
      )
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          nativeButton={false}
          render={<Link to="/sources" />}
        >
          <ArrowRight data-icon="inline-start" />
          חזרה למקורות וסנכרון
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ProviderIcon provider={item.provider.id} size="lg" />
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight">
                  {item.displayName}
                </h1>
                {!item.enabled && <Badge variant="secondary">מושבת</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={!item.canSync || isRunning}
              onClick={() =>
                triggerSync({
                  provider: item.provider.id,
                  connectionId: item.connection.id,
                  displayLabel: item.displayName,
                  manualLogin: item.manualLogin,
                  mode: 'auto',
                })
              }
            >
              {isThisRunning && active?.mode === 'auto' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : (
                <RefreshCw data-icon="inline-start" />
              )}
              סנכרון
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!item.canSync || isRunning}
              onClick={() =>
                triggerSync({
                  provider: item.provider.id,
                  connectionId: item.connection.id,
                  displayLabel: item.displayName,
                  manualLogin: item.manualLogin,
                  mode: 'backfill',
                })
              }
            >
              {isThisRunning && active?.mode === 'backfill' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : (
                <History data-icon="inline-start" />
              )}
              ייבוא היסטורי
            </Button>
          </div>
        </div>
      </div>

      {actionError && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden />
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>פרטי חיבור</CardTitle>
          <CardDescription>
            שם מזהה והשתתפות בסנכרון האוטומטי עבור חיבור זה.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void handleSaveLabel()
            }}
          >
            <Field className="min-w-56 flex-1">
              <FieldLabel htmlFor="connection-label-input">
                תווית לחיבור
              </FieldLabel>
              <Input
                id="connection-label-input"
                placeholder="למשל: משותף, כרטיס ראשי, בן/בת זוג"
                maxLength={80}
                value={labelDraft}
                onChange={(event) => setLabelDraft(event.target.value)}
                disabled={updateConnection.isPending}
              />
            </Field>
            <Button
              type="submit"
              size="sm"
              variant={labelDirty ? 'default' : 'outline'}
              disabled={!labelDirty || updateConnection.isPending}
            >
              {labelSaved ? (
                <Check data-icon="inline-start" />
              ) : null}
              {labelSaved ? 'נשמר' : 'שמירת תווית'}
            </Button>
          </form>

          <Separator />

          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>חיבור פעיל</FieldTitle>
              <FieldDescription>
                כאשר החיבור כבוי, הוא לא ייסרק בסנכרון האוטומטי ולא יוצגו
                עבורו התראות חוסר עדכניות.
              </FieldDescription>
            </FieldContent>
            <Switch
              aria-label="חיבור פעיל"
              checked={item.enabled}
              disabled={updateConnection.isPending}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
          </Field>
        </CardContent>
      </Card>

      <CredentialsForm
        provider={item.provider}
        hasCredentials={item.hasCredentials}
        connectionId={item.connection.id}
        displayNameOverride={item.displayName}
        manualLoginOverride={item.manualLogin}
        onManualLoginChange={(checked) => void handleManualLoginChange(checked)}
      />

      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle className="text-destructive">מחיקת חיבור</CardTitle>
          <CardDescription>
            מחיקת החיבור תסיר את פרטי ההתחברות מהמחשב ואת רשומת החיבור. ניתן
            לבחור האם להשאיר את הנתונים שסונכרנו או למחוק חשבונות ששויכו אך
            ורק לחיבור זה.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            חשבונות משותפים שמחוברים גם דרך התחברות אחרת יישמרו תמיד.
          </p>

          <AlertDialog
            onOpenChange={(open) => {
              if (!open) setDeleteWithData(false)
            }}
          >
            <AlertDialogTrigger
              render={
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleteConnectionMutation.isPending}
                />
              }
            >
              <Trash2 data-icon="inline-start" />
              מחיקת חיבור
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  למחוק את החיבור &ldquo;{item.displayName}&rdquo;?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  פרטי ההתחברות והסשן המקומי יימחקו מהמחשב. בחרו האם למחוק גם
                  את התנועות והחשבונות הבלעדיים לחיבור זה.
                </AlertDialogDescription>
              </AlertDialogHeader>

              <Field orientation="horizontal" className="rounded-lg border p-3">
                <FieldContent>
                  <FieldTitle>מחיקת נתונים בלעדיים לחיבור</FieldTitle>
                  <FieldDescription>
                    מוחק חשבונות ותנועות שסונכרנו רק דרך חיבור זה. חשבונות
                    משותפים יישמרו.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  aria-label="מחיקת נתונים בלעדיים לחיבור"
                  checked={deleteWithData}
                  onCheckedChange={setDeleteWithData}
                />
              </Field>

              <AlertDialogFooter>
                <AlertDialogCancel>ביטול</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => deleteConnectionMutation.mutate(deleteWithData)}
                >
                  {deleteWithData ? 'מחיקת חיבור ונתונים' : 'מחיקת חיבור בלבד'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
    </div>
  )
}
