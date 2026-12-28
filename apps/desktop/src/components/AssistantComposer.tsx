import { memo, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Cpu,
  SlidersHorizontal,
  Square,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '~/components/ui/input-group'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import type {
  AssistantEffort,
  AssistantModelOption,
  AssistantStatus,
  AssistantViewContext,
} from '../../electron/ipc.ts'

const EFFORT_LABELS: Record<AssistantEffort, string> = {
  low: 'נמוך',
  medium: 'בינוני',
  high: 'גבוה',
}

export interface AssistantComposerProps {
  viewContext: AssistantViewContext
  status: AssistantStatus | null
  activeModelMeta: AssistantModelOption | null
  effort: AssistantEffort
  isStreaming: boolean
  focusKey: string
  onSelectModel: (modelId: string) => void
  onSelectEffort: (effort: AssistantEffort) => void
  onSend: (text: string) => void
  onAbort: () => void
  onRecallLastPrompt: () => string | null
}

export const AssistantComposer = memo(function AssistantComposer({
  viewContext,
  status,
  activeModelMeta,
  effort,
  isStreaming,
  focusKey,
  onSelectModel,
  onSelectEffort,
  onSend,
  onAbort,
  onRecallLastPrompt,
}: AssistantComposerProps) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isDisabled = status?.available === false

  useEffect(() => {
    requestAnimationFrame(() => textareaRef.current?.focus())
  }, [focusKey])

  function submit() {
    const trimmed = input.trim()
    if (!trimmed || isStreaming || isDisabled) return
    setInput('')
    onSend(trimmed)
  }

  return (
    <div className="border-t border-border/60 bg-background p-3">
      <InputGroup className="bg-card shadow-xs">
        <InputGroupAddon
          align="block-start"
          className="justify-between gap-2 pb-0"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="secondary" className="font-normal">
              {viewContext.activeMonth
                ? `${viewContext.pageLabel} · ${viewContext.activeMonth}`
                : viewContext.pageLabel}
            </Badge>
            <Badge variant="outline" className="font-normal">
              קריאה בלבד
            </Badge>
          </div>
          {status?.available && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="flex cursor-default items-center gap-1.5 text-[11px] text-muted-foreground" />
                }
              >
                <span className="size-1.5 rounded-full bg-primary" />
                <span dir="ltr">Codex</span>
              </TooltipTrigger>
              <TooltipContent side="top">
                {status.accountSummary
                  ? `מחובר: ${status.accountSummary}`
                  : `מחובר דרך Codex app-server (${status.cliVersion ?? 'CLI'})`}
              </TooltipContent>
            </Tooltip>
          )}
        </InputGroupAddon>

        <InputGroupTextarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && isStreaming) {
              e.preventDefault()
              onAbort()
              return
            }
            if (e.key === 'ArrowUp' && !input) {
              const last = onRecallLastPrompt()
              if (last) {
                e.preventDefault()
                setInput(last)
              }
              return
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder="שאל על תזרים, הוצאות, שווי נקי, פנסיה או מניות…"
          rows={1}
          className="min-h-[44px] max-h-[180px] resize-none py-2.5 field-sizing-content"
          disabled={isDisabled}
        />

        <InputGroupAddon
          align="block-end"
          className="justify-between gap-1.5 pt-0"
        >
          <div className="flex min-w-0 items-center gap-1">
            {status && status.models.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <InputGroupButton
                      variant="ghost"
                      size="xs"
                      className="max-w-[150px]"
                    >
                      <Cpu />
                      <span className="truncate" dir="ltr">
                        {activeModelMeta?.displayName ?? 'Model'}
                      </span>
                    </InputGroupButton>
                  }
                />
                <DropdownMenuContent align="start" className="w-60">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>מודל (Codex)</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={activeModelMeta?.id ?? ''}
                      onValueChange={onSelectModel}
                    >
                      {status.models.map((m) => (
                        <DropdownMenuRadioItem
                          key={m.id}
                          value={m.id}
                          dir="ltr"
                        >
                          {m.displayName}
                          {m.isDefault ? ' · מומלץ' : ''}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <InputGroupButton variant="ghost" size="xs">
                    <SlidersHorizontal />
                    <span>{EFFORT_LABELS[effort]}</span>
                  </InputGroupButton>
                }
              />
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>רמת ניתוח</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={effort}
                    onValueChange={(val) =>
                      onSelectEffort(val as AssistantEffort)
                    }
                  >
                    <DropdownMenuRadioItem value="low">
                      נמוך (מומלץ · מהיר)
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="medium">
                      בינוני (מאוזן)
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="high">
                      גבוה (מעמיק)
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {isStreaming ? (
            <InputGroupButton
              variant="destructive"
              size="xs"
              onClick={onAbort}
            >
              <Square />
              <span>עצור</span>
            </InputGroupButton>
          ) : (
            <InputGroupButton
              variant="default"
              size="icon-xs"
              aria-label="שלח שאלה"
              disabled={!input.trim() || isDisabled}
              onClick={submit}
            >
              <ArrowUp />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
})
