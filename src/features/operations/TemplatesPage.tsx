import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react'
import type { TFunction } from 'i18next'
import { Badge, EmptyState, ListSkeleton } from '@/components/ui'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { formatDeliveryDays } from '@/features/purchasing/format'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useTemplates, useZones, type ChecklistTemplate } from './api'

export function scheduleLabel(
  tpl: Pick<ChecklistTemplate, 'frequency' | 'weekdays' | 'month_day' | 'once_date' | 'due_time'>,
  t: TFunction,
): string {
  const base =
    tpl.frequency === 'weekly'
      ? formatDeliveryDays(tpl.weekdays, t)
      : tpl.frequency === 'monthly'
        ? `${t('operations.frequency.monthly')} · ${tpl.month_day}`
        : tpl.frequency === 'once'
          ? (tpl.once_date ?? '')
          : t('operations.frequency.daily')
  return tpl.due_time ? `${base} · ${tpl.due_time.slice(0, 5)}` : base
}

export function TemplatesPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const cleaning = params.get('kind') === 'cleaning'
  const { can } = useRestaurant()
  const templates = useTemplates()
  const zones = useZones()
  if (!can('purchasing.confirmOrder')) return <ForbiddenPage />
  const zoneName = new Map((zones.data ?? []).map((z) => [z.id, z.name]))
  const list = (templates.data ?? []).filter((tpl) => (tpl.kind === 'cleaning') === cleaning)
  const back = cleaning ? '/cleaning' : '/checklists'

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to={back}
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="flex-1 text-xl font-bold tracking-[-0.02em]">
          {cleaning ? t('cleaning.title') : t('checklists.title')} · {t('checklists.templates')}
        </h1>
        <Link
          to={`/checklists/templates/new${cleaning ? '?kind=cleaning' : ''}`}
          aria-label={cleaning ? t('cleaning.newTemplate') : t('checklists.newTemplate')}
          className="-mr-2 inline-flex size-11 items-center justify-center rounded-md text-accent hover:bg-surface-2"
        >
          <Plus className="size-6" aria-hidden />
        </Link>
      </header>
      {templates.isLoading ? (
        <ListSkeleton rows={3} />
      ) : list.length === 0 ? (
        <EmptyState
          title={cleaning ? t('cleaning.empty') : t('checklists.empty')}
          body={cleaning ? t('cleaning.emptyBody') : t('checklists.emptyBody')}
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
          {list.map((tpl) => (
            <li key={tpl.id}>
              <Link
                to={`/checklists/templates/${tpl.id}`}
                className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 truncate font-semibold">
                    <span className="truncate">{tpl.name}</span>
                    {!tpl.active && <Badge>{t('templateForm.paused')}</Badge>}
                  </span>
                  <span className="truncate text-sm text-muted">
                    {[
                      cleaning ? null : t(`operations.kinds.${tpl.kind}`),
                      tpl.zone_id ? zoneName.get(tpl.zone_id) : null,
                      scheduleLabel(tpl, t),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="text-sm text-muted tabular-nums">{tpl.items.length}</span>
                <ChevronRight className="size-5 text-subtle" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
