import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CheckCircle2, Pencil, Thermometer, TriangleAlert } from 'lucide-react'
import { Alert, Badge, Button, EmptyState, ListSkeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatLongDate, formatTime } from '@/lib/format'
import { useEquipment, useEquipmentHistory, type TemperatureRecord } from './api'
import { recordedLate } from './export'
import { RecordSheet } from './RecordSheet'
import { formatRange, formatTemp, localParts } from './slots'

type Target = Parameters<typeof RecordSheet>[0]['target']

export function EquipmentDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const { session } = useAuth()
  const me = session?.user.id
  const equipment = useEquipment()
  const history = useEquipmentHistory(id)
  const eq = equipment.data?.find((e) => e.id === id)
  const [target, setTarget] = useState<Target>(null)

  const records = useMemo(() => history.data?.records ?? [], [history.data])
  const actions = useMemo(() => history.data?.actions ?? [], [history.data])
  const names = useProfileNames([
    ...records.map((r) => r.recorded_by),
    ...actions.flatMap((a) => [a.created_by, a.reviewed_by]),
  ])
  const correctedBy = useMemo(
    () => new Map(records.filter((r) => r.corrects_id).map((r) => [r.corrects_id!, r])),
    [records],
  )
  const days = useMemo(() => {
    const by = new Map<string, TemperatureRecord[]>()
    for (const r of records) {
      const d = localParts(new Date(r.measured_at), timezone).date
      by.set(d, [...(by.get(d) ?? []), r])
    }
    return [...by.entries()]
  }, [records, timezone])

  if (equipment.isLoading) return <ListSkeleton rows={4} />
  if (!eq)
    return (
      <EmptyState
        icon={<Thermometer />}
        title={t('states.notFoundTitle')}
        action={
          <Link to="/haccp" className="font-semibold text-accent">
            {t('app.back')}
          </Link>
        }
      />
    )

  const name = (uid: string | null) => (uid && names.data?.get(uid)) || t('incidents.someone')

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-start gap-2">
        <Link
          to="/haccp"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col pt-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em]">{eq.name}</h1>
          <p className="text-sm text-muted">
            {t(`haccp.types.${eq.type}`)} · {formatRange(eq.min_temp, eq.max_temp, i18n.language)}
          </p>
        </div>
        {can('haccp.configure') && (
          <Link
            to={`/haccp/equipment/${eq.id}/edit`}
            aria-label={t('haccp.editEquipment')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <Pencil className="size-5" aria-hidden />
          </Link>
        )}
      </header>

      {eq.active && !eq.archived_at && (
        <Button
          size="lg"
          block
          icon={<Thermometer className="size-5" />}
          onClick={() => setTarget({ mode: 'record', equipment: eq })}
        >
          {t('haccp.record')}
        </Button>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-sm font-semibold">{t('haccp.history')}</h2>
        {history.isLoading ? (
          <ListSkeleton rows={4} />
        ) : history.isError ? (
          <Alert tone="danger" title={t('states.errorTitle')} />
        ) : records.length === 0 ? (
          <p className="px-1 text-sm text-muted">{t('haccp.noReadings')}</p>
        ) : (
          days.map(([day, list]) => (
            <div key={day} className="flex flex-col gap-1.5">
              <h3 className="px-1 text-xs font-semibold text-muted uppercase">
                {formatLongDate(new Date(`${day}T12:00:00Z`), 'UTC')}
              </h3>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
                {list.map((r) => {
                  const superseded = correctedBy.has(r.id)
                  const action =
                    r.id === r.root_id ? actions.find((a) => a.record_id === r.id) : null
                  const canCorrect = !superseded && (r.recorded_by === me || can('haccp.review'))
                  return (
                    <li key={r.id} className="flex flex-col gap-1.5 px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={cn(
                            'text-lg font-semibold tabular-nums',
                            superseded && 'text-muted line-through decoration-1',
                            !superseded && !r.in_range && 'text-danger',
                          )}
                        >
                          {formatTemp(r.value, i18n.language)}
                        </span>
                        {superseded ? (
                          <Badge>{t('haccp.corrected')}</Badge>
                        ) : r.in_range ? (
                          <Badge tone="success">
                            <CheckCircle2 className="size-3.5" aria-hidden />
                            {t('haccp.inRange')}
                          </Badge>
                        ) : (
                          <Badge tone="danger">
                            <TriangleAlert className="size-3.5" aria-hidden />
                            {t('haccp.outOfRange')}
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted">
                        {t('haccp.by', {
                          name: name(r.recorded_by),
                          time: formatTime(r.measured_at, timezone),
                        })}
                        {/* Taken without connection and sent later: always visible. */}
                        {recordedLate(r, timezone)
                          ? ` · ${t('haccp.recordedLate', { time: formatTime(r.created_at, timezone) })}`
                          : ''}
                        {r.notes ? ` · ${r.notes}` : ''}
                      </p>
                      {r.corrects_id && (
                        <p className="text-sm">
                          {t('haccp.correctionOf', {
                            value: formatTemp(
                              records.find((x) => x.id === r.corrects_id)?.value ?? r.value,
                              i18n.language,
                            ),
                            reason: r.correction_reason,
                          })}
                        </p>
                      )}
                      {action && (
                        <div className="flex flex-col gap-1 rounded-md bg-surface-2 px-3 py-2 text-sm">
                          <span>
                            <span className="font-semibold">{t('haccp.action')} </span>
                            {action.action}
                          </span>
                          <span className="text-muted">
                            {action.status === 'reviewed'
                              ? `${t('haccp.reviewed', { name: name(action.reviewed_by) })}${action.review_note ? ` · ${action.review_note}` : ''}`
                              : t('haccp.pendingReview')}
                          </span>
                        </div>
                      )}
                      {canCorrect && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="self-start"
                          onClick={() =>
                            setTarget({
                              mode: 'correct',
                              equipment: eq,
                              record: r,
                              hasAction: actions.some((a) => a.record_id === r.root_id),
                            })
                          }
                        >
                          {t('haccp.correct')}
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))
        )}
      </section>
      <RecordSheet target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
