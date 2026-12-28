import { useSidebar } from '~/components/ui/sidebar'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  Copy,
  Database,
  History,
  LogIn,
  RefreshCw,
  Sparkles,
  SquarePen,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { AssistantComposer } from '~/components/AssistantComposer'
import { AssistantMarkdown } from '~/components/AssistantMarkdown'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Bubble, BubbleContent } from '~/components/ui/bubble'
import { Button } from '~/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '~/components/ui/card'
import { CodeBlock, CodeBlockContent } from '~/components/ui/code-block'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import { Message, MessageContent, MessageFooter } from '~/components/ui/message'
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
  getActiveProviderModels,
  loadAssistantPreferences,
  resolveActiveProvider,
  resolveDefaultEffort,
  resolveDefaultModelId,
  saveAssistantPreferences,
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
  AgentProvider,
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
  get_monthly_cashflow: 'תזרים חודשי',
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
  switch (pathname) {
    case '/cashflow':
      return ['איפה חרגנו מהיעד?', 'כמה שמור במעטפות?']
    case '/transactions':
      return ['איפה הוצאנו הכי הרבה החודש?', 'אילו הוצאות חזרו החודש?']
    case '/accounts':
      return ['מה היתרה אחרי חיובי האשראי?', 'מתי עודכן כל חשבון?']
    case '/investments':
      return ['מהן ההחזקות הגדולות בתיק?', 'כמה מזומן יש בכל מטבע?']
    case '/equity':
      return ['מה יבשיל בקרוב?', 'אילו מניות עדיין חסומות?']
    case '/pension':
      return ['אילו קרנות נזילות?', 'כמה אנחנו משלמים בדמי ניהול?']
    default:
      return ['כמה נשאר להוציא החודש?', 'מתי עודכן כל מקור?']
  }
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
  const tools = activities.filter((part) => part.kind === 'tool')
  const activeTool = tools.find((tool) => tool.status === 'running')
  const hasError = tools.some((tool) => tool.status === 'error')
  const activeLabel = activeTool && TOOL_LABELS[activeTool.toolName]
  const label = isStreaming
    ? (activeLabel ?? 'מנתח…')
    : hasError
      ? 'חלק מהבדיקות נכשלו'
      : 'פרטי הבדיקה'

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

  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine
            status={isStreaming ? 'running' : hasError ? 'error' : undefined}
          >
            <TraceIcon>
              {isStreaming ? (
                <Spinner />
              ) : hasError ? (
                <AlertCircle />
              ) : (
                <Database />
              )}
            </TraceIcon>
            <TraceTitle>{label}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>{innerTrace}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

function SetupProviderRow({
  provider,
  title,
  subtitle,
  isInstalled,
  isBusy,
  onRunLogin,
  onOpenInstallTerminal,
}: {
  provider: AgentProvider
  title: string
  subtitle: string
  isInstalled: boolean
  isBusy: boolean
  onRunLogin: (provider: AgentProvider) => void
  onOpenInstallTerminal: (provider: AgentProvider) => void
}) {
  const [copied, setCopied] = useState(false)
  const command = isInstalled
    ? provider === 'claude'
      ? 'claude login'
      : 'codex login'
    : provider === 'claude'
      ? 'npm install -g @anthropic-ai/claude-code && claude login'
      : 'npm install -g @openai/codex && codex login'

  function handleCopy() {
    void navigator.clipboard.writeText(command).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/25 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-foreground">
              <bdi dir="ltr">{title}</bdi>
            </span>
            <Badge
              variant="outline"
              className={cn(
                'px-1.5 py-0 text-[10px] font-normal',
                isInstalled
                  ? 'border-amber-500/40 text-amber-700 dark:text-amber-400'
                  : 'text-muted-foreground',
              )}
            >
              {isInstalled ? 'דרושה התחברות' : 'לא מותקן'}
            </Badge>
          </div>
          <span className="text-[11px] text-muted-foreground">{subtitle}</span>
        </div>

        {isInstalled ? (
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={isBusy}
            onClick={() => onRunLogin(provider)}
          >
            {isBusy ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <LogIn data-icon="inline-start" />
            )}
            התחברות
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isBusy}
            onClick={() => onOpenInstallTerminal(provider)}
          >
            {isBusy ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <Terminal data-icon="inline-start" />
            )}
            התקנה בטרמינל
          </Button>
        )}
      </div>

      <div className="flex items-center gap-1.5 rounded-md border border-border/60 bg-background px-2.5 py-1.5">
        <code
          dir="ltr"
          className="min-w-0 flex-1 overflow-x-auto font-mono text-[11px] text-foreground/90 whitespace-nowrap"
        >
          {command}
        </code>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`העתק פקודה עבור ${title}`}
          onClick={handleCopy}
        >
          {copied ? <Check className="text-emerald-600" /> : <Copy />}
        </Button>
      </div>
    </div>
  )
}

