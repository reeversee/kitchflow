import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Settings, UserRound, Users } from 'lucide-react'
import { NAV_GROUP_ORDER, TASK_MODULES, visibleModules, type ModuleDef } from '@/app/modules'
import { Badge, PageHeader, Section } from '@/components/ui'
import { useTodaySummary } from '@/features/operations/summary'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'

function HubRow({
  to,
  icon: Icon,
  label,
  planned,
  detail,
  alert,
}: {
  to: string
  icon: ModuleDef['icon']
  label: string
  planned?: boolean
  detail?: string | null
  alert?: boolean
}) {
  const { t } = useTranslation()
  return (
    <Link
      to={to}
      className="flex min-h-14 items-center gap-3.5 px-4 transition-colors hover:bg-surface-2"
    >
      <Icon className="size-5 text-muted" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col py-2">
        <span className="font-medium text-fg">{label}</span>
        {detail && (
          <span className={alert ? 'text-sm font-medium text-danger' : 'text-sm text-muted'}>
            {detail}
          </span>
        )}
      </span>
      {planned && <Badge>{t('app.comingSoon')}</Badge>}
      <ChevronRight className="size-5 text-subtle" aria-hidden />
    </Link>
  )
}

/** Mobile "Tareas" tab: mise en place, checklists, cleaning. */
export function TasksHubPage() {
  const { t } = useTranslation()
  const m = useActiveMembership()
  const items = visibleModules(m.role, m.enabled_modules).filter((x) =>
    (TASK_MODULES as readonly string[]).includes(x.key),
  )
  const summary = useTodaySummary()
  const detailOf = (key: string) => {
    const s =
      key === 'mise_en_place'
        ? summary.prep
        : key === 'cleaning'
          ? summary.cleaning
          : summary.checklists
    if (summary.loading) return null
    if (summary.error) return t('tasksHub.unavailableLine')
    if (s.overdue > 0) return t('tasksHub.overdueLine', { count: s.overdue })
    if (s.total === 0) return t('tasksHub.nothingLine')
    if (s.pending === 0) return t('tasksHub.allDoneLine')
    return t('tasksHub.pendingLine', { count: s.pending })
  }
  const alertOf = (key: string) => {
    const s =
      key === 'mise_en_place'
        ? summary.prep
        : key === 'cleaning'
          ? summary.cleaning
          : summary.checklists
    return s.overdue > 0
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('nav.tasks')} />
      <Section>
        {items.map((x) => (
          <HubRow
            key={x.key}
            to={x.path}
            icon={x.icon}
            label={t(`nav.${x.key}`)}
            planned={x.status === 'planned'}
            detail={detailOf(x.key)}
            alert={alertOf(x.key)}
          />
        ))}
      </Section>
    </div>
  )
}

/** Mobile "Más" tab: everything not in the bottom bar, grouped, filtered by role and enabled modules. */
export function MorePage() {
  const { t } = useTranslation()
  const m = useActiveMembership()
  const { can } = useRestaurant()
  const inBar = new Set<string>(['home', 'inventory', 'purchasing', ...TASK_MODULES])
  const items = visibleModules(m.role, m.enabled_modules).filter((x) => !inBar.has(x.key))
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('nav.more')} />
      {NAV_GROUP_ORDER.map((group) => {
        const list = items.filter((x) => x.group === group)
        if (!list.length) return null
        return (
          <Section key={group} title={t(`nav.groups.${group}`)}>
            {list.map((x) => (
              <HubRow
                key={x.key}
                to={x.path}
                icon={x.icon}
                label={t(`nav.${x.key}`)}
                planned={x.status === 'planned'}
              />
            ))}
          </Section>
        )
      })}
      <Section title={t('nav.settings')}>
        {can('team.view') && <HubRow to="/team" icon={Users} label={t('nav.team')} />}
        {can('restaurant.configure') && (
          <HubRow to="/settings" icon={Settings} label={t('nav.settings')} />
        )}
        <HubRow to="/profile" icon={UserRound} label={t('nav.profile')} />
      </Section>
    </div>
  )
}
