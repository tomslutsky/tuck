import { useSidebar } from '~/components/ui/sidebar'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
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
import { AssistantProposalCard } from '~/components/AssistantProposalCard'
import {
  LiveThinkingRow,
  WorkLogGroup,
  type ActivityPart,
} from '~/components/AssistantWorkLog'
import { Alert, AlertDescription, AlertTitle } from '~/components/ui/alert'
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
  getActiveProviderModels,
  loadAssistantPreferences,
  resolveActiveProvider,
  resolveDefaultEffort,
  resolveDefaultModelId,
  saveAssistantPreferences,
  subscribeAssistantPreferences,
} from '~/lib/assistantPrefs'
import { executeProposal } from '~/lib/proposalExecutor'
import {
  useAppendAssistantTurn,
  useAssistantThread,
  useAssistantThreads,
  useDeleteAssistantThread,
  useFinalizeAssistantMessage,
  useUndoProposal,
  useUpdateProposalResolution,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { AssistantTurnPartDto } from '@famfin/backend'
import type { AssistantProposal, ProposalResolution } from '@famfin/shared'
import type { SyncItemRunState } from '~/lib/proposalExecutor'
import type {
  AgentProvider,
  AssistantEffort,
  AssistantStatus,
  AssistantStreamEvent,
  AssistantViewContext,
} from '../../electron/ipc.ts'

type MessagePart = Extract<AssistantTurnPartDto, { kind: 'message' }>

interface ChatTurn {
  id: string
  role: 'user' | 'assistant'
  text: string
  parts: Array<AssistantTurnPartDto>
  createdAt: number
  startedAt?: number
  durationMs?: number
  status: 'streaming' | 'done' | 'error' | 'aborted'
  error?: string
}

interface LiveOverlay {
  threadId: string
  messageId: string
  parts: Array<AssistantTurnPartDto>
  startedAt: number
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
  get_net_wealth: 'הון נקי אחרי מס ונזילות',
  compare_scenarios: 'השוואת תרחישים ותחזית',
  upsert_scenario: 'שמירת תרחיש ניסיון',
  delete_scenario: 'מחיקת תרחיש ניסיון',
  get_monthly_cashflow: 'תזרים חודשי',
  list_accounts: 'חשבונות וכרטיסים',
  list_earmarks: 'מעטפות בעו״ש',
  list_category_rules: 'כללי סיווג קיימים',
  list_recurring_charges: 'מנויים וחיובים קבועים',
  get_investments_and_equity: 'השקעות ומניות עובדים',
  get_pension_overview: 'פנסיה, השתלמות וגמל',
  search_transactions: 'חיפוש תנועות',
  propose_transaction_updates: 'הכנת הצעת עדכון תנועות',
  propose_category_rule: 'הכנת הצעת כלל סיווג',
  propose_cashflow_targets: 'הכנת הצעת יעדי קטגוריות',
  propose_earmark_change: 'הכנת הצעת שינוי מעטפה',
  propose_settings_update: 'הכנת הצעת עדכון הגדרות',
  propose_data_sync: 'הכנת הצעת רענון נתונים',
  propose_equity_grant_update: 'הכנת הצעת עדכון מענק מניות',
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
  const normalizedPath =
    pathname.startsWith('/providers/') || pathname.startsWith('/connections/')
      ? '/sources'
      : pathname

  switch (normalizedPath) {
    case '/':
      return [
        'מה השתנה במצב הפיננסי שלנו החודש?',
        'כמה כסף פנוי יש לנו להוצאה עד סוף החודש?',
        'איפה נמצא רוב ההון הנקי שלנו ומה נזיל מיד?',
        'האם יש מקורות שצריך לסנכרן או חריגות לבדיקה?',
      ]
    case '/cashflow':
      return [
        'למה הוצאנו יותר החודש מול הממוצע?',
        'כמה כסף חופשי יש לי מעל כרית החירום?',
        'באילו קטגוריות חרגנו מהיעד החודשי?',
        'כמה שמור במעטפות ומהן ההוצאות החד־פעמיות החודש?',
      ]
    case '/transactions':
      return [
        'איפה הוצאנו הכי הרבה החודש?',
        'אילו תנועות עדיין ללא קטגוריה וכדאי לסווג?',
        'האם יש חיובים חריגים או כפולים בחודש האחרון?',
        'אילו בתי עסק חוזרים הכי הרבה בתנועות שלנו?',
      ]
    case '/recurring':
      return [
        'אילו מנויים אפשר לצמצם או לבטל?',
        'אילו חיובים עלו במחיר לאחרונה?',
        'כמה אנחנו משלמים בשנה על מנויים וחיובים קבועים?',
        'אילו חיובים קבועים צפויים לרדת בקרוב?',
      ]
    case '/accounts':
      return [
        'מה היתרה האמיתית בעו״ש אחרי חיובי האשראי הקרובים?',
        'כמה מזומן יש בכל חשבון ומתי הוא עודכן?',
        'מה ניצול מסגרות האשראי בכל כרטיס החודש?',
        'האם יש פערי התאמה בין חיובי האשראי לבנק?',
      ]
    case '/investments':
      return [
        'מה חשיפת המט״ח והסיכון בתיק שלי?',
        'מהן ההחזקות הגדולות בתיק ומה המשקל של כל אחת?',
        'כמה מזומן לא מושקע יושב בחשבון בכל מטבע?',
        'מה שווי התיק נטו אחרי הערכת מס רווחי הון?',
      ]
    case '/equity':
      return [
        'אילו מניות מבשילות בקרוב וכמה הן שוות?',
        'מה החלק שזכאי למסלול 102 לעומת מס שולי?',
        'כמה מהשווי הנקי שלנו מרוכז במניית המעסיק?',
        'מה ההבדל בין השווי ברוטו לנטו אחרי מס בהענקות שלי?',
      ]
    case '/pension':
      return [
        'אילו קרנות השתלמות כבר נזילות למשיכה פטורה ממס?',
        'כמה אנחנו משלמים בדמי ניהול ואיפה הם גבוהים?',
        'איך מתחלק החיסכון הפנסיוני בין קופות ומסלולים?',
        'מה סך הצבירה הפנסיונית וכמה ממנה נזיל?',
      ]
    case '/tax':
      return [
        'כמה קרובים אנחנו לסף מס יסף (721,560 ₪) השנה?',
        'כמה מס נחסוך אם נפצל מכירת RSU בסעיף 102 על פני שתי שנות מס?',
        'מה השכר נטו המשוער שלנו אחרי פנסיה, השתלמות ונקודות זיכוי?',
        'כמה יעלה לי בונוס של 60,000 ₪ במס שולי וביטוח לאומי?',
      ]
    case '/scenarios':
      return [
        'תשווה דירה ב־8,500 ₪ עם מעבר בחודש הבא מול להישאר',
        'מה קורה להון הנקי שלנו אם הדולר יורד ב־10%?',
        'כמה חודשי מחיה יש לנו אם יוצאים לחצי שנה הפסקה מעבודה?',
        'איך שינוי של 2,000 ₪ בחיסכון החודשי משפיע על השנה הקרובה?',
      ]
    case '/sources':
      return [
        'מתי עודכן כל מקור ואילו חשבונות כדאי לסנכרן עכשיו?',
        'האם חסרים נתונים או שיש פערים בין הבנק לכרטיסים?',
        'אילו מקורות מחוברים כרגע ומה היקף הנתונים בכל אחד?',
        'האם יש שגיאות סנכרון או קבצים שכדאי לייבא מחדש?',
      ]
    case '/rules':
      return [
        'אילו בתי עסק חוזרים עדיין לא מסווגים וכדאי ליצור להם כלל?',
        'אילו כללי סיווג קיימים אצלנו כרגע?',
        'האם יש תנועות שמסווגות בקטגוריה שגויה?',
      ]
    case '/settings':
      return [
        'מה ההגדרות הפיננסיות והיעדים שמוגדרים כרגע?',
        'מתי עודכן כל מקור והאם הנתונים שלנו עדכניים?',
        'מה השתנה במצב הפיננסי שלנו החודש?',
      ]
    default:
      return [
        'מה השתנה במצב הפיננסי שלנו החודש?',
        'כמה נשאר להוציא החודש?',
        'מתי עודכן כל מקור?',
      ]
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

type ToolPart = Extract<AssistantTurnPartDto, { kind: 'tool' }>

type RenderSegment =
  | { type: 'activity'; key: string; items: Array<ActivityPart> }
  | { type: 'message'; key: string; part: MessagePart }
  | {
      type: 'proposal'
      key: string
      proposal: AssistantProposal
      resolution?: ProposalResolution
    }

function groupTurnParts(
  parts: Array<AssistantTurnPartDto>,
): Array<RenderSegment> {
  const segments: Array<RenderSegment> = []
  let currentActivity: Array<ActivityPart> = []
  let pendingProposals: Array<{
    proposal: AssistantProposal
    resolution?: ProposalResolution
  }> = []

  const flushActivity = () => {
    if (currentActivity.length > 0) {
      segments.push({
        type: 'activity',
        key: `act-${currentActivity[0].itemId}`,
        items: currentActivity,
      })
      currentActivity = []
    }
    if (pendingProposals.length > 0) {
      for (const entry of pendingProposals) {
        segments.push({
          type: 'proposal',
          key: `proposal-${entry.proposal.proposalId}`,
          proposal: entry.proposal,
          resolution: entry.resolution,
        })
      }
      pendingProposals = []
    }
  }

  for (const part of parts) {
    if (part.kind === 'message') {
      flushActivity()
      segments.push({ type: 'message', key: part.itemId, part })
    } else {
      currentActivity.push(part)
      if (part.kind === 'tool' && part.proposal) {
        pendingProposals.push({
          proposal: part.proposal,
          resolution: part.proposalResolution,
        })
      }
    }
  }
  flushActivity()
  return segments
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
          העוזר של Tuck עובד ישירות על בסיס המנוי המקומי שלכם ל־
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

const ChatTurnRow = memo(function ChatTurnRow({
  turn,
  localResolutions,
  onApproveProposal,
  onDismissProposal,
  onUndoProposal,
}: {
  turn: ChatTurn
  localResolutions: Record<string, ProposalResolution>
  onApproveProposal: (
    messageId: string,
    proposal: AssistantProposal,
    selectedKeys: Array<string> | undefined,
    onSyncItemState?: (
      targetId: string,
      state: SyncItemRunState,
      detail?: string,
    ) => void,
  ) => Promise<void>
  onDismissProposal: (
    messageId: string,
    proposal: AssistantProposal,
  ) => Promise<void>
  onUndoProposal: (
    messageId: string,
    proposal: AssistantProposal,
    resolution: ProposalResolution,
  ) => Promise<void>
}) {
  if (turn.role === 'user') {
    return (
      <div className="group/user flex w-full min-w-0 flex-col items-end gap-1">
        <div className="max-w-[85%] min-w-0 rounded-2xl bg-muted/85 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap wrap-break-word text-foreground">
          {turn.text}
        </div>
        <div className="flex items-center px-1 opacity-0 transition-opacity group-hover/user:opacity-100 focus-within:opacity-100">
          <CopyAnswerButton text={turn.text} />
        </div>
      </div>
    )
  }

  const segments = groupTurnParts(turn.parts)
  const isStreaming = turn.status === 'streaming'
  const lastSegment = segments[segments.length - 1]
  const hasRunningActivity = turn.parts.some(
    (p) =>
      (p.kind === 'tool' && p.status === 'running') ||
      (p.kind === 'reasoning' && !p.done),
  )
  const copyText = extractFinalText(turn.parts, turn.text)

  return (
    <div className="group/assistant flex w-full min-w-0 flex-col gap-2 px-0.5">
      {segments.length > 0 ? (
        segments.map((seg, idx) =>
          seg.type === 'activity' ? (
            <WorkLogGroup
              key={seg.key}
              activities={seg.items}
              isLive={isStreaming && idx === segments.length - 1}
              startedAt={turn.startedAt}
              toolLabels={TOOL_LABELS}
            />
          ) : seg.type === 'proposal' ? (
            <AssistantProposalCard
              key={seg.key}
              proposal={seg.proposal}
              resolution={
                localResolutions[seg.proposal.proposalId] ?? seg.resolution
              }
              onApprove={(proposal, selectedKeys, onSyncItemState) =>
                onApproveProposal(
                  turn.id,
                  proposal,
                  selectedKeys,
                  onSyncItemState,
                )
              }
              onDismiss={(proposal) => onDismissProposal(turn.id, proposal)}
              onUndo={(proposal, resolution) =>
                onUndoProposal(turn.id, proposal, resolution)
              }
            />
          ) : seg.part.text ? (
            <div key={seg.key} className="w-full min-w-0 py-0.5">
              <AssistantMarkdown
                content={seg.part.text}
                className={
                  seg.part.phase === 'commentary'
                    ? 'text-[13px] text-muted-foreground'
                    : undefined
                }
              />
            </div>
          ) : null,
        )
      ) : turn.text ? (
        <div className="w-full min-w-0 py-0.5">
          <AssistantMarkdown content={turn.text} />
        </div>
      ) : null}

      {isStreaming && !hasRunningActivity && lastSegment?.type !== 'activity' && (
        <LiveThinkingRow
          label={turn.parts.length === 0 ? 'חושב…' : 'ממשיך לנתח…'}
          startedAt={turn.startedAt}
        />
      )}

      {turn.status === 'done' && copyText && (
        <div className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground opacity-70 transition-opacity group-hover/assistant:opacity-100">
          <CopyAnswerButton text={copyText} />
          {formatDuration(turn.durationMs) && (
            <span className="tabular-nums">{formatDuration(turn.durationMs)}</span>
          )}
        </div>
      )}

      {turn.status === 'aborted' && (
        <div className="text-xs text-muted-foreground">התגובה הופסקה.</div>
      )}

      {turn.status === 'error' && turn.error && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>שגיאה בהפעלת העוזר</AlertTitle>
          <AlertDescription>{turn.error}</AlertDescription>
        </Alert>
      )}
    </div>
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
    if (!text && event.done) {
      if (idx >= 0) {
        next.splice(idx, 1)
        return next
      }
      return null
    }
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
    const prev = idx >= 0 ? (next[idx] as ToolPart) : undefined
    const part: ToolPart = {
      kind: 'tool',
      itemId: event.itemId,
      toolName: event.toolName,
      status: event.status,
      argsSummary: event.argsSummary ?? prev?.argsSummary,
      outputSummary: event.outputSummary ?? prev?.outputSummary,
      error: event.error ?? prev?.error,
      proposal: event.proposal ?? prev?.proposal,
      proposalResolution: prev?.proposalResolution,
    }
    if (idx >= 0) {
      next[idx] = part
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
  pendingPrompt,
  onConsumePendingPrompt,
}: {
  open: boolean
  onClose: () => void
  viewContext: AssistantViewContext
  reserveTrafficLights: boolean
  pendingPrompt?: { id: number; text: string } | null
  onConsumePendingPrompt?: () => void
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
  const undoProposalMutation = useUndoProposal()
  const updateProposalResolutionMutation = useUpdateProposalResolution()

  const [localResolutions, setLocalResolutions] = useState<
    Record<string, ProposalResolution>
  >({})
  const localResolutionsRef = useRef<Record<string, ProposalResolution>>({})
  localResolutionsRef.current = localResolutions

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
          startedAt: liveOverlay.startedAt,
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
      const finalParts = current.parts.map((part) => {
        if (part.kind === 'tool' && part.proposal) {
          const localRes = localResolutionsRef.current[part.proposal.proposalId]
          if (localRes) {
            return { ...part, proposalResolution: localRes }
          }
        }
        return part
      })
      const finalText = extractFinalText(finalParts)
      const sessionId = opts?.providerSessionId ?? current.providerSessionId
      activeRunRef.current = null

      const rafId = pendingFlushRafRef.current
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        pendingFlushRafRef.current = null
      }

      setLiveOverlay({
        threadId: current.threadId,
        messageId: current.runId,
        parts: finalParts,
        startedAt: current.startedAt,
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

  const pendingFlushRafRef = useRef<number | null>(null)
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

    // Batch high-frequency delta events to at most one React commit per animation frame
    if (
      event.type === 'message_delta' ||
      event.type === 'reasoning_delta'
    ) {
      if (pendingFlushRafRef.current === null) {
        pendingFlushRafRef.current = requestAnimationFrame(() => {
          pendingFlushRafRef.current = null
          const active = activeRunRef.current
          if (!active) return
          setLiveOverlay({
            threadId: active.threadId,
            messageId: active.runId,
            parts: active.parts,
            startedAt: active.startedAt,
            status: 'streaming',
          })
        })
      }
      return
    }

    if (pendingFlushRafRef.current !== null) {
      cancelAnimationFrame(pendingFlushRafRef.current)
      pendingFlushRafRef.current = null
    }
    setLiveOverlay({
      threadId: current.threadId,
      messageId: current.runId,
      parts: updated,
      startedAt: current.startedAt,
      status: 'streaming',
    })
  }

  useEffect(() => {
    const bridge = window.famfin
    if (!bridge) return
    const unsub = bridge.onAssistantEvent((event) => {
      handleAssistantEventRef.current(event)
    })
    return () => {
      unsub()
      if (pendingFlushRafRef.current !== null) {
        cancelAnimationFrame(pendingFlushRafRef.current)
        pendingFlushRafRef.current = null
      }
    }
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
      (!activeThread?.provider ||
        !activeProvider ||
        activeThread.provider === activeProvider) &&
      (!activeThread?.model ||
        activeProviderModels.some((m) => m.id === activeThread.model))
    const existingSessionId = canReuseSession
      ? activeThread?.providerSessionId
      : undefined

    const { threadId } = await appendTurnMutation.mutateAsync({
      threadId: resolvedThreadId ?? undefined,
      provider: activeProvider ?? undefined,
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
      startedAt: now,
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

  const persistProposalResolution = useCallback(
    async (
      messageId: string,
      proposalId: string,
      resolution: ProposalResolution,
    ) => {
      setLocalResolutions((prev) => ({ ...prev, [proposalId]: resolution }))
      const threadId = activeThread?.id ?? activeRunRef.current?.threadId
      if (!threadId) return
      // If the turn is still streaming, finalizeRun will persist localResolutions into parts_json.
      if (activeRunRef.current?.runId === messageId) return
      await updateProposalResolutionMutation.mutateAsync({
        threadId,
        messageId,
        proposalId,
        resolution,
      })
    },
    [activeThread?.id, updateProposalResolutionMutation],
  )

  const handleApproveProposal = useCallback(
    async (
      messageId: string,
      proposal: AssistantProposal,
      selectedKeys: Array<string> | undefined,
      onSyncItemState?: (
        targetId: string,
        state: SyncItemRunState,
        detail?: string,
      ) => void,
    ) => {
      const threadId = activeThread?.id ?? activeRunRef.current?.threadId
      const isLiveStreaming = activeRunRef.current?.runId === messageId
      const resolution = await executeProposal({
        threadId: isLiveStreaming ? undefined : threadId,
        messageId: isLiveStreaming ? undefined : messageId,
        proposal,
        selectedKeys,
        onSyncItemState,
      })

      setLocalResolutions((prev) => ({
        ...prev,
        [proposal.proposalId]: resolution,
      }))

      // For async client actions (run_data_sync), persist resolution explicitly
      // once the message is finalized in SQLite.
      if (proposal.action === 'run_data_sync' && !isLiveStreaming && threadId) {
        await updateProposalResolutionMutation.mutateAsync({
          threadId,
          messageId,
          proposalId: proposal.proposalId,
          resolution,
        })
      }
    },
    [activeThread?.id, updateProposalResolutionMutation],
  )

  const handleDismissProposal = useCallback(
    async (messageId: string, proposal: AssistantProposal) => {
      await persistProposalResolution(messageId, proposal.proposalId, {
        status: 'dismissed',
        updatedAt: Date.now(),
      })
    },
    [persistProposalResolution],
  )

  const handleUndoProposal = useCallback(
    async (
      messageId: string,
      proposal: AssistantProposal,
      resolution: ProposalResolution,
    ) => {
      const threadId = activeThread?.id ?? activeRunRef.current?.threadId
      const isLiveStreaming = activeRunRef.current?.runId === messageId
      const { resolution: reverted } = await undoProposalMutation.mutateAsync({
        threadId: isLiveStreaming ? undefined : threadId,
        messageId: isLiveStreaming ? undefined : messageId,
        proposalId: proposal.proposalId,
        resolution,
      })
      setLocalResolutions((prev) => ({
        ...prev,
        [proposal.proposalId]: reverted,
      }))
    },
    [activeThread?.id, undoProposalMutation],
  )

  const [copiedThreadId, setCopiedThreadId] = useState(false)

  function handleCopyThreadId() {
    if (!activeThread) return
    void navigator.clipboard.writeText(activeThread.id).then(() => {
      setCopiedThreadId(true)
      window.setTimeout(() => setCopiedThreadId(false), 1500)
    })
  }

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
      aria-label="עוזר Tuck"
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
                  onClick={(event) => {
                    if (event.altKey && activeThread) {
                      event.preventDefault()
                      event.stopPropagation()
                      handleCopyThreadId()
                    }
                  }}
                />
              }
            >
              <Sparkles data-icon="inline-start" className="text-primary" />
              <span className="truncate">
                {copiedThreadId
                  ? 'הועתק מזהה שיחה'
                  : (activeThread?.title ?? 'שיחה חדשה')}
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
                  {viewContext.pageLabel && (
                    <p className="text-xs text-muted-foreground">
                      הצעות לפי המסך הפעיל · {viewContext.pageLabel}
                    </p>
                  )}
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
                      <ChatTurnRow
                        turn={turn}
                        localResolutions={localResolutions}
                        onApproveProposal={handleApproveProposal}
                        onDismissProposal={handleDismissProposal}
                        onUndoProposal={handleUndoProposal}
                      />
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
        prefillPrompt={pendingPrompt}
        onConsumePrefillPrompt={onConsumePendingPrompt}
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
