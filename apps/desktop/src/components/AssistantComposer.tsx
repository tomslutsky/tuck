import { memo, useEffect, useRef, useState } from 'react'
import { ArrowUp, SlidersHorizontal, Square } from 'lucide-react'
import { Button } from '~/components/ui/button'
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
  prefillPrompt?: { id: number; text: string } | null
  onConsumePrefillPrompt?: () => void
  onSelectProvider: (provider: AgentProvider) => void
  onSelectModel: (modelId: string) => void
  onSelectEffort: (effort: AssistantEffort) => void
  onSend: (text: string) => void
  onAbort: () => void
  onRecallLastPrompt: () => string | null
}

const MIN_TEXTAREA_HEIGHT = 44
const MAX_TEXTAREA_HEIGHT = 180

const ComposerControlsMenu = memo(function ComposerControlsMenu({
  status,
  providers,
  activeProvider,
  activeModelMeta,
  effort,
  onSelectProvider,
  onSelectModel,
  onSelectEffort,
}: {
  status: AssistantStatus | null
  providers?: AssistantStatus['providers']
  activeProvider: AgentProvider | null
  activeModelMeta: AssistantModelOption | null
  effort: AssistantEffort
  onSelectProvider: (provider: AgentProvider) => void
  onSelectModel: (modelId: string) => void
  onSelectEffort: (effort: AssistantEffort) => void
}) {
  const activeProviderLabel = activeProvider
    ? getProviderLabel(activeProvider)
    : 'עוזר מקומי'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 max-w-64 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
            aria-label="ספק, מודל ורמת ניתוח"
          >
            <SlidersHorizontal className="size-3.5 shrink-0" />
            <bdi className="truncate">
              {activeModelMeta
                ? `${activeProviderLabel} · ${activeModelMeta.displayName}`
                : activeProviderLabel}
            </bdi>
            <span className="shrink-0 text-muted-foreground/70">
              · {EFFORT_LABELS[effort]}
            </span>
          </Button>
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
                  const isInstalled = Boolean(info.binaryPath ?? info.cliPath)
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
                  <DropdownMenuRadioItem key={m.id} value={m.id} dir="ltr">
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
            onValueChange={(val) => onSelectEffort(val as AssistantEffort)}
          >
            <DropdownMenuRadioItem value="low">נמוכה</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="medium">בינונית</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="high">גבוהה</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
})

export const AssistantComposer = memo(function AssistantComposer({
  viewContext,
  status,
  providers,
  activeProvider,
  activeModelMeta,
  effort,
  isStreaming,
  focusKey,
  prefillPrompt,
  onConsumePrefillPrompt,
  onSelectProvider,
  onSelectModel,
  onSelectEffort,
  onSend,
  onAbort,
  onRecallLastPrompt,
}: AssistantComposerProps) {
  // Uncontrolled textarea avoids React re-renders on every keystroke; only
  // flip `hasText` when empty <-> non-empty changes.
  const [hasText, setHasText] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const prevLenRef = useRef(0)
  const isDisabled = status?.available === false

  useEffect(() => {
    requestAnimationFrame(() => textareaRef.current?.focus())
  }, [focusKey])

  useEffect(() => {
    if (!prefillPrompt?.text) return
    const el = textareaRef.current
    if (!el) return
    el.value = prefillPrompt.text
    prevLenRef.current = prefillPrompt.text.length
    setHasText(true)
    syncTextareaHeight(el, true)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
    onConsumePrefillPrompt?.()
  }, [prefillPrompt, onConsumePrefillPrompt])

  function syncTextareaHeight(el: HTMLTextAreaElement, forceShrink = false) {
    if (!el.value) {
      el.style.height = `${MIN_TEXTAREA_HEIGHT}px`
      return
    }
    if (forceShrink) {
      el.style.height = `${MIN_TEXTAREA_HEIGHT}px`
    }
    const needed = Math.min(
      MAX_TEXTAREA_HEIGHT,
      Math.max(MIN_TEXTAREA_HEIGHT, el.scrollHeight),
    )
    if (forceShrink || needed > el.clientHeight) {
      el.style.height = `${needed}px`
    }
  }

  function handleInput(e: React.FormEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget
    const nextLen = el.value.length
    const shrank = nextLen < prevLenRef.current
    prevLenRef.current = nextLen

    const nextHasText = el.value.trim().length > 0
    setHasText((prev) => (prev === nextHasText ? prev : nextHasText))
    syncTextareaHeight(el, shrank)
  }

  function submit() {
    const el = textareaRef.current
    if (!el || isStreaming || isDisabled) return
    const trimmed = el.value.trim()
    if (!trimmed) return
    el.value = ''
    prevLenRef.current = 0
    el.style.height = `${MIN_TEXTAREA_HEIGHT}px`
    setHasText(false)
    onSend(trimmed)
  }

  return (
    <div className="bg-background px-3 pt-1 pb-3">
      <div className="flex flex-col rounded-2xl border border-border/80 bg-card shadow-xs transition-colors focus-within:border-ring/60">
        <textarea
          ref={textareaRef}
          defaultValue=""
          onInput={handleInput}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && isStreaming) {
              e.preventDefault()
              onAbort()
              return
            }
            if (e.key === 'ArrowUp' && !e.currentTarget.value) {
              const last = onRecallLastPrompt()
              if (last) {
                e.preventDefault()
                e.currentTarget.value = last
                prevLenRef.current = last.length
                setHasText(last.trim().length > 0)
                syncTextareaHeight(e.currentTarget, true)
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
          style={{ height: `${MIN_TEXTAREA_HEIGHT}px` }}
          className="w-full resize-none overflow-y-auto bg-transparent px-3.5 pt-3 pb-1.5 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isDisabled}
        />

        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <div className="flex min-w-0 items-center gap-1">
            <ComposerControlsMenu
              status={status}
              providers={providers}
              activeProvider={activeProvider}
              activeModelMeta={activeModelMeta}
              effort={effort}
              onSelectProvider={onSelectProvider}
              onSelectModel={onSelectModel}
              onSelectEffort={onSelectEffort}
            />
          </div>

          {isStreaming ? (
            <Button
              type="button"
              variant="destructive"
              size="icon-xs"
              className="size-7 rounded-full"
              aria-label="עצור תגובה"
              onClick={onAbort}
            >
              <Square className="size-3 fill-current" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="default"
              size="icon-xs"
              className="size-7 rounded-full"
              aria-label="שלח שאלה"
              disabled={!hasText || isDisabled}
              onClick={submit}
            >
              <ArrowUp className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex items-center justify-between px-1.5 text-[11px] text-muted-foreground/70">
        <span className="truncate">
          {viewContext.pageLabel}
          {viewContext.activeMonth && (
            <>
              {' '}
              · <bdi>{viewContext.activeMonth}</bdi>
            </>
          )}
        </span>
      </div>
    </div>
  )
})
