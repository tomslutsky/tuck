import { useMemo, useState } from 'react'
import {
  DEFAULT_ISRAEL_TAX_YEAR,
  RESERVE_DUTY_TIERS,
  calculateIsraeliCreditPoints,
} from '@famfin/shared'
import { Calculator, Plus, Trash2 } from 'lucide-react'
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
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import { Separator } from '~/components/ui/separator'
import { Switch } from '~/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { formatWholeCurrency } from '~/lib/format'
import type {
  CreditPointsChild,
  NormalizedCreditPointsProfile,
} from '@famfin/shared'

const DEFAULT_PROFILE: NormalizedCreditPointsProfile = {
  isIsraeliResident: true,
  isWoman: false,
  children: [],
  hasAcademicDegree: false,
  reserveDutyPoints: 0,
  manualAdjustmentPoints: 0,
}

export function CreditPointsCalculatorDialog({
  open,
  taxYear = DEFAULT_ISRAEL_TAX_YEAR,
  initialProfile,
  onOpenChange,
  onApply,
}: {
  open: boolean
  taxYear?: number
  initialProfile?: NormalizedCreditPointsProfile | null
  onOpenChange: (open: boolean) => void
  onApply: (result: {
    totalPoints: number
    profile: NormalizedCreditPointsProfile
  }) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 overflow-hidden sm:max-w-2xl">
        <DialogHeader className="pe-8">
          <DialogTitle className="flex items-center gap-2">
            <Calculator />
            מחשבון נקודות זיכוי ({taxYear})
          </DialogTitle>
          <DialogDescription>
            חישוב מדויק לפי פקודת מס הכנסה (2025–2026): בסיס תושב, אישה,
            ילדים לפי שנת לידה, תואר אקדמי ושירות מילואים פעיל.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <CreditPointsCalculatorBody
            key={`${taxYear}-${JSON.stringify(initialProfile ?? null)}`}
            taxYear={taxYear}
            initialProfile={initialProfile ?? DEFAULT_PROFILE}
            onApply={(res) => {
              onApply(res)
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function CreditPointsCalculatorBody({
  taxYear,
  initialProfile,
  onApply,
}: {
  taxYear: number
  initialProfile: NormalizedCreditPointsProfile
  onApply: (result: {
    totalPoints: number
    profile: NormalizedCreditPointsProfile
  }) => void
}) {
  const [isIsraeliResident, setIsIsraeliResident] = useState(
    initialProfile.isIsraeliResident,
  )
  const [isWoman, setIsWoman] = useState(initialProfile.isWoman)
  const [children, setChildren] = useState<Array<CreditPointsChild>>(
    initialProfile.children,
  )
  const [hasAcademicDegree, setHasAcademicDegree] = useState(
    initialProfile.hasAcademicDegree,
  )
  const [reserveDutyPoints, setReserveDutyPoints] = useState(
    initialProfile.reserveDutyPoints,
  )
  const [manualAdjustmentStr, setManualAdjustmentStr] = useState(
    String(initialProfile.manualAdjustmentPoints),
  )

  const manualAdjustmentPoints = useMemo(() => {
    const n = Number(manualAdjustmentStr)
    if (!Number.isFinite(n)) return 0
    return Math.min(20, Math.max(-10, n))
  }, [manualAdjustmentStr])

  const currentProfile: NormalizedCreditPointsProfile = useMemo(
    () => ({
      isIsraeliResident,
      isWoman,
      children,
      hasAcademicDegree,
      reserveDutyPoints,
      manualAdjustmentPoints,
    }),
    [
      isIsraeliResident,
      isWoman,
      children,
      hasAcademicDegree,
      reserveDutyPoints,
      manualAdjustmentPoints,
    ],
  )

  const result = useMemo(
    () => calculateIsraeliCreditPoints(currentProfile, taxYear),
    [currentProfile, taxYear],
  )

  const addChild = () => {
    setChildren((prev) => [
      ...prev,
      {
        birthYear: taxYear - 2,
        label: `ילד/ה ${prev.length + 1}`,
      },
    ])
  }

  const updateChild = (index: number, patch: Partial<CreditPointsChild>) => {
    setChildren((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    )
  }

  const removeChild = (index: number) => {
    setChildren((prev) => prev.filter((_, i) => i !== index))
  }

  const birthYearOptions = useMemo(() => {
    const years: Array<number> = []
    for (let y = taxYear; y >= taxYear - 18; y--) {
      years.push(y)
    }
    return years
  }, [taxYear])

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto pe-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card size="sm">
            <CardHeader>
              <CardDescription>סה״כ נקודות זיכוי</CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {result.totalPoints.toFixed(2)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardDescription>הטבת מס חודשית</CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {formatWholeCurrency(result.monthlyValueIls)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardDescription>הטבת מס שנתית</CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {formatWholeCurrency(result.annualValueIls)}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>

        <FieldGroup>
          <Field orientation="horizontal">
            <div className="flex flex-1 flex-col gap-0.5">
              <FieldLabel htmlFor="cp-resident">
                תושב/ת ישראל (+2.25 נק׳)
              </FieldLabel>
              <FieldDescription>
                בסיס אוטומטי לכל תושב/ת ישראל בשנת המס
              </FieldDescription>
            </div>
            <Switch
              id="cp-resident"
              checked={isIsraeliResident}
              onCheckedChange={setIsIsraeliResident}
            />
          </Field>

          <Field orientation="horizontal">
            <div className="flex flex-1 flex-col gap-0.5">
              <FieldLabel htmlFor="cp-woman">
                תוספת לאישה (+0.5 נק׳)
              </FieldLabel>
              <FieldDescription>לפי סעיף 36א לפקודת מס הכנסה</FieldDescription>
            </div>
            <Switch
              id="cp-woman"
              checked={isWoman}
              onCheckedChange={setIsWoman}
            />
          </Field>

          <Field orientation="horizontal">
            <div className="flex flex-1 flex-col gap-0.5">
              <FieldLabel htmlFor="cp-degree">
                תואר אקדמי זכאי (+1.0 נק׳)
              </FieldLabel>
              <FieldDescription>
                לבוגרי תואר ראשון/שני בשנות הזכאות הראשונות
              </FieldDescription>
            </div>
            <Switch
              id="cp-degree"
              checked={hasAcademicDegree}
              onCheckedChange={setHasAcademicDegree}
            />
          </Field>

          <Separator />

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">
                  ילדים (עד גיל 18 בשנת המס)
                </span>
                <span className="text-xs text-muted-foreground">
                  גיל 0: 1.5 · גילאי 1–2: 4.5 · גיל 3: 3.5 · גילאי 4–5: 2.5 ·
                  גילאי 6–17: 2.0 · גיל 18: 0.5
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addChild}
              >
                <Plus data-icon="inline-start" />
                הוספת ילד/ה
              </Button>
            </div>

            {children.length > 0 && (
              <div className="flex flex-col gap-2">
                {children.map((child, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5"
                  >
                    <Input
                      className="min-w-28 flex-1"
                      value={child.label ?? ''}
                      placeholder={`ילד/ה ${idx + 1}`}
                      onChange={(e) =>
                        updateChild(idx, { label: e.target.value })
                      }
                    />
                    <Select
                      value={String(child.birthYear)}
                      onValueChange={(val) => {
                        if (val) updateChild(idx, { birthYear: Number(val) })
                      }}
                    >
                      <SelectTrigger className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {birthYearOptions.map((year) => (
                            <SelectItem key={year} value={String(year)}>
                              יליד/ת {year} (גיל {taxYear - year})
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="הסרת ילד"
                      onClick={() => removeChild(idx)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Separator />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="cp-reserve">שירות מילואים פעיל</FieldLabel>
              <Select
                value={String(reserveDutyPoints)}
                onValueChange={(val) => {
                  if (val !== null) setReserveDutyPoints(Number(val))
                }}
              >
                <SelectTrigger id="cp-reserve">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {RESERVE_DUTY_TIERS.map((tier) => (
                      <SelectItem key={tier.points} value={String(tier.points)}>
                        {tier.labelHe}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor="cp-manual">התאמה ידנית נוספת</FieldLabel>
              <Input
                id="cp-manual"
                type="number"
                step="0.25"
                min="-10"
                max="20"
                value={manualAdjustmentStr}
                onChange={(e) => setManualAdjustmentStr(e.target.value)}
              />
              <FieldDescription>
                למשל הורה יחיד, עולה חדש, חייל משוחרר וכו׳
              </FieldDescription>
            </Field>
          </div>
        </FieldGroup>

        <Card size="sm">
          <CardHeader>
            <CardTitle>פירוט נקודות הזיכוי</CardTitle>
            <CardDescription>
              שווי נקודת זיכוי בשנת {taxYear}:{' '}
              {formatWholeCurrency(result.pointMonthlyValueIls)}/חודש (
              {formatWholeCurrency(result.pointAnnualValueIls)}/שנה)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>סעיף</TableHead>
                  <TableHead className="text-end">נקודות</TableHead>
                  <TableHead className="text-end">שווי חודשי</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.breakdown.map((item, i) => (
                  <TableRow key={i}>
                    <TableCell>{item.labelHe}</TableCell>
                    <TableCell className="text-end tabular-nums">
                      <Badge variant="secondary">
                        {item.points > 0 ? `+${item.points}` : item.points}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatWholeCurrency(
                        item.points * result.pointMonthlyValueIls,
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <DialogFooter>
        <DialogClose render={<Button variant="outline">ביטול</Button>} />
        <Button
          type="button"
          onClick={() =>
            onApply({
              totalPoints: result.totalPoints,
              profile: currentProfile,
            })
          }
        >
          החל {result.totalPoints.toFixed(2)} נק׳ זיכוי לפרופיל
        </Button>
      </DialogFooter>
    </>
  )
}
