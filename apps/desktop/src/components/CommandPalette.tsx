import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react'
import { Badge } from '~/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '~/components/ui/dialog'
import { Input } from '~/components/ui/input'
import { Spinner } from '~/components/ui/spinner'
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
  const inputRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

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
      setActiveIndex(0)
      return
    }
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
    return () => cancelAnimationFrame(raf)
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
          trailing: action.shortcut ? (
            <kbd
              dir="ltr"
              className="rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground"
            >
              {action.shortcut}
            </kbd>
          ) : undefined,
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

  const flatItems = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [normalizedQuery, debouncedQuery, flatItems.length])

  useEffect(() => {
    const activeItem = flatItems[activeIndex]
    if (!activeItem) return
    itemRefs.current.get(activeItem.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, flatItems])

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (flatItems.length === 0) return
      setActiveIndex((prev) => (prev + 1) % flatItems.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (flatItems.length === 0) return
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length)
    } else if (e.key === 'Enter') {
      const selected = flatItems[activeIndex]
      if (!selected) return
      e.preventDefault()
      selected.onSelect()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      closePalette()
    }
  }

  const isSearchingTransactions =
    open && debouncedQuery.length >= 2 && txnQuery.isFetching

  const indexById = useMemo(() => {
    const map = new Map<string, number>()
    flatItems.forEach((item, idx) => map.set(item.id, idx))
    return map
  }, [flatItems])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[18%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">חיפוש מהיר</DialogTitle>
        <DialogDescription className="sr-only">
          חיפוש דפים, חשבונות, מנויים, תנועות ופעולות מהירות
        </DialogDescription>

        {/* Search input header */}
        <div className="flex items-center gap-2 border-b px-3.5 py-2.5">
          <Search
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="חיפוש דפים, חשבונות, מנויים או תנועות…"
            aria-label="חיפוש מהיר"
            aria-autocomplete="list"
            aria-controls="command-palette-list"
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          {isSearchingTransactions && (
            <Spinner
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden
            />
          )}
          {query && (
            <button
              type="button"
              aria-label="נקה חיפוש"
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </div>

        {/* Results list */}
        <div
          id="command-palette-list"
          role="listbox"
          aria-label="תוצאות חיפוש"
          className="max-h-[min(60vh,420px)] overflow-y-auto p-1.5"
        >
          {sections.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1 py-10 text-center text-sm text-muted-foreground">
              {isSearchingTransactions ? (
                <span>מחפש תנועות…</span>
              ) : (
                <>
                  <span>לא נמצאו תוצאות עבור &ldquo;{query.trim()}&rdquo;</span>
                  {query.trim().length < 2 && (
                    <span className="text-xs">
                      הקלידו לפחות 2 תווים כדי לחפש בתנועות
                    </span>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {sections.map((section) => (
                <div
                  key={section.id}
                  role="group"
                  aria-label={section.label}
                  className="flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                    <span>{section.label}</span>
                    {section.id === 'transactions' &&
                      isSearchingTransactions && (
                        <span className="text-[10px]">מעדכן…</span>
                      )}
                  </div>
                  {section.items.map((item) => {
                    const itemIndex = indexById.get(item.id) ?? -1
                    const isActive = itemIndex === activeIndex
                    const Icon = item.icon
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          if (el) {
                            itemRefs.current.set(item.id, el)
                          } else {
                            itemRefs.current.delete(item.id)
                          }
                        }}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => {
                          if (itemIndex >= 0) setActiveIndex(itemIndex)
                        }}
                        onClick={item.onSelect}
                        className={cn(
                          'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-start text-sm transition-colors outline-none',
                          isActive
                            ? 'bg-accent text-accent-foreground'
                            : 'text-foreground hover:bg-accent/60',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate font-medium">
                              {item.title}
                            </span>
                            {item.subtitle && (
                              <span className="truncate text-xs text-muted-foreground">
                                {item.subtitle}
                              </span>
                            )}
                          </div>
                        </div>
                        {item.trailing && (
                          <div className="shrink-0">{item.trailing}</div>
                        )}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="flex items-center justify-between gap-3 border-t bg-muted/35 px-3.5 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd
                dir="ltr"
                className="rounded border border-border/80 bg-background px-1 py-0.5 font-mono text-[10px] leading-none"
              >
                ↑↓
              </kbd>
              <span>ניווט</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd
                dir="ltr"
                className="rounded border border-border/80 bg-background px-1 py-0.5 font-mono text-[10px] leading-none"
              >
                Enter
              </kbd>
              <span>בחירה</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd
                dir="ltr"
                className="rounded border border-border/80 bg-background px-1 py-0.5 font-mono text-[10px] leading-none"
              >
                Esc
              </kbd>
              <span>סגירה</span>
            </span>
          </div>
          {query.trim().length < 2 && (
            <span className="hidden sm:inline">
              הקלידו 2+ תווים לחיפוש תנועות
            </span>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
