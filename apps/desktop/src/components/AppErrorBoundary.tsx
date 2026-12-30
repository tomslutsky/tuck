import { Component, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Home,
  RotateCw,
} from 'lucide-react'
import { cn } from 'cn'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import type { ErrorInfo, ReactNode } from 'react'

export interface AppErrorFallbackProps {
  error: unknown
  onReset?: () => void
  onGoHome?: () => void
}

function extractErrorDetails(error: unknown) {
  if (error instanceof Error) {
    return error.stack ? `${error.message}\n\n${error.stack}` : error.message
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error, null, 2)
  } catch {
    return String(error)
  }
}

export function AppErrorFallback({
  error,
  onReset,
  onGoHome,
}: AppErrorFallbackProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const details = extractErrorDetails(error)

  const handleReload = () => {
    if (onReset) {
      onReset()
      return
    }
    window.location.reload()
  }

  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome()
      return
    }
    window.location.hash = '#/'
    onReset?.()
  }

  const handleCopy = () => {
    void navigator.clipboard.writeText(details).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <div
      dir="rtl"
      className="flex min-h-[60vh] w-full items-center justify-center p-6"
    >
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="size-5" aria-hidden />
          </div>
          <CardTitle>משהו השתבש בהצגת המסך</CardTitle>
          <CardDescription>
            אירעה שגיאה בלתי צפויה. הנתונים שלכם נשמרו בצורה בטוחה — אפשר לטעון
            מחדש את המסך או לחזור לדף הבית.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
            <div className="flex items-center justify-between gap-2">
              <CollapsibleTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground"
                  />
                }
              >
                פרטים טכניים
                <ChevronDown
                  data-icon="inline-end"
                  className={cn(
                    'transition-transform',
                    detailsOpen && 'rotate-180',
                  )}
                />
              </CollapsibleTrigger>

              {detailsOpen && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleCopy}
                >
                  {copied ? (
                    <>
                      <Check data-icon="inline-start" />
                      הועתק
                    </>
                  ) : (
                    <>
                      <Copy data-icon="inline-start" />
                      העתקה
                    </>
                  )}
                </Button>
              )}
            </div>

            <CollapsibleContent>
              <pre
                dir="ltr"
                className="mt-2 max-h-48 overflow-auto rounded-lg border bg-muted/40 p-3 text-left font-mono text-xs whitespace-pre-wrap text-muted-foreground"
              >
                {details}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={handleReload}>
            <RotateCw data-icon="inline-start" />
            טעינה מחדש
          </Button>
          <Button type="button" variant="outline" onClick={handleGoHome}>
            <Home data-icon="inline-start" />
            חזרה לדף הבית
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}

interface AppErrorBoundaryProps {
  children: ReactNode
}

interface AppErrorBoundaryState {
  error: Error | null
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack)
  }

  private handleReset = () => {
    this.setState({ error: null })
  }

  render() {
    if (this.state.error) {
      return (
        <AppErrorFallback
          error={this.state.error}
          onReset={this.handleReset}
        />
      )
    }
    return this.props.children
  }
}
