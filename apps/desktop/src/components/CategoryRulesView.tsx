import { PageToolbar } from '~/components/PageToolbar'
import { Disclosure } from './Disclosure'
import { useState } from 'react'
import { ArrowRight, Sparkles, Tags, Trash2 } from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import { Skeleton } from '~/components/ui/skeleton'
import { Spinner } from '~/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { formatTimestamp } from '~/lib/format'
import {
  useCategoryRules,
  useDeleteCategoryRule,
  useReclassifyTransactions,
} from '~/lib/trpc'

interface CategoryRulesViewProps {
  onNavigateToLedger: () => void
}

export function CategoryRulesView({
  onNavigateToLedger,
}: CategoryRulesViewProps) {
  const { data: rules } = useCategoryRules()
  const deleteCategoryRule = useDeleteCategoryRule()
  const reclassifyTransactions = useReclassifyTransactions()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [isReclassifying, setIsReclassifying] = useState(false)
  const [reclassifyUpdatedCount, setReclassifyUpdatedCount] = useState<
    number | null
  >(null)

  async function handleReclassify() {
    setIsReclassifying(true)
    setReclassifyUpdatedCount(null)
    try {
      const result = await reclassifyTransactions.mutateAsync()
      setReclassifyUpdatedCount(result.updated)
    } finally {
      setIsReclassifying(false)
    }
  }

  async function handleDelete(ruleId: string) {
    setDeletingId(ruleId)
    try {
      await deleteCategoryRule.mutateAsync(ruleId)
    } finally {
      setDeletingId((current) => (current === ruleId ? null : current))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {Boolean(rules?.length) && (
        <PageToolbar
          context={
            reclassifyUpdatedCount !== null && (
              <Badge variant="secondary" className="tabular-nums">
                עודכנו {reclassifyUpdatedCount.toLocaleString('he-IL')} תנועות
              </Badge>
            )
          }
        >
          <Button
            variant="outline"
            size="sm"
            disabled={isReclassifying}
            onClick={() => void handleReclassify()}
          >
            {isReclassifying ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Sparkles data-icon="inline-start" />
            )}
            סיווג מחדש
          </Button>
        </PageToolbar>
      )}
      {rules === undefined ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      ) : rules.length === 0 ? (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tags />
            </EmptyMedia>
            <EmptyTitle>עדיין אין כללי סיווג שמורים</EmptyTitle>
            <EmptyDescription>
              בעריכת תנועה, בחרו ״החל על תנועות דומות״.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={onNavigateToLedger}>
              <ArrowRight data-icon="inline-start" />
              לתנועות
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>בית עסק</TableHead>
                <TableHead>קטגוריה</TableHead>
                <TableHead className="w-12 text-end">
                  <span className="sr-only">מחיקה</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule) => {
                const isDeleting = deletingId === rule.id
                return (
                  <TableRow key={rule.id}>
                    <TableCell className="whitespace-normal break-words">
                      <Disclosure compact title={rule.sampleDescription}>
                        <bdi>{rule.matchKey}</bdi>
                        <span>עודכן {formatTimestamp(rule.updatedAt)}</span>
                      </Disclosure>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {rule.category}{' '}
                      {rule.excluded && <Badge variant="outline">מוחרג</Badge>}
                    </TableCell>
                    <TableCell className="py-3 text-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`מחיקת כלל עבור ${rule.sampleDescription}`}
                        disabled={isDeleting}
                        onClick={() => void handleDelete(rule.id)}
                      >
                        {isDeleting ? <Spinner /> : <Trash2 />}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
