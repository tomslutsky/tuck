import { useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ChevronLeft, Search } from 'lucide-react'
import { ProviderIcon } from '~/components/ProviderIcon'
import { Badge } from '~/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog'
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
import {
  FEATURED_PROVIDER,
  PROVIDER_KIND_LABELS


} from '~/lib/providers'
import type {ProviderKind, ProviderState} from '~/lib/providers';

interface AddProviderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  providers: Array<ProviderState>
}

const KIND_ORDER: Array<ProviderKind> = ['bank', 'card', 'club']

export function AddProviderDialog({
  open,
  onOpenChange,
  providers,
}: AddProviderDialogProps) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q
      ? providers.filter(
          (item) =>
            item.displayName.toLowerCase().includes(q) ||
            item.provider.name.toLowerCase().includes(q) ||
            item.provider.id.toLowerCase().includes(q),
        )
      : providers

    // Put Hapoalim first within its group for quick setup.
    return [...list].sort((a, b) => {
      if (a.provider.id === FEATURED_PROVIDER) return -1
      if (b.provider.id === FEATURED_PROVIDER) return 1
      return 0
    })
  }, [providers, query])

  const grouped = useMemo(() => {
    return KIND_ORDER.map((kind) => ({
      kind,
      label: PROVIDER_KIND_LABELS[kind],
      items: filtered.filter((item) => item.kind === kind),
    })).filter((group) => group.items.length > 0)
  }, [filtered])

  function handleSelect(providerId: string) {
    onOpenChange(false)
    setQuery('')
    void navigate({ to: '/providers/$providerId', params: { providerId } })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
        if (!nextOpen) setQuery('')
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>הוספת בנק או כרטיס</DialogTitle>
          <DialogDescription>
            בחרו מוסד פיננסי להגדרת פרטי התחברות מקומיים.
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
                          onClick={() => handleSelect(item.provider.id)}
                        />
                      }
                    >
                      <ProviderIcon provider={item.provider.id} />
                      <ItemContent>
                        <ItemTitle>
                          {item.displayName}
                          {item.isActive && (
                            <Badge variant="teal">מוגדר</Badge>
                          )}
                        </ItemTitle>
                        {item.provider.id === FEATURED_PROVIDER &&
                          !item.isActive && (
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
      </DialogContent>
    </Dialog>
  )
}
