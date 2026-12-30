import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  ArrowLeftRight,
  CreditCard,
  Landmark,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '~/components/ui/command'
import {
  companionKeys,
  getBridge,
  isElectronBridgeAvailable,
} from '~/lib/collectorClient'
import {
  formatAccountShort,
  formatProvider,
  formatShortDate,
  formatSignedCurrency,
  formatWholeCurrency,
  isCardProvider,
} from '~/lib/format'
import { ALL_NAV_ITEMS } from '~/lib/navigation'
import {
  backendKeys,
  trpc,
  useAccounts,
  useRecurringCharges,
} from '~/lib/trpc'
import { cn } from '~/lib/utils'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenAssistant: () => void
}

interface PaletteItem {
  id: string
  section: 'nav' | 'accounts' | 'recurring' | 'transactions'
  title: string
  subtitle?: string
  icon: LucideIcon
  shortcut?: string
  trailing?: ReactNode
  onSelect: () => void
}

interface PaletteSection {
  id: PaletteItem['section']
  label: string
  items: Array<PaletteItem>
}

const SECTION_LABELS: Record<PaletteItem['section'], string> = {
  nav: 'דפים וניווט',
  accounts: 'חשבונות וכרטיסים',
  recurring: 'מנויים וקבועים',
  transactions: 'תנועות',
}

function normalizeText(value: string) {
  return value.trim().toLowerCase()
}

