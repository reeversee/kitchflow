import { useState } from 'react'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { PanelLeftClose, PanelLeftOpen, Settings, Users } from 'lucide-react'
import { NAV_GROUP_ORDER, visibleModules, type ModuleDef } from '@/app/modules'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { Isotype } from '@/components/ui'
import { cn } from '@/lib/cn'
import { Avatar } from './Avatar'
import { RestaurantSwitcher } from './RestaurantSwitcher'

const COLLAPSE_KEY = 'kitchflow.sidebar.collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

function NavItem({
  to,
  icon: Icon,
  label,
  collapsed,
  planned,
  plannedLabel,
}: {
  to: string
  icon: ModuleDef['icon']
  label: string
  collapsed: boolean
  planned?: boolean
  plannedLabel?: string
}) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={collapsed ? label : planned ? plannedLabel : undefined}
      className={({ isActive }) =>
        cn(
          'group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors duration-150',
          isActive
            ? 'bg-primary-soft text-primary-soft-fg'
            : 'text-muted hover:bg-sunken hover:text-fg',
          collapsed && 'justify-center px-0',
        )
      }
    >
      <Icon className="size-[1.125rem] shrink-0" aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{label}</span>}
      {collapsed && <span className="sr-only">{label}</span>}
    </NavLink>
  )
}

export function Sidebar() {
  const { t } = useTranslation()
  const { active, context, can } = useRestaurant()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  if (!active) return null
  const modules = visibleModules(active.role, active.enabled_modules)

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !c
    })
  }

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-surface-2 lg:flex print:hidden',
        'transition-[width] duration-200 ease-[var(--ease-out-expo)]',
        collapsed ? 'w-[4.25rem]' : 'w-64',
      )}
    >
      <div
        className={cn('flex h-16 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}
      >
        <Isotype className="size-8" />
        {!collapsed && <RestaurantSwitcher className="min-w-0 flex-1 text-[0.9375rem]" />}
      </div>

      <nav
        aria-label={t('nav.mainNavigation')}
        className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-2"
      >
        {NAV_GROUP_ORDER.map((group) => {
          const items = modules.filter((m) => m.group === group)
          if (!items.length) return null
          return (
            <div key={group} className="flex flex-col gap-0.5">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-xs font-medium text-subtle">
                  {t(`nav.groups.${group}`)}
                </p>
              )}
              {items.map((m) => (
                <NavItem
                  key={m.key}
                  to={m.path}
                  icon={m.icon}
                  label={t(`nav.${m.key}`)}
                  collapsed={collapsed}
                  planned={m.status === 'planned'}
                  plannedLabel={t('app.comingSoon')}
                />
              ))}
            </div>
          )
        })}
        <div className="flex flex-col gap-0.5">
          {!collapsed && (
            <p className="px-2.5 pb-1 text-xs font-medium text-subtle">{t('nav.settings')}</p>
          )}
          {can('team.view') && (
            <NavItem to="/team" icon={Users} label={t('nav.team')} collapsed={collapsed} />
          )}
          {can('restaurant.configure') && (
            <NavItem
              to="/settings"
              icon={Settings}
              label={t('nav.settings')}
              collapsed={collapsed}
            />
          )}
        </div>
      </nav>

      <div
        className={cn(
          'flex items-center gap-2 border-t border-border p-3',
          collapsed && 'flex-col',
        )}
      >
        <NavLink
          to="/profile"
          className={({ isActive }) =>
            cn(
              'flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1.5 hover:bg-sunken',
              isActive && 'bg-sunken',
              collapsed && 'flex-none',
            )
          }
          title={t('nav.profile')}
        >
          <Avatar name={context?.profile?.display_name} className="size-8" />
          {!collapsed && (
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold text-fg">
                {context?.profile?.display_name}
              </span>
              <span className="truncate text-xs text-muted">{t(`roles.${active.role}`)}</span>
            </span>
          )}
        </NavLink>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          title={collapsed ? t('nav.expand') : t('nav.collapse')}
          className="inline-flex size-9 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-fg"
        >
          {collapsed ? (
            <PanelLeftOpen className="size-[1.125rem]" />
          ) : (
            <PanelLeftClose className="size-[1.125rem]" />
          )}
        </button>
      </div>
    </aside>
  )
}
