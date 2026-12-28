import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from '~/components/ui/code-block'
import { Separator } from '~/components/ui/separator'
import { cn } from '~/lib/utils'

export function AssistantMarkdown({
  content,
  className,
}: {
  content: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-2.5 text-sm leading-relaxed text-foreground',
        className,
      )}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-2 text-base font-semibold tracking-tight text-foreground first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-2 text-[15px] font-semibold tracking-tight text-foreground first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-1.5 text-sm font-semibold text-foreground first:mt-0">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="leading-relaxed wrap-break-word">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="flex list-disc flex-col gap-1 ps-5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="flex list-decimal flex-col gap-1 ps-5">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="leading-relaxed">{children}</li>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">{children}</strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-s-2 border-primary/40 ps-3 text-muted-foreground">
              {children}
            </blockquote>
          ),
          hr: () => <Separator className="my-1" />,
          table: ({ children }) => (
            <div className="my-1 w-full overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-start text-xs tabular-nums">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-border/60">{children}</tbody>
          ),
          tr: ({ children }) => (
            <tr className="transition-colors hover:bg-muted/30">{children}</tr>
          ),
          th: ({ children }) => (
            <th className="px-2.5 py-2 text-start font-medium whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-2.5 py-2 text-start align-top">{children}</td>
          ),
          code: ({ className, children }) => {
            const text = String(children).replace(/\n$/, '')
            const isBlock = Boolean(className) || text.includes('\n')
            if (!isBlock) {
              return (
                <code
                  dir="ltr"
                  className="inline-block rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground"
                >
                  {text}
                </code>
              )
            }
            return (
              <CodeBlock size="sm" className="my-1">
                <CodeBlockActions>
                  <CodeBlockCopyButton value={text} />
                </CodeBlockActions>
                <CodeBlockContent wrap dir="ltr" className="max-h-72">
                  {text}
                </CodeBlockContent>
              </CodeBlock>
            )
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {content}
      </Markdown>
    </div>
  )
}
