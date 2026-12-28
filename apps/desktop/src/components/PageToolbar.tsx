import type { ReactNode } from 'react'

export function PageToolbar({
  context,
  children,
}: {
  context?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-3" data-slot="page-toolbar">
      {context}
      <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {children}
      </div>
    </div>
  )
}
