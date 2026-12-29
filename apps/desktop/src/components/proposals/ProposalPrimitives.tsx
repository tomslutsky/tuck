import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Checkbox } from '~/components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import { cn } from '~/lib/utils'
import type { ReactNode } from 'react'

export interface CheckableRowItem {
  key: string
  title: string
  trailing?: ReactNode
  meta?: ReactNode
}

export function CheckableProposalList({
  proposalId,
  items,
  selectedKeys,
  disabled,
  onToggleKey,
  onToggleAll,
}: {
  proposalId: string
  items: Array<CheckableRowItem>
  selectedKeys: ReadonlySet<string>
  disabled: boolean
  onToggleKey: (key: string, checked: boolean) => void
  onToggleAll?: () => void
}) {
  const allSelected = items.length > 0 && selectedKeys.size === items.length

  return (
    <div className="flex flex-col gap-1.5">
      {!disabled && onToggleAll && items.length > 1 && (
        <div className="flex items-center justify-between px-0.5 text-xs text-muted-foreground">
          <span>
            נבחרו {selectedKeys.size} מתוך {items.length}
          </span>
          <button
            type="button"
            onClick={onToggleAll}
            className="cursor-pointer font-medium text-primary hover:underline"
          >
            {allSelected ? 'נקה בחירה' : 'בחר הכל'}
          </button>
        </div>
      )}

      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto pe-0.5">
        {items.map((item) => {
          const isChecked = selectedKeys.has(item.key)
          const checkboxId = `proposal-${proposalId}-${item.key}`

          return (
            <label
              key={item.key}
              htmlFor={checkboxId}
              className={cn(
                'flex items-start gap-2.5 rounded-lg border border-border/60 px-2.5 py-2 transition-colors',
                !disabled && 'cursor-pointer hover:bg-muted/40',
                !isChecked && 'opacity-50',
              )}
            >
              <Checkbox
                id={checkboxId}
                checked={isChecked}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  onToggleKey(item.key, Boolean(checked))
                }
                className="mt-0.5"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">
                    {item.title}
                  </span>
                  {item.trailing && (
                    <div className="shrink-0">{item.trailing}</div>
                  )}
                </div>
                {item.meta && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {item.meta}
                  </div>
                )}
              </div>
            </label>
          )
        })}
      </div>
    </div>
  )
}

export interface FieldDiffRowItem {
  key: string
  label: string
  before: ReactNode
  after: ReactNode
}

export function FieldDiffList({ items }: { items: Array<FieldDiffRowItem> }) {
  return (
    <div className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60 bg-background">
      {items.map((item) => (
        <div
          key={item.key}
          className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-xs"
        >
          <span className="text-muted-foreground">{item.label}</span>
          <div className="flex items-center gap-1.5 font-medium tabular-nums">
            <span className="text-muted-foreground line-through decoration-muted-foreground/50">
              {item.before}
            </span>
            <span aria-hidden className="text-muted-foreground/70">
              ←
            </span>
            <span className="text-foreground">{item.after}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export function ImpactPreviewStrip({
  headline,
  badgeText,
  badgeVariant = 'secondary',
  samples,
}: {
  headline: ReactNode
  badgeText: string
  badgeVariant?: 'secondary' | 'destructive' | 'outline' | 'warning'
  samples?: Array<{ key: string; title: string; subtitle: string; amount: string }>
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-xs font-medium text-foreground">
          {headline}
        </div>
        <Badge variant={badgeVariant}>{badgeText}</Badge>
      </div>

      {samples && samples.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="-mx-1.5 h-6 justify-between px-1.5 text-muted-foreground"
              />
            }
          >
            <span>
              {open
                ? 'הסתר דוגמאות'
                : `הצג ${samples.length} דוגמאות מושפעות`}
            </span>
            <ChevronDown
              data-icon="inline-end"
              className={cn('transition-transform', open && 'rotate-180')}
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-1.5">
            <div className="flex flex-col gap-1">
              {samples.map((s) => (
                <div
                  key={s.key}
                  className="flex items-baseline justify-between gap-2 rounded-md bg-background/80 px-2 py-1 text-[11px]"
                >
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-medium text-foreground">
                      {s.title}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {s.subtitle}
                    </span>
                  </div>
                  <span className="shrink-0 tabular-nums text-foreground">
                    <bdi dir="ltr">{s.amount}</bdi>
                  </span>
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
