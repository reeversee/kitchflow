import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { Isotype } from '@/components/ui'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { Avatar } from './Avatar'
import { RestaurantSwitcher } from './RestaurantSwitcher'

export function TopBar() {
  const { t } = useTranslation()
  const { context } = useRestaurant()
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg/90 pt-safe backdrop-blur-md lg:hidden print:hidden">
      <div className="flex h-14 items-center gap-3 px-4">
        <Link
          to="/"
          aria-label={t('nav.home')}
          className="-ml-1.5 inline-flex size-11 shrink-0 items-center justify-center"
        >
          <Isotype className="size-8" title="" />
        </Link>
        <RestaurantSwitcher className="min-w-0 flex-1 text-[0.9375rem]" />
        <NotificationBell />
        <Link to="/profile" className="-mr-1 rounded-full p-1">
          <span className="sr-only">{t('nav.profile')}</span>
          <Avatar name={context?.profile?.display_name} className="size-8" />
        </Link>
      </div>
    </header>
  )
}
