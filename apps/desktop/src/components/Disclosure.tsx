import { ChevronDown } from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible'
import type { ReactNode } from 'react'

export function Disclosure({
  title,
  children,
  keepMounted = false,
  compact = false,
}: {
  title: ReactNode
  children: ReactNode
  keepMounted?: boolean
  compact?: boolean
}) {
  return (
    <Collapsible className="min-w-0">
      <CollapsibleTrigger
        data-compact={compact}
        className="group flex w-full data-[compact=true]:w-fit min-w-0 items-center justify-between gap-3 rounded-md py-2 text-start text-sm font-medium hover:underline focus-visible:outline-ring"
      >
        <span className="min-w-0 flex-1">{title}</span>
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent keepMounted={keepMounted}>
        <div className="flex min-w-0 flex-col gap-3 py-3 text-sm">
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
