import { useTranslation } from 'react-i18next'
import { CalendarClock, ChefHat, ClipboardCheck, SprayCan, Thermometer } from 'lucide-react'
import { MODULES } from '@/app/modules'
import { ListRow, ModuleIcon, ProgressBar, ProgressRing, Section } from '@/components/ui'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { summaryAlert, summaryLine, useTodaySummary, type SummaryKey } from './summary'

const ROWS: { key: SummaryKey; to: string; icon: typeof Thermometer }[] = [
  { key: 'haccp', to: '/haccp', icon: Thermometer },
  { key: 'expiry', to: '/expiry', icon: CalendarClock },
  { key: 'mise_en_place', to: '/mise-en-place', icon: ChefHat },
  { key: 'checklists', to: '/checklists', icon: ClipboardCheck },
  { key: 'cleaning', to: '/cleaning', icon: SprayCan },
]

// Expiry dates are watched, not "done": they stay out of the day's progress count.
const COUNTED: readonly SummaryKey[] = ['haccp', 'mise_en_place', 'checklists', 'cleaning']

const toneOf = (key: SummaryKey) => MODULES.find((m) => m.key === key)?.tone ?? 'neutral'

/**
 * Dashboard "Hoy": how far the day has gone (one ring, real counts) and what is left per module,
 * overdue or blocked highlighted in words.
 */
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

  const counted = rows
    .filter((r) => COUNTED.includes(r.key))
    .map((r) => summary.of(r.key))
    .filter((s) => s && !s.error)
  const total = counted.reduce((n, s) => n + (s?.total ?? 0), 0)
  const done = counted.reduce((n, s) => n + (s?.done ?? 0), 0)
  const late = counted.reduce((n, s) => n + (s?.overdue ?? 0), 0)
  // Everything not finished yet, including temperature checks scheduled for later today.
  const pending = Math.max(0, total - done)

  return (
    <Section title={t('tasksHub.today')}>
      {total > 0 && (
        <div className="flex items-center gap-4 px-4 py-4">
          <ProgressRing
            value={done}
            max={total}
            label={t('dashboard.progressLabel')}
            size={60}
            tone={pending === 0 ? 'success' : 'primary'}
          >
            <span className="text-sm font-bold tabular-nums">
              {Math.round((done / total) * 100)}%
            </span>
          </ProgressRing>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-lg font-semibold tabular-nums">
              {pending === 0
                ? t('dashboard.progressAllDone')
                : t('dashboard.progressTitle', { done, total })}
            </p>
            {pending > 0 && (
              <p className="text-sm text-muted tabular-nums">
                {t('dashboard.progressLeft', { count: pending })}
                {late > 0 && (
                  <span className="font-semibold text-danger">
                    {' · '}
                    {t('dashboard.progressLate', { count: late })}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>
      )}
      {rows.map(({ key, to, icon }) => {
        const s = summary.of(key)!
        const alert = summaryAlert(s)
        const counts = COUNTED.includes(key) && !s.error && s.total > 0
        return (
          <ListRow
            key={key}
            to={to}
            leading={<ModuleIcon icon={icon} tone={toneOf(key)} />}
            title={t(`nav.${key}`)}
            detail={summaryLine(t, s)}
            detailTone={alert ? 'danger' : 'muted'}
            trailing={
              counts ? (
                <ProgressBar
                  value={s.done}
                  max={s.total}
                  label={t(`nav.${key}`)}
                  tone={s.done === s.total ? 'success' : 'primary'}
                  className="w-14 shrink-0"
                />
              ) : undefined
            }
          />
        )
      })}
    </Section>
  )
}
