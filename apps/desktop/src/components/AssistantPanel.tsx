import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  Copy,
  Database,
  History,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { AssistantComposer } from '~/components/AssistantComposer'
import { AssistantMarkdown } from '~/components/AssistantMarkdown'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Bubble, BubbleContent } from '~/components/ui/bubble'
import { Button } from '~/components/ui/button'
import { CodeBlock, CodeBlockContent } from '~/components/ui/code-block'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import {
  Message,
  MessageContent,
  MessageFooter,
} from '~/components/ui/message'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '~/components/ui/message-scroller'
import { Spinner } from '~/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '~/components/ui/trace'
import {
  loadAssistantPreferences,
  resolveDefaultEffort,
  resolveDefaultModelId,
  subscribeAssistantPreferences,
} from '~/lib/assistantPrefs'
import {
  useAppendAssistantTurn,
  useAssistantThread,
  useAssistantThreads,
  useDeleteAssistantThread,
  useFinalizeAssistantMessage,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { AssistantTurnPartDto } from '@famfin/backend'
import type {
  AssistantEffort,
  AssistantStatus,
  AssistantStreamEvent,
  AssistantViewContext,
} from '../../electron/ipc.ts'

type ActivityPart = Extract<
  AssistantTurnPartDto,
  { kind: 'tool' | 'reasoning' }
>
type MessagePart = Extract<AssistantTurnPartDto, { kind: 'message' }>

interface ChatTurn {
  id: string
  role: 'user' | 'assistant'
  text: string
  parts: Array<AssistantTurnPartDto>
  createdAt: number
  durationMs?: number
  status: 'streaming' | 'done' | 'error' | 'aborted'
  error?: string
}

interface LiveOverlay {
  threadId: string
  messageId: string
  parts: Array<AssistantTurnPartDto>
  status: 'streaming' | 'done' | 'error' | 'aborted'
  error?: string
  durationMs?: number
}

const PANEL_WIDTH_STORAGE_KEY = 'famfin.assistant.panelWidth.v1'
const DEFAULT_PANEL_WIDTH = 460
const MIN_PANEL_WIDTH = 360
const MAX_PANEL_WIDTH = 720

const TOOL_LABELS: Record<string, string> = {
  get_household_overview: 'סקירת שווי נקי ויתרות',
  get_monthly_cashflow: 'תזרים חודשי (4 שכבות)',
  list_accounts: 'חשבונות וכרטיסים',
  list_earmarks: 'מעטפות בעו״ש',
  get_investments_and_equity: 'השקעות ומניות עובדים',
  get_pension_overview: 'פנסיה, השתלמות וגמל',
  search_transactions: 'חיפוש תנועות',
}

function loadPanelWidth() {
  try {
    const raw = Number(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY))
    if (
      Number.isFinite(raw) &&
      raw >= MIN_PANEL_WIDTH &&
      raw <= MAX_PANEL_WIDTH
    ) {
      return raw
    }
  } catch {
    // ignore
  }
  return DEFAULT_PANEL_WIDTH
}

function formatDuration(ms?: number) {
  if (!ms || ms < 100) return undefined
  return `${(ms / 1000).toFixed(1)} שנ׳`
}

function getStarterPrompts(pathname: string) {
  if (pathname.startsWith('/cashflow')) {
    return [
      'איך נראה התזרים החודשי שלי מול היעדים והממוצע?',
      'אילו קטגוריות חרגו החודש ומה היו ההוצאות החד-פעמיות?',
      'מה מצב המעטפות בעו״ש וכמה כסף פנוי באמת נשאר?',
    ]
  }
  if (pathname.startsWith('/investments') || pathname.startsWith('/equity')) {
    return [
      'מה החשיפה שלנו לדולר ולמניות עובדים שהבשילו?',
      'סכם לי את התיק ב-IBKR ואת לוח ההבשלה הקרוב.',
    ]
  }
  if (pathname.startsWith('/pension')) {
    return ['מה חלוקת הפנסיה, קרן ההשתלמות והגמל לפי נזילות ודמי ניהול?']
  }
  return [
    'מה השווי הנקי שלנו היום ומתי עודכן כל מקור?',
    'איך נראה התזרים החודשי הנוכחי שלנו?',
    'איפה הוצאנו הכי הרבה ב-30 הימים האחרונים?',
    'מה מצב הפנסיה, ההשתלמות והמניות שהבשילו?',
  ]
}

