import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Download, ExternalLink } from 'lucide-react'
import { Alert, AlertDescription } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import { Spinner } from '~/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import {
  appUpdateQueryOptions,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'
import { formatFriendlyError } from '~/lib/format'
import type { AppUpdateProgress } from '~/types/famfin.d.ts'

const INITIAL_CHECK_DELAY_MS = 5_000
const BACKGROUND_POLL_INTERVAL_MS = 60 * 60 * 1000

export function NavbarUpdateIndicator() {
  const [checkReady, setCheckReady] = useState(false)
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState<AppUpdateProgress | null>(null)
  const [isInstalling, setIsInstalling] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!isElectronBridgeAvailable()) return
    const timer = window.setTimeout(() => {
      setCheckReady(true)
    }, INITIAL_CHECK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const bridge = window.famfin
    if (!bridge) return
    return bridge.onAppUpdateProgress((next) => {
      setProgress(next)
      if (next.stage === 'error') {
        setIsInstalling(false)
      }
    })
  }, [])

  const updateQuery = useQuery({
    ...appUpdateQueryOptions(),
    enabled: checkReady && isElectronBridgeAvailable(),
    refetchInterval: BACKGROUND_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
  })

  const updateInfo = updateQuery.data
  const latestVersion = updateInfo?.latestVersion ?? null
  const isBusy =
    isInstalling || (progress !== null && progress.stage !== 'error')

  if (!updateInfo?.updateAvailable || !latestVersion) {
    return null
  }

  const fallbackUrl = updateInfo.releaseUrl ?? updateInfo.downloadUrl
  const errorMessage =
    actionError ?? (progress?.stage === 'error' ? progress.message : null)

  async function handleInstallOta() {
    const bridge = window.famfin
    if (!bridge || isBusy) return
    setActionError(null)
    setIsInstalling(true)
    setProgress({
      stage: 'downloading',
      percent: 0,
      message: 'מוריד עדכון...',
    })
    try {
      await bridge.appInstallUpdate()
    } catch (error) {
      setIsInstalling(false)
      setActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'התקנת העדכון נכשלה.',
        ),
      )
    }
  }

  async function handleOpenUrl(url: string) {
    const bridge = window.famfin
    if (!bridge) return
    setActionError(null)
    try {
      await bridge.appOpenUpdateUrl(url)
    } catch (error) {
      setActionError(
        formatFriendlyError(
          error instanceof Error ? error.message : undefined,
          'פתיחת קישור ההורדה נכשלה.',
        ),
      )
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`גרסה חדשה זמינה v${latestVersion}`}
              className="gap-1.5 text-primary hover:bg-primary/10 hover:text-primary"
              onClick={() => setOpen(true)}
            />
          }
        >
          {isBusy ? (
            <>
              <Spinner className="size-3.5" aria-hidden />
              {progress?.stage === 'downloading' &&
              typeof progress.percent === 'number' ? (
                <bdi
                  dir="ltr"
                  className="font-mono text-[0.8rem] leading-none tabular-nums"
                >
                  {progress.percent}%
                </bdi>
              ) : (
                <span className="leading-none">מעדכן...</span>
              )}
            </>
          ) : (
            <>
              <Download data-icon="inline-start" aria-hidden />
              <bdi
                dir="ltr"
                className="font-mono text-[0.8rem] leading-none tabular-nums"
              >
                v{latestVersion}
              </bdi>
            </>
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {isBusy && progress?.message
            ? progress.message
            : `גרסה חדשה של Tuck זמינה (v${latestVersion})`}
        </TooltipContent>
      </Tooltip>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Download className="size-4 shrink-0 text-primary" aria-hidden />
              <DialogTitle>גרסה חדשה של Tuck זמינה</DialogTitle>
              <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
                <bdi dir="ltr" className="font-mono">
                  v{latestVersion}
                </bdi>
              </Badge>
            </div>
            <DialogDescription>
              {updateInfo.currentVersion ? (
                <>
                  הגרסה המותקנת כרגע היא{' '}
                  <bdi dir="ltr" className="font-mono">
                    v{updateInfo.currentVersion}
                  </bdi>
                  .
                </>
              ) : (
                'ניתן לעדכן את האפליקציה ולהפעיל אותה מחדש בלחיצה אחת.'
              )}
            </DialogDescription>
          </DialogHeader>

          {progress && progress.stage !== 'error' && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Spinner className="size-3" aria-hidden />
                  {progress.message}
                </span>
                {progress.stage === 'downloading' &&
                  typeof progress.percent === 'number' && (
                    <bdi dir="ltr" className="font-mono text-[11px]">
                      {progress.percent}%
                    </bdi>
                  )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                {progress.stage === 'downloading' &&
                typeof progress.percent === 'number' ? (
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{ width: `${Math.max(2, progress.percent)}%` }}
                  />
                ) : (
                  <div className="h-full w-full animate-pulse rounded-full bg-primary/75" />
                )}
              </div>
            </div>
          )}

          {errorMessage && (
            <Alert variant="destructive" className="py-2 text-xs">
              <AlertTriangle className="size-3.5" />
              <AlertDescription className="flex flex-col gap-1.5">
                <span>{errorMessage}</span>
                {fallbackUrl && (
                  <button
                    type="button"
                    className="inline-flex w-fit items-center gap-1 font-medium underline underline-offset-2"
                    onClick={() => void handleOpenUrl(fallbackUrl)}
                  >
                    <ExternalLink className="size-3" aria-hidden />
                    הורדה ידנית מ־GitHub Releases
                  </button>
                )}
              </AlertDescription>
            </Alert>
          )}

          {!isBusy && (
            <div className="flex flex-wrap items-center gap-2">
              {updateInfo.canInstallOta ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleInstallOta()}
                >
                  <Download data-icon="inline-start" />
                  עדכן והפעל מחדש
                </Button>
              ) : (
                (updateInfo.downloadUrl ?? updateInfo.releaseUrl) && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const target =
                        updateInfo.downloadUrl ?? updateInfo.releaseUrl
                      if (target) void handleOpenUrl(target)
                    }}
                  >
                    <Download data-icon="inline-start" />
                    הורדת גרסה חדשה
                  </Button>
                )
              )}

              {updateInfo.releaseUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  onClick={() => {
                    if (updateInfo.releaseUrl) {
                      void handleOpenUrl(updateInfo.releaseUrl)
                    }
                  }}
                >
                  <ExternalLink data-icon="inline-start" />
                  פרטי הגרסה
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