function matchesQuery(query: string, fields: Array<string | undefined>) {
  if (!query) return true
  const tokens = query.split(/\s+/).filter(Boolean)
  const haystack = fields
    .filter((f): f is string => Boolean(f))
    .join(' ')
    .toLowerCase()
  return tokens.every((token) => haystack.includes(token))
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenAssistant,
}: CommandPaletteProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  const { data: accounts = [] } = useAccounts()
  const { data: recurringData } = useRecurringCharges()

  const syncAllMutation = useMutation({
    mutationFn: () => getBridge().runScheduledSyncNow(),
    onSuccess: (status) => {
      queryClient.setQueryData(companionKeys.scheduleStatus(), status)
      void queryClient.invalidateQueries({ queryKey: companionKeys.syncPlan() })
    },
  })

  useEffect(() => {
    if (!open) {
      setQuery('')
      setDebouncedQuery('')
    }
  }, [open])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setDebouncedQuery('')
      return
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [query])

  const txnQuery = useQuery({
    queryKey: backendKeys.transactions({ search: debouncedQuery, limit: 8 }),
    queryFn: () =>
      trpc.ledger.listTransactions.query({ search: debouncedQuery, limit: 8 }),
    enabled: open && debouncedQuery.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

  const closePalette = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  const normalizedQuery = normalizeText(query)

  const sections = useMemo<Array<PaletteSection>>(() => {
    const navItems: Array<PaletteItem> = []

    const quickActions: Array<{
      id: string
      title: string
      subtitle: string
      icon: LucideIcon
      keywords: Array<string>
      shortcut?: string
      onSelect: () => void
    }> = [
      {
        id: 'action:assistant',
        title: 'פתח עוזר',
        subtitle: 'שאל את העוזר של Tuck על המסך הנוכחי',
        icon: Sparkles,
        keywords: ['עוזר', 'בינה', 'שאלה', 'ai', 'assistant', 'chat'],
        shortcut: '⌘J',
        onSelect: () => {
          closePalette()
          onOpenAssistant()
        },
      },
      {
        id: 'action:sync-all',
        title: 'סנכרון הכול',
        subtitle: 'הפעל סנכרון לכל המקורות המחוברים',
        icon: RefreshCw,
        keywords: ['סנכרון', 'רענון', 'עדכון', 'sync', 'refresh'],
        onSelect: () => {
          closePalette()
          if (isElectronBridgeAvailable()) {
            syncAllMutation.mutate()
          } else {
            void navigate({ to: '/sources' })
          }
        },
      },
      {
        id: 'action:add-source',
        title: 'הוספת מקור',
        subtitle: 'חבר בנק, כרטיס אשראי, השקעות או קובץ',
        icon: Plus,
        keywords: ['הוספה', 'מקור', 'חיבור', 'בנק', 'כרטיס', 'add', 'source'],
        onSelect: () => {
          closePalette()
          void navigate({ to: '/sources', search: { add: true } })
        },
      },
    ]

    for (const action of quickActions) {
      if (
        matchesQuery(normalizedQuery, [
          action.title,
          action.subtitle,
          ...action.keywords,
        ])
      ) {
        navItems.push({
          id: action.id,
          section: 'nav',
          title: action.title,
          subtitle: action.subtitle,
          icon: action.icon,
          shortcut: action.shortcut,
          onSelect: action.onSelect,
        })
      }
    }

    for (const route of ALL_NAV_ITEMS) {
      if (
        matchesQuery(normalizedQuery, [route.label, route.to, ...route.keywords])
      ) {
        navItems.push({
          id: `nav:${route.to}`,
          section: 'nav',
          title: route.label,
          icon: route.icon,
          onSelect: () => {
            closePalette()
            void navigate({ to: route.to })
          },
        })
      }
    }

    const matchedAccounts = accounts
      .filter((account) => {
        const providerName = formatProvider(account.provider)
        const isCard = isCardProvider(account.provider)
        return matchesQuery(normalizedQuery, [
          providerName,
          account.provider,
          account.accountNumber,
          formatAccountShort(account.accountNumber),
          isCard ? 'כרטיס אשראי' : 'חשבון בנק עו״ש',
        ])
      })
      .slice(0, normalizedQuery ? 8 : 4)
      .map<PaletteItem>((account) => {
        const providerName = formatProvider(account.provider)
        const shortNumber = formatAccountShort(account.accountNumber)
        const isCard = isCardProvider(account.provider)
        const accountKey = `${account.provider}:${account.accountNumber}`
        return {
          id: `account:${account.id}`,
          section: 'accounts',
          title: `${providerName} · ${shortNumber}`,
          subtitle: isCard ? 'כרטיס אשראי' : 'חשבון בנק',
          icon: isCard ? CreditCard : Landmark,
          trailing:
            account.balance !== undefined ? (
              <bdi
                dir="ltr"
                className="text-xs font-medium tabular-nums text-muted-foreground"
              >
                {formatWholeCurrency(account.balance, account.currency ?? 'ILS')}
              </bdi>
            ) : undefined,
          onSelect: () => {
            closePalette()
            void navigate({
              to: '/transactions',
              search: { account: accountKey },
            })
          },
        }
      })

    const matchedRecurring = (recurringData?.items ?? [])
      .filter((item) =>
        matchesQuery(normalizedQuery, [
          item.displayName,
          item.category,
          formatProvider(item.provider),
          item.kind === 'subscription' ? 'מנוי מנויים' : 'חיוב קבוע קבועים',
        ]),
      )
      .slice(0, normalizedQuery ? 6 : 3)
      .map<PaletteItem>((item) => ({
        id: `recurring:${item.id}`,
        section: 'recurring',
        title: item.displayName,
        subtitle: item.category,
        icon: Repeat,
        trailing: (
          <div className="flex items-center gap-1.5">
            {item.priceIncreased && (
              <Badge
                variant="outline"
                className="gap-0.5 border-amber-500/40 px-1.5 py-0 text-[10px] font-normal text-amber-700 dark:text-amber-400"
              >
                <TrendingUp className="size-2.5" aria-hidden />
                <span>עלה</span>
              </Badge>
            )}
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              <bdi dir="ltr">
                {formatWholeCurrency(item.monthlyEquivalentIls, 'ILS')}
              </bdi>
              <span className="text-[11px] font-normal">/חודש</span>
            </span>
          </div>
        ),
        onSelect: () => {
          closePalette()
          void navigate({ to: '/recurring' })
        },
      }))

    const matchedTransactions: Array<PaletteItem> =
      debouncedQuery.length >= 2
        ? (txnQuery.data ?? []).map((txn) => {
            const category =
              txn.household?.category ??
              txn.autoCategory ??
              txn.providerCategory
            const subtitleParts = [formatShortDate(txn.date), category].filter(
              Boolean,
            )
            const currency =
              txn.chargedCurrency ?? txn.originalCurrency ?? 'ILS'
            const isPositive = txn.chargedAmount > 0
            return {
              id: `txn:${txn.id}`,
              section: 'transactions',
              title: txn.description,
              subtitle: subtitleParts.join(' · '),
              icon: ArrowLeftRight,
              trailing: (
                <bdi
                  dir="ltr"
                  className={cn(
                    'text-xs font-medium tabular-nums',
                    isPositive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-foreground',
                  )}
                >
                  {formatSignedCurrency(txn.chargedAmount, currency)}
                </bdi>
              ),
              onSelect: () => {
                closePalette()
                void navigate({
                  to: '/transactions',
                  search: { search: txn.description },
                })
              },
            }
          })
        : []

    const result: Array<PaletteSection> = []
    if (navItems.length > 0) {
      result.push({ id: 'nav', label: SECTION_LABELS.nav, items: navItems })
    }
    if (matchedAccounts.length > 0) {
      result.push({
        id: 'accounts',
        label: SECTION_LABELS.accounts,
        items: matchedAccounts,
      })
    }
    if (matchedRecurring.length > 0) {
      result.push({
        id: 'recurring',
        label: SECTION_LABELS.recurring,
        items: matchedRecurring,
      })
    }
    if (matchedTransactions.length > 0) {
      result.push({
        id: 'transactions',
        label: SECTION_LABELS.transactions,
        items: matchedTransactions,
      })
    }
    return result
  }, [
    accounts,
    closePalette,
    debouncedQuery.length,
    navigate,
    normalizedQuery,
    onOpenAssistant,
    recurringData?.items,
    syncAllMutation,
    txnQuery.data,
  ])

  const isSearchingTransactions =
    open && debouncedQuery.length >= 2 && txnQuery.isFetching

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="חיפוש מהיר"
      description="חיפוש דפים, חשבונות, מנויים, תנועות ופעולות מהירות"
    >
      <Command shouldFilter={false}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="חיפוש דפים, חשבונות, מנויים או תנועות…"
        />
        <CommandList className="max-h-[min(60vh,420px)]">
          <CommandEmpty>
            {isSearchingTransactions
              ? 'מחפש תנועות…'
              : `לא נמצאו תוצאות עבור "${query.trim()}"`}
          </CommandEmpty>
          {sections.map((section, sectionIdx) => (
            <Fragment key={section.id}>
              {sectionIdx > 0 && <CommandSeparator />}
              <CommandGroup heading={section.label}>
                {section.items.map((item) => {
                  const Icon = item.icon
                  return (
                    <CommandItem
                      key={item.id}
                      value={item.id}
                      onSelect={item.onSelect}
                      className="py-2"
                    >
                      <Icon
                        className="text-muted-foreground"
                        aria-hidden
                      />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">
                          {item.title}
                        </span>
                        {item.subtitle && (
                          <span className="truncate text-xs text-muted-foreground">
                            {item.subtitle}
                          </span>
                        )}
                      </div>
                      {item.shortcut && (
                        <CommandShortcut dir="ltr">
                          {item.shortcut}
                        </CommandShortcut>
                      )}
                      {item.trailing && (
                        <CommandShortcut className="tracking-normal">
                          {item.trailing}
                        </CommandShortcut>
                      )}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </Fragment>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
