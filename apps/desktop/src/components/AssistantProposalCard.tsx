import { memo, useMemo, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react'
import { getProposalRenderer } from '~/components/proposals/proposalRenderers'
import { Alert, AlertDescription } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardAction,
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
import { Spinner } from '~/components/ui/spinner'
import { cn } from '~/lib/utils'
import type { AssistantProposal, ProposalResolution } from '@famfin/shared'
import type { SyncItemRunState } from '~/lib/proposalExecutor'

export interface AssistantProposalCardProps {
  proposal: AssistantProposal
  resolution?: ProposalResolution
  onApprove: (
    proposal: AssistantProposal,
    selectedKeys: Array<string> | undefined,
    onSyncItemState?: (
      targetId: string,
      state: SyncItemRunState,
      detail?: string,
    ) => void,
  ) => Promise<void>
  onDismiss: (proposal: AssistantProposal) => Promise<void>
  onUndo: (
    proposal: AssistantProposal,
    resolution: ProposalResolution,
  ) => Promise<void>
}

export const AssistantProposalCard = memo(function AssistantProposalCard({
  proposal,
  resolution,
  onApprove,
  onDismiss,
  onUndo,
}: AssistantProposalCardProps) {
  const renderer = getProposalRenderer(proposal)
  const allSelectableKeys = useMemo(
    () => renderer.getSelectableKeys?.(proposal) ?? [],
    [renderer, proposal],
  )
  const hasSelection = allSelectableKeys.length > 0

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(allSelectableKeys),
  )
  const [busyAction, setBusyAction] = useState<
    'apply' | 'dismiss' | 'undo' | null
  >(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [syncStates, setSyncStates] = useState<
    Record<string, { state: SyncItemRunState; detail?: string }>
  >({})

  const isResolved =
    Boolean(resolution) && resolution?.status !== 'failed'
  const [detailsOpen, setDetailsOpen] = useState(() => !isResolved)

  const effectiveSelectedKeys = useMemo<ReadonlySet<string>>(() => {
    if (!hasSelection) return new Set<string>()
    const resolvedKeys =
      resolution?.selectedKeys ?? resolution?.appliedTransactionIds
    if (isResolved && resolvedKeys) {
      return new Set(resolvedKeys)
    }
    return selectedKeys
  }, [hasSelection, isResolved, resolution, selectedKeys])

  const isBusy = busyAction !== null

  function handleToggleKey(key: string, checked: boolean) {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }

  function handleToggleAll() {
    if (selectedKeys.size === allSelectableKeys.length) {
      setSelectedKeys(new Set())
    } else {
      setSelectedKeys(new Set(allSelectableKeys))
    }
  }

  async function handleApprove() {
    if (isBusy) return
    if (hasSelection && effectiveSelectedKeys.size === 0) return
    setErrorMessage(null)
    setBusyAction('apply')
    if (proposal.action === 'run_data_sync') {
      setSyncStates({})
    }
    try {
      await onApprove(
        proposal,
        hasSelection ? Array.from(effectiveSelectedKeys) : undefined,
        proposal.action === 'run_data_sync'
          ? (targetId, state, detail) => {
              setSyncStates((prev) => ({
                ...prev,
                [targetId]: { state, detail },
              }))
            }
          : undefined,
      )
      setDetailsOpen(false)
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'שגיאה בביצוע הפעולה',
      )
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDismiss() {
    if (isBusy) return
    setErrorMessage(null)
    setBusyAction('dismiss')
    try {
      await onDismiss(proposal)
      setDetailsOpen(false)
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'שגיאה בדחיית ההצעה',
      )
    } finally {
      setBusyAction(null)
    }
  }

  async function handleUndo() {
    if (!resolution || isBusy) return
    setErrorMessage(null)
    setBusyAction('undo')
    try {
      await onUndo(proposal, resolution)
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'שגיאה בביטול הפעולה',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const canUndo =
    resolution?.status === 'applied' &&
    Boolean(
      resolution.undoSnapshot ||
        (resolution.previousStates && resolution.previousStates.length > 0),
    )

  const subtitle = renderer.renderSubtitle?.(proposal, effectiveSelectedKeys)
  const body = renderer.renderBody({
    proposal,
    selectedKeys: effectiveSelectedKeys,
    isResolved,
    isBusy,
    onToggleKey: handleToggleKey,
    onToggleAll: handleToggleAll,
    syncStates: proposal.action === 'run_data_sync' ? syncStates : undefined,
  })

  return (
    <Card size="sm" className="my-1">
      <CardHeader className="border-b">
        <CardTitle>{proposal.reason}</CardTitle>
        {subtitle && (
          <CardDescription className="text-xs">{subtitle}</CardDescription>
        )}
        <CardAction>
          {(!resolution || resolution.status === 'failed') && (
            <Badge
              variant={
                resolution?.status === 'failed' ? 'destructive' : 'warning'
              }
            >
              {resolution?.status === 'failed' ? 'נכשל' : 'ממתין לאישור'}
            </Badge>
          )}
          {resolution?.status === 'applied' && (
            <Badge variant="teal">
              <Check data-icon="inline-start" />
              בוצע
            </Badge>
          )}
          {resolution?.status === 'dismissed' && (
            <Badge variant="secondary">נדחה</Badge>
          )}
          {resolution?.status === 'reverted' && (
            <Badge variant="outline">בוטל</Badge>
          )}
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        {proposal.warnings && proposal.warnings.length > 0 && (
          <Alert>
            <AlertCircle />
            <AlertDescription className="text-xs">
              {proposal.warnings.join(' ')}
            </AlertDescription>
          </Alert>
        )}

        {(errorMessage ||
          (resolution?.status === 'failed' && resolution.resultSummary)) && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription className="text-xs">
              {errorMessage ?? resolution?.resultSummary}
            </AlertDescription>
          </Alert>
        )}

        {isResolved ? (
          <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
            <CollapsibleTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="w-full justify-between text-muted-foreground"
                />
              }
            >
              <span>{detailsOpen ? 'הסתר פירוט' : 'הצג פירוט'}</span>
              <ChevronDown
                data-icon="inline-end"
                className={cn(
                  'transition-transform',
                  detailsOpen && 'rotate-180',
                )}
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">{body}</CollapsibleContent>
          </Collapsible>
        ) : (
          body
        )}
      </CardContent>

      <CardFooter className="justify-between gap-2">
        {!resolution || resolution.status === 'failed' ? (
          <>
            <Button
              type="button"
              size="sm"
              variant={renderer.approveVariant ?? 'default'}
              disabled={
                (hasSelection && effectiveSelectedKeys.size === 0) || isBusy
              }
              onClick={() => void handleApprove()}
            >
              {busyAction === 'apply' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : resolution?.status === 'failed' ? (
                <RotateCcw data-icon="inline-start" />
              ) : (
                <Check data-icon="inline-start" />
              )}
              {resolution?.status === 'failed'
                ? 'נסה שוב'
                : renderer.approveLabel(proposal, effectiveSelectedKeys)}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleDismiss()}
            >
              {busyAction === 'dismiss' ? (
                <Spinner data-icon="inline-start" aria-hidden />
              ) : (
                <X data-icon="inline-start" />
              )}
              דחייה
            </Button>
          </>
        ) : resolution.status === 'applied' ? (
          <>
            <span className="text-xs text-muted-foreground">
              {resolution.resultSummary ?? 'השינויים נשמרו בהצלחה.'}
            </span>
            {canUndo && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={isBusy}
                onClick={() => void handleUndo()}
              >
                {busyAction === 'undo' ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <Undo2 data-icon="inline-start" />
                )}
                ביטול פעולה
              </Button>
            )}
          </>
        ) : resolution.status === 'dismissed' ? (
          <span className="text-xs text-muted-foreground">
            ההצעה נדחתה — לא בוצעו שינויים.
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">
            {resolution.resultSummary ?? 'השינויים בוטלו ושוחזרו למצב הקודם.'}
          </span>
        )}
      </CardFooter>
    </Card>
  )
})
