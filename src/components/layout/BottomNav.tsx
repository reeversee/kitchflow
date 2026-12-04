import { NavLink, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Boxes, House, LayoutGrid, ListChecks, ShoppingCart, type LucideIcon } from 'lucide-react'
import { MODULES, TASK_MODULES } from '@/app/modules'
import { cn } from '@/lib/cn'

interface Tab {
  to: string
  label: string
  icon: LucideIcon
  match: (path: string) => boolean
}

export function BottomNav() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const taskPaths = MODULES.filter((m) => (TASK_MODULES as readonly string[]).includes(m.key)).map(
    (m) => m.path,
  )
  const primary = ['/', '/inventory', '/tasks', '/purchasing', ...taskPaths]

  const tabs: Tab[] = [
    { to: '/', label: t('nav.home'), icon: House, match: (p) => p === '/' },
    {
      to: '/inventory',
      label: t('nav.inventory'),
      icon: Boxes,
      match: (p) => p.startsWith('/inventory'),
    },
    {
      to: '/tasks',
      label: t('nav.tasks'),
      icon: ListChecks,
      match: (p) => p.startsWith('/tasks') || taskPaths.some((tp) => p.startsWith(tp)),
    },
    {
      to: '/purchasing',
      label: t('nav.purchasing'),
      icon: ShoppingCart,
      match: (p) => p.startsWith('/purchasing'),
    },
    {
      to: '/more',
      label: t('nav.more'),
      icon: LayoutGrid,
      match: (p) => !primary.some((x) => (x === '/' ? p === '/' : p.startsWith(x))),
    },
  ]

  return (
    <nav
      aria-label={t('nav.mainNavigation')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-safe backdrop-blur-md lg:hidden print:hidden"
    >
      <ul className="mx-auto flex max-w-lg">
        {tabs.map((tab) => {
          const active = tab.match(pathname)
          const Icon = tab.icon
          return (
            <li key={tab.to} className="flex-1">
              <NavLink
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className="flex h-16 flex-col items-center justify-center gap-1 text-2xs font-semibold"
              >
                <span
                  className={cn(
                    'flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-200',
                    active ? 'bg-primary-soft text-primary-soft-fg' : 'text-muted',
                  )}
                >
                  <Icon className="size-[1.375rem]" strokeWidth={active ? 2.25 : 1.9} aria-hidden />
                </span>
                <span className={active ? 'text-fg' : 'text-muted'}>{tab.label}</span>
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
