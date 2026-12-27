import { CreditCard, Gift, Landmark } from 'lucide-react'
import { ItemMedia } from '~/components/ui/item'
import { cn } from '~/lib/utils'
import { getProviderKind } from '~/lib/providers'
import type { RawIngestionProvider } from '@famfin/collector'

const KIND_ICONS = {
  bank: Landmark,
  card: CreditCard,
  club: Gift,
} as const

export function ProviderIcon({
  provider,
  size = 'default',
}: {
  provider: RawIngestionProvider
  size?: 'default' | 'lg'
}) {
  const Icon = KIND_ICONS[getProviderKind(provider)]
  return (
    <ItemMedia
      variant="icon"
      className={cn(
        'rounded-lg bg-muted text-muted-foreground',
        size === 'lg' ? 'size-11' : 'size-9',
      )}
    >
      <Icon aria-hidden />
    </ItemMedia>
  )
}
