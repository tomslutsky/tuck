import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  ReceiptText,
  Trash2,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import { Separator } from '~/components/ui/separator'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  formatIsoDate,
  formatTime,
  getProviderDisplayName,
  getStageLabel,
  getSyncKindLabel,
  getSyncResultStatusLabel,
} from '~/lib/format'

export function SyncActivityPanel() {
  const {
    logs,
    latestReceipt,
    activeProvider,
    lastError,
    isRunning,
    clearLogs,
  } = useSyncActivity()

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="size-4 text-primary" aria-hidden />
            פעילות סנכרון חיה
          </CardTitle>
          <CardDescription>
            {isRunning && activeProvider
              ? `מסנכרן כעת את ${getProviderDisplayName(activeProvider)}…`
              : 'מעקב שלבים בזמן אמת אחר פתיחת הדפדפן, אימות SMS והעלאה.'}
          </CardDescription>
          {logs.length > 0 && (
            <CardAction>
              <Button
                variant="ghost"
                size="xs"
                onClick={clearLogs}
                disabled={isRunning}
              >
                <Trash2 data-icon="inline-start" />
                ניקוי
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {lastError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{lastError}</span>
            </div>
          )}

          {logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-8 text-center text-muted-foreground">
              <Clock className="size-5 opacity-60" aria-hidden />
              <p className="text-sm font-medium text-foreground/80">
                אין פעילות סנכרון עדיין
              </p>
              <p className="text-xs">
                בחרו ספק והפעילו סנכרון או בדיקת דמה כדי לעקוב אחר השלבים כאן.
              </p>
            </div>
          ) : (
            <ol className="flex max-h-72 flex-col gap-2 overflow-y-auto pe-1">
              {logs.map((entry, index) => {
                const isLatestRunning = index === 0 && isRunning
                const isFailed = entry.event.stage === 'failed'
                const isDone = entry.event.stage === 'completed'
                return (
                  <li
                    key={entry.id}
                    className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs"
                  >
                    <span className="mt-0.5 shrink-0">
                      {isLatestRunning ? (
                        <Loader2
                          className="size-3.5 animate-spin text-primary"
                          aria-hidden
                        />
                      ) : isFailed ? (
                        <AlertCircle
                          className="size-3.5 text-destructive"
                          aria-hidden
                        />
                      ) : isDone ? (
                        <CheckCircle2
                          className="size-3.5 text-chart-4"
                          aria-hidden
                        />
                      ) : (
                        <span className="mt-1 block size-2 rounded-full bg-primary/60" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {getProviderDisplayName(entry.event.provider)} ·{' '}
                          {getStageLabel(entry.event.stage)}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatTime(entry.timestamp)}
                        </span>
                      </div>
                      {entry.event.message && (
                        <p className="mt-0.5 break-words text-muted-foreground">
                          {entry.event.message}
                        </p>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ReceiptText className="size-4 text-primary" aria-hidden />
            קבלה אחרונה
          </CardTitle>
          <CardDescription>
            סיכום אצוות הסנכרון האחרונה שהסתיימה בהצלחה.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {!latestReceipt ? (
            <p className="text-sm text-muted-foreground">
              עדיין לא התקבלה קבלת סנכרון בהפעלה זו.
            </p>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {getProviderDisplayName(latestReceipt.provider)}
                </span>
                <Badge
                  variant={
                    latestReceipt.status === 'ingested'
                      ? 'teal'
                      : latestReceipt.status === 'dry-run'
                        ? 'default'
                        : 'secondary'
                  }
                >
                  {getSyncResultStatusLabel(latestReceipt.status)}
                </Badge>
              </div>

              <Separator />

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">סוג סנכרון</dt>
                  <dd className="mt-0.5 font-medium">
                    {getSyncKindLabel(latestReceipt.syncKind)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">תאריך התחלה</dt>
                  <dd className="mt-0.5 font-medium">
                    {formatIsoDate(latestReceipt.startDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">חשבונות</dt>
                  <dd className="mt-0.5 font-medium">
                    {latestReceipt.accountCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">תנועות</dt>
                  <dd className="mt-0.5 font-medium">
                    {latestReceipt.transactionCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">חיובים עתידיים</dt>
                  <dd className="mt-0.5 font-medium">
                    {latestReceipt.futureDebitCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">מזהה אצווה</dt>
                  <dd className="mt-0.5 truncate font-mono text-[11px]">
                    <bdi dir="ltr" title={latestReceipt.batchId}>
                      {latestReceipt.batchId}
                    </bdi>
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
