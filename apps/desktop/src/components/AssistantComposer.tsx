import { memo, useEffect, useRef, useState } from 'react'
import { ArrowUp, SlidersHorizontal, Square } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '~/components/ui/input-group'
import { getProviderLabel } from '~/lib/assistantPrefs'
import type {
  AgentProvider,
  AssistantEffort,
  AssistantModelOption,
  AssistantStatus,
  AssistantViewContext,
} from '../../electron/ipc.ts'

const EFFORT_LABELS: Record<AssistantEffort, string> = {
  low: 'נמוכה',
  medium: 'בינונית',
  high: 'גבוהה',
}

const PROVIDERS: Array<AgentProvider> = ['claude', 'codex']

export interface AssistantComposerProps {
  viewContext: AssistantViewContext
  status: AssistantStatus | null
  providers?: AssistantStatus['providers']
  activeProvider: AgentProvider | null
  activeModelMeta: AssistantModelOption | null
  effort: AssistantEffort
  isStreaming: boolean
  focusKey: string
  onSelectProvider: (provider: AgentProvider) => void
  onSelectModel: (modelId: string) => void
  onSelectEffort: (effort: AssistantEffort) => void
  onSend: (text: string) => void
  onAbort: () => void
  onRecallLastPrompt: () => string | null
}

export const AssistantComposer = memo(function AssistantComposer({
  viewContext,
  status,
  providers,
  activeProvider,
  activeModelMeta,
  effort,
  isStreaming,
  focusKey,
  onSelectProvider,
  onSelectModel,
  onSelectEffort,
  onSend,
  onAbort,
  onRecallLastPrompt,
}: AssistantComposerProps) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isDisabled = status?.available === false
  const activeProviderLabel = activeProvider
    ? getProviderLabel(activeProvider)
    : 'עוזר מקומי'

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
            <span>
              {viewContext.pageLabel}
              {viewContext.activeMonth && (
                <>
                  {' '}
                  · <bdi>{viewContext.activeMonth}</bdi>
                </>
              )}
            </span>
          </div>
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
          aria-label="שאלה לעוזר"
          placeholder="שאלו שאלה…"
          rows={1}
          className="min-h-[44px] max-h-[180px] resize-none py-2.5 field-sizing-content"
          disabled={isDisabled}
        />

        <InputGroupAddon
          align="block-end"
          className="justify-between gap-1.5 pt-0"
        >
          <div className="flex min-w-0 items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <InputGroupButton
                    variant="ghost"
                    size="xs"
                    className="max-w-64"
                    aria-label="ספק, מודל ורמת ניתוח"
                  >
                    <SlidersHorizontal />
                    <bdi className="truncate">
                      {activeModelMeta
                        ? `${activeProviderLabel} · ${activeModelMeta.displayName}`
                        : activeProviderLabel}
                    </bdi>
                    <span className="shrink-0 text-muted-foreground">
                      · {EFFORT_LABELS[effort]}
                    </span>
                  </InputGroupButton>
                }
              />
              <DropdownMenuContent align="start" className="w-64">
                {providers && (
                  <>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>ספק מקומי</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={activeProvider ?? ''}
                        onValueChange={(val) => {
                          if (val === 'claude' || val === 'codex') {
                            onSelectProvider(val)
                          }
                        }}
                      >
                        {PROVIDERS.map((providerId) => {
                          const info = providers[providerId]
                          const isInstalled = Boolean(
                            info.binaryPath ?? info.cliPath,
                          )
                          return (
                            <DropdownMenuRadioItem
                              key={providerId}
                              value={providerId}
                              disabled={!info.available}
                            >
                              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                                <bdi dir="ltr" className="truncate">
                                  {getProviderLabel(providerId)}
                                </bdi>
                                {!info.available && (
                                  <span className="shrink-0 text-[11px] text-muted-foreground">
                                    {isInstalled ? 'דרושה התחברות' : 'לא מותקן'}
                                  </span>
                                )}
                              </div>
                            </DropdownMenuRadioItem>
                          )
                        })}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                  </>
                )}

                {status && status.models.length > 0 && (
                  <>
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        מודל (<bdi dir="ltr">{activeProviderLabel}</bdi>)
                      </DropdownMenuLabel>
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
                    <DropdownMenuSeparator />
                  </>
                )}

                <DropdownMenuGroup>
                  <DropdownMenuLabel>רמת ניתוח</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={effort}
                    onValueChange={(val) =>
                      onSelectEffort(val as AssistantEffort)
                    }
                  >
                    <DropdownMenuRadioItem value="low">
                      נמוכה
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="medium">
                      בינונית
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="high">
                      גבוהה
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {isStreaming ? (
            <InputGroupButton variant="destructive" size="xs" onClick={onAbort}>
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