function extractFinalText(parts: Array<AssistantTurnPartDto>, fallback = '') {
  const msgParts = parts.filter(
    (p): p is MessagePart => p.kind === 'message' && Boolean(p.text.trim()),
  )
  const finalAnswers = msgParts.filter((p) => p.phase !== 'commentary')
  if (finalAnswers.length > 0) {
    return finalAnswers.map((p) => p.text).join('\n\n')
  }
  if (msgParts.length > 0) {
    return msgParts.map((p) => p.text).join('\n\n')
  }
  return fallback
}

function ToolTraceRow({
  tool,
}: {
  tool: Extract<ActivityPart, { kind: 'tool' }>
}) {
  const label = TOOL_LABELS[tool.toolName] ?? tool.toolName
  const lineStatus =
    tool.status === 'running'
      ? 'running'
      : tool.status === 'error'
        ? 'error'
        : undefined
  const statusText =
    tool.status === 'running'
      ? 'שולף…'
      : tool.status === 'error'
        ? 'שגיאה'
        : undefined

  const line = (
    <TraceLine status={lineStatus}>
      <TraceIcon>
        <Database />
      </TraceIcon>
      <TraceTitle>{label}</TraceTitle>
      {statusText && <TraceDescription>{statusText}</TraceDescription>}
    </TraceLine>
  )

  const detail = tool.error ?? tool.outputSummary ?? tool.argsSummary
  if (!detail || tool.status === 'running') {
    return line
  }

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock
          size="sm"
          variant={tool.status === 'error' ? 'destructive' : undefined}
        >
          <CodeBlockContent wrap className="max-h-56" dir="ltr">
            {detail}
          </CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function ActivityRun({
  activities,
  isStreaming,
}: {
  activities: Array<ActivityPart>
  isStreaming: boolean
}) {
  const hasRunning = activities.some(
    (a) =>
      (a.kind === 'tool' && a.status === 'running') ||
      (a.kind === 'reasoning' && !a.done),
  )
  const hasError = activities.some(
    (a) => a.kind === 'tool' && a.status === 'error',
  )
  const toolCount = activities.filter((a) => a.kind === 'tool').length

  const innerTrace = (
    <Trace>
      {activities.map((act) =>
        act.kind === 'reasoning' ? (
          <TraceCollapsible key={act.itemId}>
            <TraceCollapsibleTrigger>
              <TraceLine status={!act.done ? 'running' : undefined}>
                <TraceIcon>
                  <Brain />
                </TraceIcon>
                <TraceTitle>{!act.done ? 'חושב…' : 'חשיבה'}</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="whitespace-pre-wrap text-xs">
              {act.text}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          <ToolTraceRow key={act.itemId} tool={act} />
        ),
      )}
    </Trace>
  )

  if (isStreaming || hasRunning || activities.length === 1) {
    return innerTrace
  }

  const label =
    toolCount > 0
      ? toolCount === 1
        ? 'נבדק מקור נתונים אחד'
        : `נבדקו ${toolCount} מקורות נתונים`
      : 'שלבי חשיבה'

  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status={hasError ? 'error' : undefined}>
            <TraceIcon>
              <Database />
            </TraceIcon>
            <TraceTitle>{label}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>{innerTrace}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

type RenderSegment =
  | { type: 'activity'; key: string; items: Array<ActivityPart> }
  | { type: 'message'; key: string; part: MessagePart }

function groupTurnParts(
  parts: Array<AssistantTurnPartDto>,
): Array<RenderSegment> {
  const segments: Array<RenderSegment> = []
  let currentActivity: Array<ActivityPart> = []

  const flushActivity = () => {
    if (currentActivity.length > 0) {
      segments.push({
        type: 'activity',
        key: `act-${currentActivity[0].itemId}`,
        items: currentActivity,
      })
      currentActivity = []
    }
  }

  for (const part of parts) {
    if (part.kind === 'message') {
      flushActivity()
      segments.push({ type: 'message', key: part.itemId, part })
    } else {
      currentActivity.push(part)
    }
  }
  flushActivity()
  return segments
}

function CopyAnswerButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  function handleCopy() {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label="העתק תשובה"
      onClick={handleCopy}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}

const ChatTurnRow = memo(function ChatTurnRow({ turn }: { turn: ChatTurn }) {
  if (turn.role === 'user') {
    return (
      <Message align="end">
        <MessageContent>
          <Bubble variant="default" align="end">
            <BubbleContent className="whitespace-pre-wrap leading-relaxed">
              {turn.text}
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    )
  }

  const segments = groupTurnParts(turn.parts)
  const isStreaming = turn.status === 'streaming'
  const hasRunningTool = turn.parts.some(
    (p) => p.kind === 'tool' && p.status === 'running',
  )
  const copyText = extractFinalText(turn.parts, turn.text)

  return (
    <Message align="start">
      <MessageContent className="gap-3">
        {segments.length > 0 ? (
          segments.map((seg) =>
            seg.type === 'activity' ? (
              <ActivityRun
                key={seg.key}
                activities={seg.items}
                isStreaming={isStreaming}
              />
            ) : seg.part.text ? (
              <div
                key={seg.key}
                className={cn(
                  'w-full min-w-0',
                  seg.part.phase === 'commentary' &&
                    'text-[13px] text-muted-foreground',
                )}
              >
                <AssistantMarkdown content={seg.part.text} />
              </div>
            ) : null,
          )
        ) : turn.text ? (
          <div className="w-full min-w-0">
            <AssistantMarkdown content={turn.text} />
          </div>
        ) : null}

        {isStreaming && !hasRunningTool && (
          <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground">
            <Spinner />
            <span className="shimmer">
              {turn.parts.length === 0 ? 'מתחיל לנתח…' : 'ממשיך לנתח…'}
            </span>
          </div>
        )}

        {turn.status === 'done' && copyText && (
          <MessageFooter className="gap-2 px-0 pt-0.5 opacity-80 transition-opacity hover:opacity-100">
            <CopyAnswerButton text={copyText} />
            {formatDuration(turn.durationMs) && (
              <span>{formatDuration(turn.durationMs)}</span>
            )}
          </MessageFooter>
        )}

        {turn.status === 'aborted' && (
          <MessageFooter className="px-0">התגובה הופסקה.</MessageFooter>
        )}

        {turn.status === 'error' && turn.error && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>שגיאה בהפעלת העוזר</AlertTitle>
            <AlertDescription>{turn.error}</AlertDescription>
          </Alert>
        )}
      </MessageContent>
    </Message>
  )
})

function applyEventToParts(
  parts: Array<AssistantTurnPartDto>,
  event: AssistantStreamEvent,
): Array<AssistantTurnPartDto> | null {
  if (event.type === 'message_delta') {
    const next = [...parts]
    const idx = next.findIndex(
      (p) => p.kind === 'message' && p.itemId === event.itemId,
    )
    if (idx >= 0) {
      const prev = next[idx] as MessagePart
      next[idx] = { ...prev, text: `${prev.text}${event.delta}` }
    } else {
      next.push({
        kind: 'message',
        itemId: event.itemId,
        text: event.delta,
        done: false,
      })
    }
    return next
  }

  if (event.type === 'message') {
    const next = [...parts]
    const idx = next.findIndex(
      (p) => p.kind === 'message' && p.itemId === event.itemId,
    )
    const part: MessagePart = {
      kind: 'message',
      itemId: event.itemId,
      text: event.text,
      phase: event.phase,
      done: event.done,
    }
    if (idx >= 0) next[idx] = part
    else next.push(part)
    return next
  }

  if (event.type === 'reasoning_delta') {
    const next = [...parts]
    const idx = next.findIndex(
      (p) => p.kind === 'reasoning' && p.itemId === event.itemId,
    )
    if (idx >= 0) {
      const prev = next[idx] as Extract<ActivityPart, { kind: 'reasoning' }>
      next[idx] = { ...prev, text: `${prev.text}${event.delta}` }
    } else {
      next.push({
        kind: 'reasoning',
        itemId: event.itemId,
        text: event.delta,
        done: false,
      })
    }
    return next
  }

  if (event.type === 'reasoning') {
    const next = [...parts]
    const idx = next.findIndex(
      (p) => p.kind === 'reasoning' && p.itemId === event.itemId,
    )
    const existingText =
      idx >= 0
        ? (next[idx] as Extract<ActivityPart, { kind: 'reasoning' }>).text
        : ''
    const text = event.text || existingText
    if (!text) return null
    const part: Extract<ActivityPart, { kind: 'reasoning' }> = {
      kind: 'reasoning',
      itemId: event.itemId,
      text,
      done: event.done,
    }
    if (idx >= 0) next[idx] = part
    else next.push(part)
    return next
  }

  if (event.type === 'tool_call') {
    const next = [...parts]
    const idx = next.findIndex(
      (p) => p.kind === 'tool' && p.itemId === event.itemId,
    )
    const part: Extract<ActivityPart, { kind: 'tool' }> = {
      kind: 'tool',
      itemId: event.itemId,
      toolName: event.toolName,
      status: event.status,
      argsSummary: event.argsSummary,
      outputSummary: event.outputSummary,
      error: event.error,
    }
    if (idx >= 0) {
      next[idx] = {
        ...(next[idx] as Extract<ActivityPart, { kind: 'tool' }>),
        ...part,
      }
    } else {
      next.push(part)
    }
    return next
  }

  return null
}

export function AssistantPanel({
  open,
  onClose,
  viewContext,
  reserveTrafficLights,
}: {
  open: boolean
  onClose: () => void
  viewContext: AssistantViewContext
  reserveTrafficLights: boolean
}) {
  const { data: threads = [] } = useAssistantThreads()
  // undefined = auto-pick latest thread once loaded; null = explicit "New Thread"
  const [selectedThreadId, setSelectedThreadId] = useState<
    string | null | undefined
  >(undefined)

  const resolvedThreadId =
    selectedThreadId === undefined
      ? (threads[0]?.id ?? null)
      : selectedThreadId

  const { data: activeThread } = useAssistantThread(resolvedThreadId)
  const appendTurnMutation = useAppendAssistantTurn()
  const finalizeMessageMutation = useFinalizeAssistantMessage()
  const deleteThreadMutation = useDeleteAssistantThread()

  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const [prefs, setPrefs] = useState(() => loadAssistantPreferences())
  const [selectedModel, setSelectedModel] = useState<string>(
    () => loadAssistantPreferences().defaultModel ?? '',
  )
  const [effort, setEffort] = useState<AssistantEffort>(() =>
    resolveDefaultEffort(loadAssistantPreferences()),
  )
  const [liveOverlay, setLiveOverlay] = useState<LiveOverlay | null>(null)
  const [panelWidth, setPanelWidth] = useState<number>(() => loadPanelWidth())
  const [isResizing, setIsResizing] = useState(false)

  const activeRunRef = useRef<{
    runId: string
    threadId: string
    startedAt: number
    providerSessionId?: string
    parts: Array<AssistantTurnPartDto>
  } | null>(null)

  const isStreaming = liveOverlay?.status === 'streaming'

  // Merge durable SQLite messages with the in-flight 60fps streaming overlay
  const messages = useMemo<Array<ChatTurn>>(() => {
    const stored = (activeThread?.messages ?? []).map<ChatTurn>((m) => {
      // If an old turn was left 'streaming' after a crash, show it as aborted unless it's our live run
      const isCurrentLive =
        liveOverlay &&
        liveOverlay.threadId === activeThread?.id &&
        liveOverlay.messageId === m.id
      if (isCurrentLive) {
        return {
          ...m,
          status: liveOverlay.status,
          parts: liveOverlay.parts,
          error: liveOverlay.error,
          durationMs: liveOverlay.durationMs,
        }
      }
      return {
        ...m,
        status: m.status === 'streaming' ? 'aborted' : m.status,
      }
    })
    return stored
  }, [activeThread, liveOverlay])

  const messagesRef = useRef<Array<ChatTurn>>(messages)
  messagesRef.current = messages

  const starterPrompts = useMemo(
    () => getStarterPrompts(viewContext.pathname),
    [viewContext.pathname],
  )

  const activeModelMeta = useMemo(() => {
    const models = status?.models ?? []
    if (selectedModel) {
      return models.find((m) => m.id === selectedModel) ?? null
    }
    return models.find((m) => m.isDefault) ?? models[0] ?? null
  }, [status?.models, selectedModel])

  // Sync preferences changed in /settings
  useEffect(() => {
    return subscribeAssistantPreferences((nextPrefs) => {
      setPrefs(nextPrefs)
      if (!activeThread) {
        setSelectedModel(
          resolveDefaultModelId(status?.models ?? [], nextPrefs),
        )
        setEffort(resolveDefaultEffort(nextPrefs))
      }
    })
  }, [activeThread, status?.models])

  // Sync model/effort when switching threads (or reset to defaults on new thread)
  useEffect(() => {
    if (activeThread) {
      if (activeThread.model) setSelectedModel(activeThread.model)
      if (activeThread.effort) setEffort(activeThread.effort)
    } else {
      setSelectedModel(resolveDefaultModelId(status?.models ?? [], prefs))
      setEffort(resolveDefaultEffort(prefs))
    }
  }, [activeThread?.id, activeThread?.model, activeThread?.effort, prefs, status?.models])

  // Preload Codex app-server status & model catalog on mount
  useEffect(() => {
    const bridge = window.famfin
    if (!bridge) return
    let active = true
    void bridge.assistantGetStatus().then((res) => {
      if (!active) return
      setStatus(res)
      setSelectedModel((prev) =>
        prev || res.models.length === 0
          ? prev
          : resolveDefaultModelId(res.models, loadAssistantPreferences()),
      )
    })
    return () => {
      active = false
    }
  }, [])

  const finalizeRun = useCallback(
    (
      finalStatus: 'done' | 'error' | 'aborted',
      opts?: { error?: string; providerSessionId?: string },
    ) => {
      const current = activeRunRef.current
      if (!current) return
      const durationMs = Date.now() - current.startedAt
      const finalParts = current.parts
      const finalText = extractFinalText(finalParts)
      const sessionId = opts?.providerSessionId ?? current.providerSessionId
      activeRunRef.current = null

      setLiveOverlay({
        threadId: current.threadId,
        messageId: current.runId,
        parts: finalParts,
        status: finalStatus,
        error: opts?.error,
        durationMs,
      })

      void finalizeMessageMutation
        .mutateAsync({
          threadId: current.threadId,
          messageId: current.runId,
          status: finalStatus,
          text: finalText,
          parts: finalParts,
          error: opts?.error,
          durationMs,
          providerSessionId: sessionId,
        })
        .finally(() => {
          setLiveOverlay((prev) =>
            prev?.messageId === current.runId ? null : prev,
          )
        })
    },
    [finalizeMessageMutation],
  )

  const handleAssistantEventRef = useRef<
    (event: AssistantStreamEvent) => void
  >(() => {})

  handleAssistantEventRef.current = (event: AssistantStreamEvent) => {
    const current = activeRunRef.current
    if (!current || event.runId !== current.runId) return

    if (event.type === 'session_started') {
      current.providerSessionId = event.sessionId
      return
    }

    if (event.type === 'turn_completed') {
      finalizeRun('done', { providerSessionId: event.sessionId })
      return
    }

    if (event.type === 'turn_aborted') {
      finalizeRun('aborted')
      return
    }

    if (event.type === 'turn_failed') {
      finalizeRun('error', { error: event.error })
      return
    }

    const updated = applyEventToParts(current.parts, event)
    if (!updated) return
    current.parts = updated
    setLiveOverlay({
      threadId: current.threadId,
      messageId: current.runId,
      parts: updated,
      status: 'streaming',
    })
  }

  useEffect(() => {
    const bridge = window.famfin
    if (!bridge) return
    return bridge.onAssistantEvent((event) => {
      handleAssistantEventRef.current(event)
    })
  }, [])

  function startResize(e: React.MouseEvent) {
    e.preventDefault()
    setIsResizing(true)
    const startX = e.clientX
    const startWidth = panelWidth

    function onMouseMove(moveEvent: MouseEvent) {
      const delta = moveEvent.clientX - startX
      const next = Math.min(
        MAX_PANEL_WIDTH,
        Math.max(MIN_PANEL_WIDTH, startWidth + delta),
      )
      setPanelWidth(next)
    }

    function onMouseUp(upEvent: MouseEvent) {
      setIsResizing(false)
      const delta = upEvent.clientX - startX
      const finalWidth = Math.min(
        MAX_PANEL_WIDTH,
        Math.max(MIN_PANEL_WIDTH, startWidth + delta),
      )
      try {
        localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(finalWidth))
      } catch {
        // ignore
      }
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  async function sendPrompt(rawText: string) {
    const prompt = rawText.trim()
    const bridge = window.famfin
    if (!prompt || !bridge || activeRunRef.current) return

    const now = Date.now()
    const runId = `run-${now}-${Math.random().toString(36).slice(2, 7)}`
    const userMessageId = `user-${runId}`
    const existingSessionId = activeThread?.providerSessionId

    const { threadId } = await appendTurnMutation.mutateAsync({
      threadId: resolvedThreadId ?? undefined,
      userMessageId,
      assistantMessageId: runId,
      prompt,
      model: activeModelMeta?.id,
      effort,
      viewContextJson: JSON.stringify(viewContext),
    })

    setSelectedThreadId(threadId)

    activeRunRef.current = {
      runId,
      threadId,
      startedAt: now,
      providerSessionId: existingSessionId,
      parts: [],
    }
    setLiveOverlay({
      threadId,
      messageId: runId,
      parts: [],
      status: 'streaming',
    })

    try {
      await bridge.assistantSendMessage({
        runId,
        sessionId: existingSessionId,
        prompt,
        viewContext,
        effort,
        model: activeModelMeta?.id,
      })
    } catch (err) {
      if (activeRunRef.current?.runId === runId) {
        const message = err instanceof Error ? err.message : String(err)
        finalizeRun('error', { error: message })
      }
    }
  }

  const sendPromptRef = useRef(sendPrompt)
  sendPromptRef.current = sendPrompt

  const handleSendFromComposer = useCallback((text: string) => {
    void sendPromptRef.current(text)
  }, [])

  const handleAbort = useCallback(() => {
    const currentRunId = activeRunRef.current?.runId
    if (!currentRunId || !window.famfin) return
    void window.famfin.assistantAbort(currentRunId)
  }, [])

  const handleRecallLastPrompt = useCallback(() => {
    const lastUser = [...messagesRef.current]
      .reverse()
      .find((m) => m.role === 'user')
    return lastUser?.text ?? null
  }, [])

  function handleNewThread() {
    if (activeRunRef.current && window.famfin) {
      void window.famfin.assistantAbort(activeRunRef.current.runId)
      finalizeRun('aborted')
    }
    setSelectedThreadId(null)
  }

  async function handleDeleteThread(id: string) {
    if (activeRunRef.current?.threadId === id && window.famfin) {
      void window.famfin.assistantAbort(activeRunRef.current.runId)
      activeRunRef.current = null
      setLiveOverlay(null)
    }
    const res = await deleteThreadMutation.mutateAsync(id)
    if (res.providerSessionId && window.famfin) {
      void window.famfin.assistantDeleteSession(res.providerSessionId)
    }
    if (resolvedThreadId === id) {
      const remaining = threads.filter((t) => t.id !== id)
      setSelectedThreadId(remaining[0]?.id ?? null)
    }
  }

  if (!open) return null

  return (
    <aside
      aria-label="עוזר FamFin"
      style={{ width: `${panelWidth}px` }}
      className={cn(
        'relative sticky top-0 flex h-svh shrink-0 flex-col border-s border-border bg-background',
        isResizing && 'select-none',
      )}
    >
      {/* Drag resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="שנה רוחב חלונית העוזר"
        onMouseDown={startResize}
        className="group absolute inset-y-0 -end-1 z-30 w-2 cursor-col-resize"
      >
        <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-primary/50" />
      </div>

      {/* Header */}
      <header
        className={cn(
          'app-drag flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-border/60 pe-3 ps-3',
          reserveTrafficLights && 'pl-[84px]',
        )}
      >
        <div className="app-no-drag flex min-w-0 items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-w-[220px] gap-1.5 px-2 font-medium"
                />
              }
            >
              <Sparkles data-icon="inline-start" className="text-primary" />
              <span className="truncate">
                {activeThread?.title ?? 'שיחה חדשה'}
              </span>
              <ChevronDown
                data-icon="inline-end"
                className="text-muted-foreground"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-1.5">
                  <History className="size-3.5" />
                  <span>שיחות אחרונות</span>
                </DropdownMenuLabel>
                {threads.length === 0 ? (
                  <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                    אין עדיין שיחות שמורות
                  </div>
                ) : (
                  threads.map((t) => (
                    <DropdownMenuItem
                      key={t.id}
                      onClick={() => setSelectedThreadId(t.id)}
                      className="flex items-center justify-between gap-2"
                    >
                      <span
                        className={cn(
                          'truncate text-xs',
                          t.id === resolvedThreadId && 'font-semibold',
                        )}
                      >
                        {t.title}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="מחק שיחה"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDeleteThread(t.id)
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={handleNewThread}>
                  <SquarePen />
                  <span>שיחה חדשה</span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="app-no-drag flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="שיחה חדשה"
                  onClick={handleNewThread}
                  disabled={!activeThread && !isStreaming}
                />
              }
            >
              <SquarePen />
            </TooltipTrigger>
            <TooltipContent side="bottom">שיחה חדשה</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="סגור עוזר"
                  onClick={onClose}
                />
              }
            >
              <X />
            </TooltipTrigger>
            <TooltipContent side="bottom">סגור (⌘J)</TooltipContent>
          </Tooltip>
        </div>
      </header>

      {/* Unavailable alert */}
      {status && !status.available && (
        <div className="p-3 pb-0">
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>Codex CLI לא זמין</AlertTitle>
            <AlertDescription>
              {status.error ??
                'לא ניתן להפעיל את Codex app-server. ודא ש-Codex CLI מותקן ומחובר.'}
            </AlertDescription>
          </Alert>
        </div>
      )}

      {/* Transcript */}
      <div className="flex min-h-0 flex-1 flex-col">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col justify-center px-5 py-6">
            <Empty className="border-none p-0">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Sparkles />
                </EmptyMedia>
                <EmptyTitle>עוזר FamFin</EmptyTitle>
                <EmptyDescription>
                  ניתוח קריאה בלבד על בסיס הנתונים המקומיים שלך, דרך שרת MCP
                  וחיבור חי ל-Codex.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="w-full">
                <div className="flex w-full flex-col gap-2">
                  {starterPrompts.map((prompt) => (
                    <Button
                      key={prompt}
                      variant="outline"
                      size="sm"
                      className="h-auto justify-start px-3 py-2.5 text-start font-normal whitespace-normal text-foreground/90"
                      disabled={status?.available === false}
                      onClick={() => void sendPrompt(prompt)}
                    >
                      {prompt}
                    </Button>
                  ))}
                </div>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <MessageScrollerProvider autoScroll>
            <MessageScroller className="flex-1">
              <MessageScrollerViewport className="px-4 py-4">
                <MessageScrollerContent className="gap-5">
                  {messages.map((turn) => (
                    <MessageScrollerItem
                      key={turn.id}
                      messageId={turn.id}
                      scrollAnchor={turn.role === 'user'}
                    >
                      <ChatTurnRow turn={turn} />
                    </MessageScrollerItem>
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>

      {/* Isolated memoized Composer */}
      <AssistantComposer
        viewContext={viewContext}
        status={status}
        activeModelMeta={activeModelMeta}
        effort={effort}
        isStreaming={isStreaming}
        focusKey={`${open}-${resolvedThreadId ?? 'new'}`}
        onSelectModel={setSelectedModel}
        onSelectEffort={setEffort}
        onSend={handleSendFromComposer}
        onAbort={handleAbort}
        onRecallLastPrompt={handleRecallLastPrompt}
      />
    </aside>
  )
}