function AssistantSetupCard({
  status,
  isRechecking,
  busyProvider,
  onRecheck,
  onRunLogin,
  onOpenInstallTerminal,
  compact = false,
}: {
  status: AssistantStatus | null
  isRechecking: boolean
  busyProvider: AgentProvider | null
  onRecheck: () => void
  onRunLogin: (provider: AgentProvider) => void
  onOpenInstallTerminal: (provider: AgentProvider) => void
  compact?: boolean
}) {
  const claudeInstalled = Boolean(
    status?.providers.claude.binaryPath ?? status?.providers.claude.cliPath,
  )
  const codexInstalled = Boolean(
    status?.providers.codex.binaryPath ?? status?.providers.codex.cliPath,
  )

  return (
    <Card className={cn('border-border/80 bg-card shadow-none', compact && 'text-xs')}>
      <CardHeader className={cn('gap-1.5', compact ? 'p-3.5 pb-2' : 'p-4 pb-3')}>
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Terminal className="size-4 text-primary" aria-hidden />
          <span>חיבור העוזר המקומי</span>
        </CardTitle>
        <CardDescription className="text-xs leading-relaxed">
          העוזר של FamFin עובד ישירות על בסיס המנוי המקומי שלכם ל־
          <bdi dir="ltr">Claude Code</bdi> או ל־<bdi dir="ltr">Codex</bdi> —
          ללא צורך במפתחות API נוספים, ובגישה מקומית לקריאה בלבד.
        </CardDescription>
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-2.5', compact ? 'p-3.5 pt-0' : 'p-4 pt-0')}>
        <SetupProviderRow
          provider="claude"
          title="Claude Code"
          subtitle="מנוי Claude Pro / Max"
          isInstalled={claudeInstalled}
          isBusy={busyProvider === 'claude'}
          onRunLogin={onRunLogin}
          onOpenInstallTerminal={onOpenInstallTerminal}
        />
        <SetupProviderRow
          provider="codex"
          title="Codex"
          subtitle="מנוי ChatGPT Plus / Pro"
          isInstalled={codexInstalled}
          isBusy={busyProvider === 'codex'}
          onRunLogin={onRunLogin}
          onOpenInstallTerminal={onOpenInstallTerminal}
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-muted-foreground">
            לאחר ההתחברות בטרמינל, לחצו לבדיקה:
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRechecking}
            onClick={onRecheck}
          >
            {isRechecking ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            בדיקה חוזרת
          </Button>
        </div>
      </CardContent>
    </Card>
  )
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

  const activities = turn.parts.filter((part) => part.kind !== 'message')
  const messages = turn.parts.filter((part) => part.kind === 'message')
  const isStreaming = turn.status === 'streaming'
  const copyText = extractFinalText(turn.parts, turn.text)

  return (
    <Message align="start">
      <MessageContent className="gap-3">
        {activities.length > 0 ? (
          <ActivityRun activities={activities} isStreaming={isStreaming} />
        ) : isStreaming && !messages.length ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            <span className="shimmer">מנתח…</span>
          </div>
        ) : null}
        {messages.length > 0 ? (
          messages.map((part) =>
            part.text ? (
              <div
                key={part.itemId}
                className={cn(
                  'w-full min-w-0',
                  part.phase === 'commentary' &&
                    'text-[13px] text-muted-foreground',
                )}
              >
                <AssistantMarkdown content={part.text} />
              </div>
            ) : null,
          )
        ) : turn.text ? (
          <div className="w-full min-w-0">
            <AssistantMarkdown content={turn.text} />
          </div>
        ) : null}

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
    selectedThreadId === undefined ? (threads[0]?.id ?? null) : selectedThreadId

  const { data: activeThread } = useAssistantThread(resolvedThreadId)
  const appendTurnMutation = useAppendAssistantTurn()
  const finalizeMessageMutation = useFinalizeAssistantMessage()
  const deleteThreadMutation = useDeleteAssistantThread()

  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const [isRechecking, setIsRechecking] = useState(false)
  const [busyProvider, setBusyProvider] = useState<AgentProvider | null>(null)
  const awaitingTerminalActionRef = useRef(false)
  const [prefs, setPrefs] = useState(() => loadAssistantPreferences())
  const [selectedModel, setSelectedModel] = useState<string>(
    () => loadAssistantPreferences().defaultModel ?? '',
  )
  const [effort, setEffort] = useState<AssistantEffort>(() =>
    resolveDefaultEffort(loadAssistantPreferences()),
  )
  const [liveOverlay, setLiveOverlay] = useState<LiveOverlay | null>(null)
  const { open: sidebarOpen } = useSidebar()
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

  const activeProvider = useMemo(
    () => resolveActiveProvider(status, prefs),
    [status, prefs],
  )

  const activeProviderModels = useMemo(
    () => getActiveProviderModels(status, prefs),
    [status, prefs],
  )

  const composerStatus = useMemo<AssistantStatus | null>(() => {
    if (!status) return null
    if (!activeProvider) {
      return { ...status, available: false, models: [] }
    }
    const providerStatus = status.providers[activeProvider]
    return {
      ...status,
      available: providerStatus.available,
      driver: activeProvider,
      transport: providerStatus.transport,
      models: providerStatus.models,
      accountSummary: providerStatus.accountSummary,
    }
  }, [status, activeProvider])

  const activeModelMeta = useMemo(() => {
    if (selectedModel) {
      const match = activeProviderModels.find((m) => m.id === selectedModel)
      if (match) return match
    }
    return (
      activeProviderModels.find((m) => m.isDefault) ??
      activeProviderModels[0] ??
      null
    )
  }, [activeProviderModels, selectedModel])

  // Sync preferences changed in /settings
  useEffect(() => {
    return subscribeAssistantPreferences((nextPrefs) => {
      setPrefs(nextPrefs)
      if (!activeThread) {
        const nextModels = getActiveProviderModels(status, nextPrefs)
        setSelectedModel(resolveDefaultModelId(nextModels, nextPrefs))
        setEffort(resolveDefaultEffort(nextPrefs))
      }
    })
  }, [activeThread, status])

  // Sync model/effort when switching threads (or reset to defaults on new thread)
  useEffect(() => {
    if (activeThread) {
      if (activeThread.model) setSelectedModel(activeThread.model)
      if (activeThread.effort) setEffort(activeThread.effort)
    } else {
      setSelectedModel(resolveDefaultModelId(activeProviderModels, prefs))
      setEffort(resolveDefaultEffort(prefs))
    }
  }, [
    activeThread?.id,
    activeThread?.model,
    activeThread?.effort,
    prefs,
    activeProviderModels,
  ])

  const refreshAssistantStatus = useCallback(async (forceRefresh = false) => {
    const bridge = window.famfin
    if (!bridge) return
    if (forceRefresh) setIsRechecking(true)
    try {
      const res = await bridge.assistantGetStatus(
        forceRefresh ? { forceRefresh: true } : undefined,
      )
      setStatus(res)
      const currentPrefs = loadAssistantPreferences()
      const models = getActiveProviderModels(res, currentPrefs)
      setSelectedModel((prev) => {
        if (prev && models.some((m) => m.id === prev)) return prev
        return resolveDefaultModelId(models, currentPrefs)
      })
    } finally {
      if (forceRefresh) setIsRechecking(false)
    }
  }, [])

  // Preload local agent status & model catalog on mount
  useEffect(() => {
    void refreshAssistantStatus(false)
  }, [refreshAssistantStatus])

  // Auto-recheck status when returning from Terminal login/install
  useEffect(() => {
    function handleWindowFocus() {
      if (!awaitingTerminalActionRef.current) return
      awaitingTerminalActionRef.current = false
      void refreshAssistantStatus(true)
    }
    window.addEventListener('focus', handleWindowFocus)
    return () => {
      window.removeEventListener('focus', handleWindowFocus)
    }
  }, [refreshAssistantStatus])

  const handleRunLogin = useCallback(async (provider: AgentProvider) => {
    const bridge = window.famfin
    if (!bridge) return
    setBusyProvider(provider)
    awaitingTerminalActionRef.current = true
    try {
      const next = await bridge.assistantRunLogin(provider)
      setStatus(next)
    } finally {
      setBusyProvider(null)
    }
  }, [])

  const handleOpenInstallTerminal = useCallback(
    async (provider: AgentProvider) => {
      const bridge = window.famfin
      if (!bridge) return
      setBusyProvider(provider)
      awaitingTerminalActionRef.current = true
      try {
        await bridge.assistantOpenInstallTerminal(provider)
      } finally {
        setBusyProvider(null)
      }
    },
    [],
  )

  const handleSelectProvider = useCallback(
    (provider: AgentProvider) => {
      const currentPrefs = loadAssistantPreferences()
      const nextPrefs = {
        ...currentPrefs,
        preferredProvider: provider,
      }
      const nextModels = getActiveProviderModels(status, nextPrefs)
      if (
        nextPrefs.defaultModel &&
        !nextModels.some((m) => m.id === nextPrefs.defaultModel)
      ) {
        nextPrefs.defaultModel = undefined
      }
      setPrefs(nextPrefs)
      saveAssistantPreferences(nextPrefs)
      setSelectedModel(resolveDefaultModelId(nextModels, nextPrefs))
    },
    [status],
  )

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

  const handleAssistantEventRef = useRef<(event: AssistantStreamEvent) => void>(
    () => {},
  )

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
    const startWidth = e.currentTarget.parentElement?.clientWidth ?? panelWidth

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
    const canReuseSession =
      !activeThread?.model ||
      activeProviderModels.some((m) => m.id === activeThread.model)
    const existingSessionId = canReuseSession
      ? activeThread?.providerSessionId
      : undefined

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
        provider: activeProvider ?? undefined,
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
      style={{
        width: `${panelWidth}px`,
        maxWidth: `max(360px, calc(100vw - var(${sidebarOpen ? '--sidebar-width' : '--sidebar-width-icon'}) - 400px))`,
      }}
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
        tabIndex={0}
        aria-valuemin={MIN_PANEL_WIDTH}
        aria-valuemax={MAX_PANEL_WIDTH}
        aria-valuenow={panelWidth}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
          event.preventDefault()
          const width =
            event.currentTarget.parentElement?.clientWidth ?? panelWidth
          const next = Math.min(
            MAX_PANEL_WIDTH,
            Math.max(
              MIN_PANEL_WIDTH,
              width + (event.key === 'ArrowRight' ? 24 : -24),
            ),
          )
          setPanelWidth(next)
          localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(next))
        }}
        onMouseDown={startResize}
        className="group absolute inset-y-0 -start-1 z-30 w-2 cursor-col-resize"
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
                  className="min-w-0 max-w-[220px] gap-1.5 px-2 font-medium"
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

      {/* Compact setup card when viewing existing messages but no CLI is ready */}
      {status && !status.available && messages.length > 0 && (
        <div className="p-3 pb-0">
          <AssistantSetupCard
            compact
            status={status}
            isRechecking={isRechecking}
            busyProvider={busyProvider}
            onRecheck={() => void refreshAssistantStatus(true)}
            onRunLogin={(p) => void handleRunLogin(p)}
            onOpenInstallTerminal={(p) => void handleOpenInstallTerminal(p)}
          />
        </div>
      )}

      {/* Transcript */}
      <div className="flex min-h-0 flex-1 flex-col">
        {messages.length === 0 ? (
          status && !status.available ? (
            <div className="flex flex-1 flex-col overflow-y-auto px-4 py-5">
              <AssistantSetupCard
                status={status}
                isRechecking={isRechecking}
                busyProvider={busyProvider}
                onRecheck={() => void refreshAssistantStatus(true)}
                onRunLogin={(p) => void handleRunLogin(p)}
                onOpenInstallTerminal={(p) => void handleOpenInstallTerminal(p)}
              />
            </div>
          ) : (
            <div className="flex flex-1 flex-col overflow-y-auto px-5 py-6">
              <Empty className="border-none p-0">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Sparkles />
                  </EmptyMedia>
                  <EmptyTitle>מה תרצו לבדוק?</EmptyTitle>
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
          )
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
        status={composerStatus}
        providers={status?.providers}
        activeProvider={activeProvider}
        activeModelMeta={activeModelMeta}
        effort={effort}
        isStreaming={isStreaming}
        focusKey={`${open}-${resolvedThreadId ?? 'new'}`}
        onSelectProvider={handleSelectProvider}
        onSelectModel={setSelectedModel}
        onSelectEffort={setEffort}
        onSend={handleSendFromComposer}
        onAbort={handleAbort}
        onRecallLastPrompt={handleRecallLastPrompt}
      />
    </aside>
  )
}
