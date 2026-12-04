import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  CalendarClock,
  ChefHat,
  ChevronRight,
  ClipboardCheck,
  SprayCan,
  Thermometer,
  type LucideIcon,
} from 'lucide-react'
import { Section } from '@/components/ui'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { summaryAlert, summaryLine, useTodaySummary, type SummaryKey } from './summary'

const ROWS: { key: SummaryKey; to: string; icon: LucideIcon }[] = [
  { key: 'haccp', to: '/haccp', icon: Thermometer },
  { key: 'expiry', to: '/expiry', icon: CalendarClock },
  { key: 'mise_en_place', to: '/mise-en-place', icon: ChefHat },
  { key: 'checklists', to: '/checklists', icon: ClipboardCheck },
  { key: 'cleaning', to: '/cleaning', icon: SprayCan },
]

/** Dashboard block: what is left to do today, with overdue/blocked highlighted. */
export function TodayTasks() {
  const { t } = useTranslation()
  const { moduleEnabled } = useRestaurant()
  const summary = useTodaySummary()
  const rows = ROWS.filter((r) => moduleEnabled(r.key)).filter((r) => {
    // Temperatures and expiry dates appear only once there is something registered.
    const s = summary.of(r.key)
    if (r.key !== 'haccp' && r.key !== 'expiry') return true
    return s && (s.error || s.total > 0 || (s.review ?? 0) > 0)
  })
  if (rows.length === 0 || summary.loading) return null

  return (
    <Section title={t('tasksHub.today')}>
      {rows.map(({ key, to, icon: Icon }) => {
        const s = summary.of(key)!
        const alert = summaryAlert(s)
        return (
          <Link
            key={key}
            to={to}
            className="flex min-h-14 items-center gap-3.5 px-4 py-2 hover:bg-surface-2"
          >
            <Icon className="size-5 text-muted" aria-hidden />
            <span className="flex-1 font-medium">{t(`nav.${key}`)}</span>
            <span className={alert ? 'text-sm font-semibold text-danger' : 'text-sm text-muted'}>
              {summaryLine(t, s)}
            </span>
            <ChevronRight className="size-5 text-subtle" aria-hidden />
          </Link>
        )
      })}
    </Section>
  )
}
