import { memo, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Brain,
  Check,
  ChevronLeft,
  Database,
  Loader2,
  X,
} from 'lucide-react'
import { CodeBlock, CodeBlockContent } from '~/components/ui/code-block'
import { cn } from '~/lib/utils'
import type { AssistantTurnPartDto } from '@famfin/backend'

export type ActivityPart = Extract<
  AssistantTurnPartDto,
  { kind: 'tool' | 'reasoning' }
>

function formatElapsedSeconds(elapsedMs: number) {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000))
  if (totalSeconds < 60) return `${totalSeconds} שנ׳`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

/**
 * Ticks elapsed time directly into a DOM node via ref (T3 Code `tickTextContent`
 * pattern) so live timers cause zero React re-renders.
 */
export function ElapsedTimer({
  startedAt,
  active,
  className,
}: {
  startedAt: number
  active: boolean
  className?: string
}) {
  const spanRef = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const el = spanRef.current
    if (!el) return
    const update = () => {
      const elapsed = Date.now() - startedAt
      el.textContent = elapsed >= 1000 ? formatElapsedSeconds(elapsed) : ''
    }
    update()
    if (!active) return
    const id = window.setInterval(update, 1000)
    return () => window.clearInterval(id)
  }, [startedAt, active])

  return (
    <span
      ref={spanRef}
      className={cn(
        'shrink-0 text-xs text-muted-foreground/70 tabular-nums',
        className,
      )}
    />
  )
}

export function extractReasoningHeadline(text: string) {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length === 0) return undefined
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = /^\*\*(.+?)\*\*$/.exec(lines[i])
    if (match?.[1]) return match[1].trim()
  }
  const first = lines[0].replace(/^\*\*|\*\*$/g, '').trim()
  return first.length > 72 ? `${first.slice(0, 72)}…` : first
}

function WorkLogEntryRow({
  entry,
  toolLabels,
}: {
  entry: ActivityPart
  toolLabels: Record<string, string>
}) {
  const [expanded, setExpanded] = useState(false)

  if (entry.kind === 'reasoning') {
    const headline = extractReasoningHeadline(entry.text)
    const isRunning = !entry.done
    const hasBody = entry.text.trim().length > 0
    const title = isRunning ? (headline ?? 'חושב…') : (headline ?? 'חשיבה')

    return (
      <div className="min-w-0">
        <button
          type="button"
          disabled={!hasBody}
          onClick={() => hasBody && setExpanded((prev) => !prev)}
          className={cn(
            'group flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md px-0.5 text-start text-xs leading-relaxed text-muted-foreground transition-colors',
            hasBody && 'cursor-pointer hover:text-foreground',
          )}
        >
          <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
            <Brain className="size-3.5" />
          </span>
          <span
            className={cn('min-w-0 flex-1 truncate', isRunning && 'shimmer')}
          >
            {title}
          </span>
          {hasBody && (
            <ChevronLeft
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground/60 transition-transform',
                expanded && '-rotate-90',
              )}
            />
          )}
        </button>
        {expanded && hasBody && (
          <div className="ms-5.5 mt-1 mb-1.5 border-s border-border/70 ps-3 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground/90 select-text">
            {entry.text}
          </div>
        )}
      </div>
    )
  }

  const label = toolLabels[entry.toolName] ?? entry.toolName
  const isRunning = entry.status === 'running'
  const isError = entry.status === 'error'
  const detail = entry.error ?? entry.outputSummary ?? entry.argsSummary
  const canExpand = Boolean(detail) && !isRunning

  return (
    <div className="min-w-0">
      <button
        type="button"
        disabled={!canExpand}
        onClick={() => canExpand && setExpanded((prev) => !prev)}
        className={cn(
          'group flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md px-0.5 text-start text-xs leading-relaxed transition-colors',
          isError
            ? 'text-destructive'
            : 'text-muted-foreground',
          canExpand && 'cursor-pointer hover:text-foreground',
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          {isRunning ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          ) : isError ? (
            <X className="size-3.5 text-destructive" />
          ) : (
            <Check className="size-3.5 text-muted-foreground/70" />
          )}
        </span>
        <span className={cn('min-w-0 flex-1 truncate', isRunning && 'shimmer')}>
          {label}
        </span>
        {isRunning && (
          <span className="shrink-0 text-[11px] text-muted-foreground/70">
            שולף…
          </span>
        )}
        {canExpand && (
          <ChevronLeft
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground/60 transition-transform',
              expanded && '-rotate-90',
            )}
          />
        )}
      </button>

      {expanded && detail && (
        <div className="ms-5.5 mt-1 mb-1.5">
          <CodeBlock
            size="sm"
            variant={isError ? 'destructive' : undefined}
          >
            <CodeBlockContent wrap className="max-h-56" dir="ltr">
              {detail}
            </CodeBlockContent>
          </CodeBlock>
        </div>
      )}
    </div>
  )
}

