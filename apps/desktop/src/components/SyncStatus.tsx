import { useState } from 'react'
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  RotateCcw,
  X,
} from 'lucide-react'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '~/components/ui/alert'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from '~/components/ui/item'
import { Progress } from '~/components/ui/progress'
import { Spinner } from '~/components/ui/spinner'
import { useSyncActivity } from '~/lib/SyncActivityContext'
import {
  formatCount,
  formatIsoDate,
  getProviderDisplayName,
  getStageHint,
  getStageLabel,
  getStageProgress,
  getSyncResultHeadline,
  getSyncResultNote,
} from '~/lib/format'
import { cn } from '~/lib/utils'
import type { SyncOutcome } from '~/lib/SyncActivityContext'

/**
 * One calm surface for the sync in flight, its receipt, or its failure.
 * Raw collector messages never appear here — only mapped Hebrew stages.
 */
export function SyncStatus() {
  const { active, outcome, dismissOutcome, triggerSync, isRunning } =
    useSyncActivity()

  if (active) {
    const fixture = active.mode === 'fixture'
    const name = getProviderDisplayName(active.provider)
    const stageLabel = active.stage
      ? getStageLabel(active.stage, { fixture })
      : 'מתחיל…'
    const hint = active.stage ? getStageHint(active.stage) : undefined
    const awaitingUser = active.stage === 'waiting_for_sms'

    return (
      <Card size="sm" aria-live="polite">
        <Item size="sm" className="py-0">
          <ItemMedia variant="icon" className="text-primary">
            <Spinner aria-hidden />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>
              {fixture ? `בדיקת דמה · ${name}` : `מסנכרן את ${name}`}
            </ItemTitle>
            <ItemDescription className={cn(awaitingUser && 'text-foreground')}>
              {stageLabel}
              {hint ? ` · ${hint}` : ''}
            </ItemDescription>
          </ItemContent>
          <ItemFooter>
            <Progress
              value={getStageProgress(active.stage)}
              aria-label="התקדמות הסנכרון"
              className="w-full"
            />
          </ItemFooter>
        </Item>
      </Card>
    )
  }

  if (!outcome) return null

  if (outcome.kind === 'error') {
    return (
      <SyncFailure
        outcome={outcome}
        disabled={isRunning}
        onRetry={() =>
          triggerSync({
            provider: outcome.provider,
            mode: outcome.mode,
            dryRun: outcome.mode === 'fixture' ? true : undefined,
          })
        }
        onDismiss={dismissOutcome}
      />
    )
  }

  const { result } = outcome
  const isDryRun = result.status === 'dry-run'
  const facts = [
    `${formatCount(result.accountCount)} חשבונות`,
    `${formatCount(result.transactionCount)} תנועות`,
    result.futureDebitCount > 0
      ? `${formatCount(result.futureDebitCount)} חיובים עתידיים`
      : null,
    `מ־${formatIsoDate(result.startDate)} ועד היום`,
  ].filter(Boolean)

  return (
    <Card size="sm" role="status">
      <Item size="sm" className="py-0">
        <ItemMedia variant="icon" className="text-chart-4">
          {isDryRun ? <FlaskConical aria-hidden /> : <CircleCheck aria-hidden />}
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{getSyncResultHeadline(result)}</ItemTitle>
          <ItemDescription>
            {facts.join(' · ')}. {getSyncResultNote(result)}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="סגירה"
            onClick={dismissOutcome}
          >
            <X />
          </Button>
        </ItemActions>
      </Item>
    </Card>
  )
}

function SyncFailure({
  outcome,
  disabled,
  onRetry,
  onDismiss,
}: {
  outcome: Extract<SyncOutcome, { kind: 'error' }>
  disabled: boolean
  onRetry: () => void
  onDismiss: () => void
}) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const name = getProviderDisplayName(outcome.provider)

  return (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertTitle>הסנכרון של {name} לא הושלם</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <span>
          בדקו את פרטי ההתחברות ונסו שוב. אם נפתח חלון של הבנק, ודאו שהשלמתם
          בו את ההזדהות.
        </span>
        <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
          <CollapsibleTrigger
            render={
              <Button
                variant="link"
                size="xs"
                className="h-auto px-0 text-muted-foreground"
              />
            }
          >
            פרטים טכניים
            <ChevronDown
              data-icon="inline-end"
              className={cn(detailsOpen && 'rotate-180')}
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p
              dir="auto"
              className="mt-1 rounded-md bg-muted px-2 py-1.5 font-mono text-xs break-words text-muted-foreground"
            >
              {outcome.message}
            </p>
          </CollapsibleContent>
        </Collapsible>
      </AlertDescription>
      <AlertAction className="flex items-center gap-1">
        <Button size="xs" variant="outline" disabled={disabled} onClick={onRetry}>
          <RotateCcw data-icon="inline-start" />
          ניסיון נוסף
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="סגירה"
          onClick={onDismiss}
        >
          <X />
        </Button>
      </AlertAction>
    </Alert>
  )
}
