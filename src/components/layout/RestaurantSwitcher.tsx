import { useTranslation } from 'react-i18next'
import { ChevronsUpDown } from 'lucide-react'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'

/** Native select: accessible, thumb-friendly picker on iOS/Android, zero custom popover code. */
export function RestaurantSwitcher({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { context, active, setActive } = useRestaurant()
  const memberships = context?.memberships ?? []
  if (!active) return null

  if (memberships.length < 2) {
    return (
      <span className={cn('truncate font-semibold text-fg', className)}>
        {active.restaurant_name}
      </span>
    )
  }
  return (
    <label className={cn('relative flex min-w-0 items-center', className)}>
      <span className="sr-only">{t('nav.switchRestaurant')}</span>
      <select
        value={active.restaurant_id}
        onChange={(e) => setActive(e.target.value)}
        className="min-h-11 w-full min-w-0 cursor-pointer appearance-none truncate rounded-md bg-transparent py-2 pr-7 pl-0 font-semibold text-fg hover:text-accent focus-visible:outline-2"
      >
        {memberships.map((m) => (
          <option key={m.restaurant_id} value={m.restaurant_id}>
            {m.restaurant_name}
          </option>
        ))}
      </select>
      <ChevronsUpDown
        className="pointer-events-none absolute right-0 size-4 text-muted"
        aria-hidden
      />
    </label>
  )
}