/**
 * T3-Code-inspired compact work log group:
 * - While live: shows a single calm active row (current tool or latest reasoning
 *   headline) with a zero-rerender live elapsed timer, clickable to expand all steps.
 * - When done: collapses into a single summary row (e.g. "נבדקו 3 מקורות"),
 *   clickable to inspect every tool call and reasoning trace.
 */
export const WorkLogGroup = memo(function WorkLogGroup({
  activities,
  isLive,
  startedAt,
  toolLabels,
}: {
  activities: Array<ActivityPart>
  isLive: boolean
  startedAt?: number
  toolLabels: Record<string, string>
}) {
  const [expanded, setExpanded] = useState(false)

  const tools = activities.filter(
    (p): p is Extract<ActivityPart, { kind: 'tool' }> => p.kind === 'tool',
  )
  const reasonings = activities.filter(
    (p): p is Extract<ActivityPart, { kind: 'reasoning' }> =>
      p.kind === 'reasoning',
  )
  const runningTool = [...tools].reverse().find((t) => t.status === 'running')
  const runningReasoning = [...reasonings].reverse().find((r) => !r.done)
  const hasError = tools.some((t) => t.status === 'error')
  const hasRunning = Boolean(runningTool || runningReasoning)
  const active = isLive || hasRunning

  // Choose the most informative single-line summary label
  let summaryLabel: string
  if (active) {
    if (runningTool) {
      summaryLabel = toolLabels[runningTool.toolName] ?? runningTool.toolName
    } else if (runningReasoning) {
      summaryLabel =
        extractReasoningHeadline(runningReasoning.text) ?? 'חושב…'
    } else {
      const lastTool = tools[tools.length - 1]
      summaryLabel = lastTool
        ? (toolLabels[lastTool.toolName] ?? lastTool.toolName)
        : 'מנתח…'
    }
  } else if (hasError) {
    summaryLabel = 'חלק מהבדיקות נכשלו'
  } else if (tools.length > 0) {
    summaryLabel =
      tools.length === 1
        ? (toolLabels[tools[0].toolName] ?? tools[0].toolName)
        : `נבדקו ${tools.length} מקורות נתונים`
  } else {
    const lastReasoning = reasonings[reasonings.length - 1]
    summaryLabel =
      (lastReasoning && extractReasoningHeadline(lastReasoning.text)) ??
      'שלבי חשיבה'
  }

  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className={cn(
          'group/worklog flex min-h-6 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-0.5 py-0.5 text-start text-xs leading-relaxed transition-colors select-none',
          hasError && !active
            ? 'text-destructive hover:text-destructive'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          {active ? (
            runningTool ? (
              <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            ) : (
              <Brain className="size-3.5 text-muted-foreground" />
            )
          ) : hasError ? (
            <AlertCircle className="size-3.5 text-destructive" />
          ) : tools.length > 0 ? (
            <Database className="size-3.5 text-muted-foreground/80" />
          ) : (
            <Brain className="size-3.5 text-muted-foreground/80" />
          )}
        </span>

        <span className={cn('min-w-0 truncate', active && 'shimmer')}>
          {summaryLabel}
        </span>

        {active && startedAt ? (
          <ElapsedTimer startedAt={startedAt} active />
        ) : null}

        <ChevronLeft
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover/worklog:text-muted-foreground',
            expanded && '-rotate-90',
          )}
        />
      </button>

      {expanded && (
        <div className="mt-1 ms-2 flex min-w-0 flex-col gap-0.5 border-s border-border/60 ps-3 pb-1">
          {activities.map((entry) => (
            <WorkLogEntryRow
              key={entry.itemId}
              entry={entry}
              toolLabels={toolLabels}
            />
          ))}
        </div>
      )}
    </div>
  )
})

/**
 * Shown at the bottom of a streaming turn when the agent is working
 * (before the first part arrives, or between completed tools and the answer).
 */
export function LiveThinkingRow({
  label,
  startedAt,
}: {
  label: string
  startedAt?: number
}) {
  return (
    <div className="flex min-h-6 items-center gap-1.5 px-0.5 py-0.5 text-xs text-muted-foreground select-none">
      <span className="flex size-4 shrink-0 items-center justify-center">
        <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
      </span>
      <span className="shimmer truncate">{label}</span>
      {startedAt ? <ElapsedTimer startedAt={startedAt} active /> : null}
    </div>
  )
}
