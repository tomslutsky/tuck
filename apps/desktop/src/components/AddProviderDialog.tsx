import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight, ChevronLeft, Plus, Search } from 'lucide-react'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Alert, AlertDescription } from '~/components/ui/alert'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '~/components/ui/field'
import { Input } from '~/components/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '~/components/ui/input-group'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '~/components/ui/item'
import { Spinner } from '~/components/ui/spinner'
import { formatFriendlyError, getProviderDisplayName } from '~/lib/format'
import {
  FEATURED_PROVIDER,
  PROVIDER_KIND_LABELS,
  getProviderKind,
} from '~/lib/providers'
import { useCreateConnection } from '~/lib/trpc'
import type { ProviderDescriptor } from '@famfin/collector'
import type { ConnectionState, ProviderKind } from '~/lib/providers'

interface AddProviderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  providers: Array<ProviderDescriptor>
  existingConnections: Array<ConnectionState>
}

const KIND_ORDER: Array<ProviderKind> = ['bank', 'card', 'club']

export function AddProviderDialog({
  open,
  onOpenChange,
  providers,
  existingConnections,
}: AddProviderDialogProps) {
  const navigate = useNavigate()
  const createConnectionMutation = useCreateConnection()
  const [query, setQuery] = useState('')
  const [selectedProvider, setSelectedProvider] =
    useState<ProviderDescriptor | null>(null)
  const [label, setLabel] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const existingCountByProvider = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of existingConnections) {
      counts.set(
        item.provider.id,
        (counts.get(item.provider.id) ?? 0) + 1,
      )
    }
    return counts
  }, [existingConnections])

  const providerItems = useMemo(() => {
    return providers.map((provider) => ({
      provider,
      displayName: getProviderDisplayName(provider.id, provider.name),
      kind: getProviderKind(provider.id),
      existingCount: existingCountByProvider.get(provider.id) ?? 0,
    }))
  }, [existingCountByProvider, providers])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? providerItems.filter(
          (item) =>
            item.displayName.toLowerCase().includes(q) ||
            item.provider.name.toLowerCase().includes(q) ||
            item.provider.id.toLowerCase().includes(q),
        )
      : providerItems

    // Put Hapoalim first within its group for quick setup.
    return [...list].sort((a, b) => {
      if (a.provider.id === FEATURED_PROVIDER) return -1
      if (b.provider.id === FEATURED_PROVIDER) return 1
      return 0
    })
  }, [providerItems, query])

  const grouped = useMemo(() => {
    return KIND_ORDER.map((kind) => ({
      kind,
      label: PROVIDER_KIND_LABELS[kind],
      items: filtered.filter((item) => item.kind === kind),
    })).filter((group) => group.items.length > 0)
  }, [filtered])

  function resetState() {
    setQuery('')
    setSelectedProvider(null)
    setLabel('')
    setErrorMessage(null)
  }

  async function handleCreateConnection() {
    if (!selectedProvider) return
    setErrorMessage(null)
    try {
      const created = await createConnectionMutation.mutateAsync({
        provider: selectedProvider.id,
        label: label.trim(),
      })
      onOpenChange(false)
      resetState()
      void navigate({
        to: '/connections/$connectionId',
        params: { connectionId: created.id },
      })
    } catch (err) {
      setErrorMessage(
        formatFriendlyError(err, 'יצירת החיבור נכשלה. נסו שוב.'),
      )
    }
  }

  const selectedCount = selectedProvider
    ? (existingCountByProvider.get(selectedProvider.id) ?? 0)
    : 0

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
        if (!nextOpen) resetState()
      }}
    >
      <DialogContent className="sm:max-w-md">
        {selectedProvider ? (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="חזרה לרשימת המוסדות"
                  onClick={() => {
                    setSelectedProvider(null)
                    setLabel('')
                    setErrorMessage(null)
                  }}
                >
                  <ArrowRight />
                </Button>
                <ProviderIcon provider={selectedProvider.id} />
                <DialogTitle>
                  {getProviderDisplayName(
                    selectedProvider.id,
                    selectedProvider.name,
                  )}
                </DialogTitle>
              </div>
              <DialogDescription>
                {selectedCount > 0
                  ? 'הוספת התחברות נוספת לאותו מוסד (למשל של בן/בת זוג). מומלץ לתת תווית מזהה.'
                  : 'ניתן להוסיף תווית אופציונלית (למשל שם בעל הכרטיס) ולאחר מכן להזין פרטי התחברות.'}
              </DialogDescription>
            </DialogHeader>

            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                void handleCreateConnection()
              }}
            >
              <Field>
                <FieldLabel htmlFor="new-connection-label">
                  תווית לחיבור {selectedCount > 0 ? '(מומלץ)' : '(אופציונלי)'}
                </FieldLabel>
                <Input
                  id="new-connection-label"
                  placeholder="למשל: משותף, כרטיס ראשי, בן/בת זוג"
                  maxLength={80}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  autoFocus
                  disabled={createConnectionMutation.isPending}
                />
                <FieldDescription>
                  התווית עוזרת להבדיל בין מספר התחברויות לאותו בנק או כרטיס.
                </FieldDescription>
              </Field>

              {errorMessage && (
                <Alert variant="destructive">
                  <AlertDescription>{errorMessage}</AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSelectedProvider(null)
                    setLabel('')
                    setErrorMessage(null)
                  }}
                  disabled={createConnectionMutation.isPending}
                >
                  חזרה
                </Button>
                <Button
                  type="submit"
                  disabled={createConnectionMutation.isPending}
                >
                  {createConnectionMutation.isPending ? (
                    <Spinner data-icon="inline-start" aria-hidden />
                  ) : (
                    <Plus data-icon="inline-start" />
                  )}
                  המשך להגדרת פרטים
                </Button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>הוספת בנק או כרטיס</DialogTitle>
              <DialogDescription>
                בחרו מוסד פיננסי להגדרת חיבור חדש. ניתן להוסיף יותר מהתחברות אחת
                לאותו מוסד.
              </DialogDescription>
            </DialogHeader>

            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                placeholder="חיפוש בנק או כרטיס אשראי…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoFocus
              />
            </InputGroup>

            <div className="flex max-h-80 flex-col gap-4 overflow-y-auto pe-1">
              {grouped.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  לא נמצאו תוצאות עבור &ldquo;{query}&rdquo;.
                </p>
              ) : (
                grouped.map((group) => (
                  <div key={group.kind} className="flex flex-col gap-1.5">
                    <p className="px-1 text-xs font-medium text-muted-foreground">
                      {group.label}
                    </p>
                    <ItemGroup className="gap-1">
                      {group.items.map((item) => (
                        <Item
                          key={item.provider.id}
                          size="xs"
                          render={
                            <button
                              type="button"
                              className="w-full cursor-pointer text-start hover:bg-muted"
                              onClick={() => {
                                setSelectedProvider(item.provider)
                                setLabel('')
                                setErrorMessage(null)
                              }}
                            />
                          }
                        >
                          <ProviderIcon provider={item.provider.id} />
                          <ItemContent>
                            <ItemTitle>
                              {item.displayName}
                              {item.existingCount > 0 && (
                                <Badge variant="teal">
                                  {item.existingCount === 1
                                    ? 'מחובר · הוסף נוסף'
                                    : `${item.existingCount} חיבורים`}
                                </Badge>
                              )}
                            </ItemTitle>
                            {item.provider.id === FEATURED_PROVIDER &&
                              item.existingCount === 0 && (
                                <ItemDescription>
                                  תומך בשמירת סשן מקומי לצמצום בקשות SMS
                                </ItemDescription>
                              )}
                          </ItemContent>
                          <ItemActions>
                            <ChevronLeft
                              className="size-4 text-muted-foreground"
                              aria-hidden
                            />
                          </ItemActions>
                        </Item>
                      ))}
                    </ItemGroup>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
