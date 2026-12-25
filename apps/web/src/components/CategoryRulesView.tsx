import { useState } from 'react'
import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import { useMutation } from 'convex/react'
import { ArrowRight, Sparkles, Tags, Trash2 } from 'lucide-react'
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
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'

interface CategoryRulesViewProps {
  onNavigateToLedger: () => void
}

export function CategoryRulesView({
  onNavigateToLedger,
}: CategoryRulesViewProps) {
  const { data: rules } = useQuery(
    convexQuery(api.ledger.listCategoryRules, {}),
  )
  const deleteCategoryRule = useMutation(api.ledger.deleteCategoryRule)
  const reclassifyTransactions = useMutation(
    api.ledger.reclassifyHouseholdTransactions,
  )
  const [deletingId, setDeletingId] = useState<Id<'categoryRules'> | null>(null)
  const [isReclassifying, setIsReclassifying] = useState(false)
  const [reclassifyUpdatedCount, setReclassifyUpdatedCount] = useState<
    number | null
  >(null)

  async function handleReclassify() {
    setIsReclassifying(true)
    setReclassifyUpdatedCount(null)
    try {
      const result = await reclassifyTransactions({})
      setReclassifyUpdatedCount(result.updated)
    } finally {
      setIsReclassifying(false)
    }
  }

  async function handleDelete(ruleId: Id<'categoryRules'>) {
    setDeletingId(ruleId)
    try {
      await deleteCategoryRule({ ruleId })
    } finally {
      setDeletingId((current) => (current === ruleId ? null : current))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            כללי סיווג
          </h1>
          <p className="text-sm text-muted-foreground">
            כללים שנשמרו עבור משק הבית מוחלים אוטומטית על תנועות דומות בסנכרונים
            עתידיים ובהפעלת סיווג אוטומטי.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {reclassifyUpdatedCount !== null && (
            <Badge variant="secondary" className="tabular-nums">
              עודכנו {reclassifyUpdatedCount.toLocaleString('he-IL')} תנועות
            </Badge>
          )}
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
            הרצת סיווג אוטומטי
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col gap-1">
              <CardTitle>כללים פעילים לפי בית עסק</CardTitle>
              <CardDescription>
                ניתן ליצור או לעדכן כלל בלחיצה על כל תנועה והפעלת האפשרות ״החל על
                כל התנועות הדומות״.
              </CardDescription>
            </div>
            {rules !== undefined && (
              <Badge variant="outline" className="tabular-nums">
                {rules.length.toLocaleString('he-IL')} כללים
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent>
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
                  פתחו תנועה כלשהי במסך התנועות, בחרו קטגוריה והפעילו את המתג
                  ״החל על כל התנועות הדומות״ כדי לשמור כלל קבוע לבית העסק.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={onNavigateToLedger}>
                  <ArrowRight data-icon="inline-start" />
                  מעבר לתנועות וחשבונות
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>בית עסק לדוגמה</TableHead>
                    <TableHead>מפתח התאמה</TableHead>
                    <TableHead>קטגוריה משויכת</TableHead>
                    <TableHead>החרגה</TableHead>
                    <TableHead>עודכן</TableHead>
                    <TableHead className="w-12 text-end">
                      <span className="sr-only">מחיקה</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((rule) => {
                    const isDeleting = deletingId === rule._id
                    return (
                      <TableRow key={rule._id}>
                        <TableCell className="py-3 font-medium text-foreground">
                          {rule.sampleDescription}
                        </TableCell>
                        <TableCell className="py-3">
                          <span className="font-mono text-xs text-muted-foreground">
                            {rule.matchKey}
                          </span>
                        </TableCell>
                        <TableCell className="py-3">
                          <Badge variant="secondary">{rule.category}</Badge>
                        </TableCell>
                        <TableCell className="py-3">
                          {rule.excluded ? (
                            <Badge variant="outline">מוחרג מחישובים</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              כלול
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="py-3">
                          <span
                            dir="ltr"
                            className="inline-block text-xs text-muted-foreground tabular-nums"
                          >
                            {formatTimestamp(rule.updatedAt)}
                          </span>
                        </TableCell>
                        <TableCell className="py-3 text-end">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`מחיקת כלל עבור ${rule.sampleDescription}`}
                            disabled={isDeleting}
                            onClick={() => void handleDelete(rule._id)}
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
        </CardContent>
      </Card>
    </div>
  )
}
