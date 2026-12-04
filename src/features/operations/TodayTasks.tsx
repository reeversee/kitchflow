import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChefHat, ChevronRight, ClipboardCheck, SprayCan, type LucideIcon } from 'lucide-react'
import { Section } from '@/components/ui'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useTodaySummary, type ModuleSummary } from './summary'

/** Dashboard block: what is left to do today, with overdue/blocked highlighted. */
export function TodayTasks() {
  const { t } = useTranslation()
  const { moduleEnabled } = useRestaurant()
  const summary = useTodaySummary()
  const rows: { key: string; to: string; icon: LucideIcon; label: string; s: ModuleSummary }[] = [
    {
      key: 'mise_en_place',
      to: '/mise-en-place',
      icon: ChefHat,
      label: t('nav.mise_en_place'),
      s: summary.prep,
    },
    {
      key: 'checklists',
      to: '/checklists',
      icon: ClipboardCheck,
      label: t('nav.checklists'),
      s: summary.checklists,
    },
    {
      key: 'cleaning',
      to: '/cleaning',
      icon: SprayCan,
      label: t('nav.cleaning'),
      s: summary.cleaning,
    },
  ].filter((r) => moduleEnabled(r.key as 'mise_en_place' | 'checklists' | 'cleaning'))
  if (rows.length === 0 || summary.loading) return null

  return (
    <Section title={t('tasksHub.today')}>
      {rows.map(({ key, to, icon: Icon, label, s }) => {
        const detail = summary.error
          ? t('tasksHub.unavailableLine')
          : s.overdue > 0
            ? t('tasksHub.overdueLine', { count: s.overdue })
            : s.total === 0
              ? t('tasksHub.nothingLine')
              : s.pending === 0
                ? t('tasksHub.allDoneLine')
                : t('tasksHub.pendingLine', { count: s.pending })
        return (
          <Link
            key={key}
            to={to}
            className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-surface-2"
          >
            <Icon className="size-5 text-muted" aria-hidden />
            <span className="flex-1 font-medium">{label}</span>
            <span
              className={
                summary.error || s.overdue > 0
                  ? 'text-sm font-semibold text-danger'
                  : 'text-sm text-muted'
              }
            >
              {detail}
            </span>
            <ChevronRight className="size-5 text-subtle" aria-hidden />
          </Link>
        )
      })}
    </Section>
  )
}
