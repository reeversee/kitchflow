import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Copy,
  Send,
  Settings2,
} from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  IconButton,
  ListSkeleton,
  Section,
  SegmentedControl,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/features/auth/AuthProvider'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { listMembers, teamKeys } from '@/features/team/api'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import { useOperationId } from '@/lib/useOperationId'
import {
  ackScheduleNotices,
  copyScheduleWeek,
  publishScheduleWeek,
  scheduleKeys,
  useScheduleEntries,
  useScheduleNotices,
  useScheduleVisibility,
  useScheduleWeeks,
  type ScheduleEntry,
} from './api'
import {
  addDays,
  addMonths,
  formatDuration,
  hhmm,
  monthGrid,
  shortRests,
  weekDays,
  weekStartOf,
  workedMinutes,
} from './logic'
import { formatDay, formatDayLong, formatMonth, useEntryLabel, useScheduleError } from './display'
import { EntrySheet, type Person } from './EntrySheet'

/** Days without work read differently (with their word, never colour alone). */
const kindTone = (e: ScheduleEntry | undefined) =>
  e?.kind === 'absence' ? 'text-warning' : e && e.kind !== 'shift' ? 'text-info' : undefined

const isDate = (s: string | null): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s))

export function SchedulePage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const lead = can('schedules.manage')
  const { timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const [params, setParams] = useSearchParams()
  const visibility = useScheduleVisibility()
  const showTeam = lead || visibility.data === 'team'
  const tab = showTeam && params.get('tab') === 'team' ? 'team' : 'mine'
  const week = weekStartOf(isDate(params.get('week')) ? params.get('week')! : today)
  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }
  const setWeek = (w: string) => setParam({ week: w === weekStartOf(today) ? null : w, day: null })

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
          {t('schedules.title')}
        </h1>
        {lead && (
          <Link
            to="/schedules/templates"
            aria-label={t('schedules.templates.title')}
            className="inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <Settings2 className="size-5" aria-hidden />
          </Link>
        )}
      </header>

      <Notices />

      {showTeam && (
        <SegmentedControl
          label={t('schedules.title')}
          hideLabel
          value={tab}
          onChange={(next) => setParam({ tab: next === 'team' ? 'team' : null })}
          options={[
            { value: 'mine', label: t('schedules.tabs.mine') },
            { value: 'team', label: t('schedules.tabs.team') },
          ]}
        />
      )}
      {!showTeam && visibility.isSuccess && (
        <p className="text-sm text-muted">{t('schedules.onlyOwn')}</p>
      )}

      {tab === 'mine' ? (
        <MySchedule
          week={week}
          today={today}
          onWeek={setWeek}
          view={params.get('view') === 'month' ? 'month' : 'week'}
          onView={(v) => setParam({ view: v === 'month' ? 'month' : null })}
          month={
            /^\d{4}-\d{2}$/.test(params.get('month') ?? '')
              ? params.get('month')!
              : today.slice(0, 7)
          }
          onMonth={(m) => setParam({ month: m === today.slice(0, 7) ? null : m })}
        />
      ) : (
        <TeamWeek
          week={week}
          today={today}
          onWeek={setWeek}
          day={(() => {
            const d = params.get('day')
            return isDate(d) && weekStartOf(d) === week
              ? d
              : week === weekStartOf(today)
                ? today
                : week
          })()}
          onDay={(d) => setParam({ day: d })}
        />
      )}

      <p className="text-sm text-muted">{t('schedules.disclaimer')}</p>
    </div>
  )
}

function Notices() {
  const { t } = useTranslation()
  const { restaurant_id: rid } = useActiveMembership()
  const queryClient = useQueryClient()
  const notices = useScheduleNotices()
  const ack = useMutation({
    mutationFn: () => ackScheduleNotices(rid),
    onSettled: () => queryClient.invalidateQueries({ queryKey: scheduleKeys.notices(rid) }),
  })
  const list = notices.data ?? []
  if (list.length === 0) return null
  const lines = [
    ...new Set(
      list.map((n) =>
        n.kind === 'published'
          ? t('schedules.noticePublished', { date: formatDay(n.week_start) })
          : n.work_date
            ? t('schedules.noticeChanged', { date: formatDay(n.work_date) })
            : t('schedules.noticeChangedWeek', { date: formatDay(n.week_start) }),
      ),
    ),
  ]
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-info-soft px-4 py-3.5">
      <p className="flex items-center gap-2 font-semibold text-info">
        <BellRing className="size-5" aria-hidden />
        {t('schedules.noticesTitle')}
      </p>
      <ul className="list-disc pl-6 text-sm">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <Button variant="secondary" loading={ack.isPending} onClick={() => ack.mutate()}>
        {t('schedules.noticesOk')}
      </Button>
    </div>
  )
}

function WeekNav({
  week,
  today,
  onWeek,
}: {
  week: string
  today: string
  onWeek: (w: string) => void
}) {
  const { t } = useTranslation()
  const current = week === weekStartOf(today)
  return (
    <div className="flex items-center gap-1">
      <IconButton
        label={t('schedules.prevWeek')}
        icon={<ChevronLeft className="size-5" aria-hidden />}
        onClick={() => onWeek(addDays(week, -7))}
      />
      <p className="flex-1 text-center font-semibold tabular-nums" aria-live="polite">
        {t('schedules.weekRange', {
          from: formatDay(week, { weekday: undefined }),
          to: formatDay(addDays(week, 6), { weekday: undefined }),
        })}
      </p>
      {!current && (
        <Button variant="ghost" onClick={() => onWeek(weekStartOf(today))}>
          {t('schedules.today')}
        </Button>
      )}
      <IconButton
        label={t('schedules.nextWeek')}
        icon={<ChevronRight className="size-5" aria-hidden />}
        onClick={() => onWeek(addDays(week, 7))}
      />
    </div>
  )
}

function MySchedule({
  week,
  today,
  onWeek,
  view,
  onView,
  month,
  onMonth,
}: {
  week: string
  today: string
  onWeek: (w: string) => void
  view: 'week' | 'month'
  onView: (v: 'week' | 'month') => void
  month: string
  onMonth: (m: string) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <SegmentedControl
        label={t('schedules.tabs.mine')}
        hideLabel
        value={view}
        onChange={onView}
        options={[
          { value: 'week', label: t('schedules.views.week') },
          { value: 'month', label: t('schedules.views.month') },
        ]}
      />
      {view === 'week' ? (
        <MyWeek week={week} today={today} onWeek={onWeek} />
      ) : (
        <MyMonth month={month} today={today} onMonth={onMonth} />
      )}
    </>
  )
}

function useMine(entries: ScheduleEntry[] | undefined) {
  const { session } = useAuth()
  const me = session?.user.id
  return useMemo(
    () => new Map((entries ?? []).filter((e) => e.user_id === me).map((e) => [e.work_date, e])),
    [entries, me],
  )
}

function MyWeek({
  week,
  today,
  onWeek,
}: {
  week: string
  today: string
  onWeek: (w: string) => void
}) {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { timezone } = useActiveMembership()
  const entries = useScheduleEntries(week, addDays(week, 6))
  const weeks = useScheduleWeeks(week, week)
  const label = useEntryLabel()
  const mine = useMine(entries.data)
  const published = Boolean(weeks.data?.get(week)?.published_at)
  const total = [...mine.values()]
    .filter((e) => e.kind === 'shift')
    .reduce((sum, e) => sum + workedMinutes(e.work_date, e, timezone), 0)

  return (
    <>
      <WeekNav week={week} today={today} onWeek={onWeek} />
      {entries.isLoading || weeks.isLoading ? (
        <ListSkeleton rows={7} />
      ) : entries.isError || weeks.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <>
          {!published &&
            (can('schedules.manage') ? (
              <Alert tone="warning">{t('schedules.draft')}</Alert>
            ) : (
              <Alert tone="info">{t('schedules.notPublished')}</Alert>
            ))}
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs">
            {weekDays(week).map((d) => {
              const e = mine.get(d)
              return (
                <li
                  key={d}
                  aria-current={d === today ? 'date' : undefined}
                  className={cn(
                    'flex min-h-14 items-center gap-3 px-4 py-2.5',
                    d === today && 'bg-primary-soft/40',
                  )}
                >
                  <span className="w-20 shrink-0 text-sm font-semibold first-letter:uppercase">
                    {formatDay(d, { month: undefined })}
                    {d === today && (
                      <span className="block text-xs font-medium text-accent">
                        {t('schedules.today')}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block font-semibold tabular-nums',
                        !e && 'font-normal text-muted',
                        kindTone(e),
                      )}
                    >
                      {label(e)}
                    </span>
                    {e && (e.station || e.note || e.break_minutes > 0) && (
                      <span className="block text-sm text-muted">
                        {[
                          e.station,
                          e.break_minutes > 0 &&
                            t('schedules.breakShort', { min: e.break_minutes }),
                          e.note,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          {total > 0 && (
            <p className="text-sm text-muted">
              {t('schedules.hoursOf', { time: formatDuration(total) })}
            </p>
          )}
        </>
      )}
    </>
  )
}

function MyMonth({
  month,
  today,
  onMonth,
}: {
  month: string
  today: string
  onMonth: (m: string) => void
}) {
  const { t } = useTranslation()
  const grid = monthGrid(month)
  const from = grid[0]![0]!
  const to = grid.at(-1)!.at(-1)!
  const entries = useScheduleEntries(from, to)
  const label = useEntryLabel()
  const mine = useMine(entries.data)
  const [selected, setSelected] = useState<string | null>(null)
  const shown = selected && selected >= from && selected <= to ? selected : null
  const headers = weekDays(grid[0]![0]!).map((d) =>
    formatDay(d, { day: undefined, month: undefined, weekday: 'narrow' }),
  )

  return (
    <>
      <div className="flex items-center gap-1">
        <IconButton
          label={t('schedules.prevMonth')}
          icon={<ChevronLeft className="size-5" aria-hidden />}
          onClick={() => onMonth(addMonths(month, -1))}
        />
        <p className="flex-1 text-center font-semibold first-letter:uppercase" aria-live="polite">
          {formatMonth(month)}
        </p>
        <IconButton
          label={t('schedules.nextMonth')}
          icon={<ChevronRight className="size-5" aria-hidden />}
          onClick={() => onMonth(addMonths(month, 1))}
        />
      </div>
      {entries.isLoading ? (
        <ListSkeleton rows={5} />
      ) : entries.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <>
          <div role="group" aria-label={formatMonth(month)} className="grid grid-cols-7 gap-1">
            {/* Each day's button says its weekday: the letters are only for the eye. */}
            {headers.map((h, i) => (
              <span
                key={i}
                aria-hidden
                className="pb-1 text-center text-xs font-semibold text-muted uppercase"
              >
                {h}
              </span>
            ))}
            {grid.flat().map((d) => {
              const e = mine.get(d)
              const outside = d.slice(0, 7) !== month
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={shown === d}
                  onClick={() => setSelected(d)}
                  className={cn(
                    'flex min-h-14 flex-col items-center justify-start gap-0.5 rounded-md border px-0.5 py-1 text-center',
                    shown === d
                      ? 'border-fg bg-surface-2'
                      : outside
                        ? 'border-dashed border-border bg-bg text-muted'
                        : 'border-border bg-surface',
                    d === today && 'ring-2 ring-primary',
                  )}
                >
                  <span className="sr-only">{`${formatDayLong(d)}: ${label(e)}`}</span>
                  <span aria-hidden className="text-sm font-semibold tabular-nums">
                    {Number(d.slice(8))}
                  </span>
                  {e && (
                    <span
                      aria-hidden
                      className={cn(
                        'text-[0.6875rem] leading-tight font-semibold tabular-nums',
                        e.kind !== 'shift' ? 'text-info' : outside ? 'text-muted' : 'text-fg',
                      )}
                    >
                      {e.kind === 'shift'
                        ? hhmm(e.start_time)
                        : t(`schedules.kindsShort.${e.kind}`)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {shown && (
            <p className="rounded-xl bg-surface px-4 py-3 shadow-xs" aria-live="polite">
              <span className="block text-sm text-muted first-letter:uppercase">
                {formatDayLong(shown)}
              </span>
              <span className="font-semibold">{label(mine.get(shown))}</span>
              {mine.get(shown)?.station && (
                <span className="text-muted"> · {mine.get(shown)!.station}</span>
              )}
            </p>
          )}
        </>
      )}
    </>
  )
}

function TeamWeek({
  week,
  today,
  onWeek,
  day,
  onDay,
}: {
  week: string
  today: string
  onWeek: (w: string) => void
  day: string
  onDay: (d: string) => void
}) {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const lead = can('schedules.manage')
  const { restaurant_id: rid, timezone } = useActiveMembership()
  // One day either side, so short rests across the week's edges are seen too.
  const entries = useScheduleEntries(addDays(week, -1), addDays(week, 7))
  const weeks = useScheduleWeeks(week, week)
  const members = useQuery({
    queryKey: teamKeys.members(rid),
    queryFn: () => listMembers(rid),
    enabled: lead,
  })
  const inWeek = useMemo(
    () => (entries.data ?? []).filter((e) => e.week_start === week),
    [entries.data, week],
  )
  const ids = [...new Set(inWeek.map((e) => e.user_id))]
  const names = useProfileNames(lead ? [] : ids)
  const label = useEntryLabel()
  const [editing, setEditing] = useState<Person | null>(null)
  const weekRow = weeks.data?.get(week)
  const published = Boolean(weekRow?.published_at)

  const people: Person[] = lead
    ? (members.data ?? [])
        .filter((m) => m.status === 'active')
        .map((m) => ({ user_id: m.user_id, name: m.display_name }))
        .toSorted((a, b) => a.name.localeCompare(b.name))
    : ids
        .map((id) => ({ user_id: id, name: names.data?.get(id) ?? '…' }))
        .toSorted((a, b) => a.name.localeCompare(b.name))
  const byPersonDay = useMemo(
    () => new Map(inWeek.map((e) => [`${e.user_id}|${e.work_date}`, e])),
    [inWeek],
  )
  const dayPeople = lead ? people : people.filter((p) => byPersonDay.has(`${p.user_id}|${day}`))
  const loading = entries.isLoading || weeks.isLoading || (lead && members.isLoading)
  const failed = entries.isError || weeks.isError || members.isError

  return (
    <>
      <WeekNav week={week} today={today} onWeek={onWeek} />
      {loading ? (
        <ListSkeleton rows={6} />
      ) : failed ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <>
          {lead ? (
            <LeadBar
              week={week}
              published={weekRow?.published_at ?? null}
              empty={inWeek.length === 0}
            />
          ) : (
            !published && <Alert tone="info">{t('schedules.notPublished')}</Alert>
          )}
          <div
            className="grid grid-cols-7 gap-1"
            role="group"
            aria-label={t('schedules.views.week')}
          >
            {weekDays(week).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === day}
                onClick={() => onDay(d)}
                className={cn(
                  'flex min-h-14 flex-col items-center justify-center rounded-md border text-sm leading-tight transition-colors duration-150',
                  d === day
                    ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                    : 'border-border-strong bg-surface text-fg hover:bg-surface-2',
                  d === today && d !== day && 'border-primary text-accent',
                )}
              >
                <span className="sr-only">{formatDayLong(d)}</span>
                <span aria-hidden className="text-xs uppercase">
                  {formatDay(d, { day: undefined, month: undefined })}
                </span>
                <span aria-hidden className="text-base font-semibold tabular-nums">
                  {Number(d.slice(8))}
                </span>
              </button>
            ))}
          </div>
          <Section title={formatDayLong(day)}>
            {dayPeople.length === 0 ? (
              <p className="px-4 py-3 text-muted">{t('schedules.noTeam')}</p>
            ) : (
              dayPeople.map((p) => {
                const e = byPersonDay.get(`${p.user_id}|${day}`)
                const body = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{p.name}</span>
                      <span
                        className={cn(
                          'block tabular-nums',
                          e ? 'text-fg' : 'text-muted',
                          kindTone(e),
                        )}
                      >
                        {label(e)}
                        {e?.station && <span className="text-muted"> · {e.station}</span>}
                      </span>
                    </span>
                  </>
                )
                return lead ? (
                  <button
                    key={p.user_id}
                    type="button"
                    onClick={() => setEditing(p)}
                    className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2"
                  >
                    {body}
                    <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
                  </button>
                ) : (
                  <div key={p.user_id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
                    {body}
                  </div>
                )
              })
            )}
          </Section>
          {lead && people.length > 0 && (
            <WeekSummary
              people={people}
              week={week}
              entries={entries.data ?? []}
              timezone={timezone}
            />
          )}
        </>
      )}
      {editing && (
        <EntrySheet
          person={editing}
          date={day}
          week={week}
          entries={inWeek.filter((e) => e.user_id === editing.user_id)}
          weekRevision={weekRow?.revision ?? 0}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function LeadBar({
  week,
  published,
  empty,
}: {
  week: string
  published: string | null
  empty: boolean
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid, timezone } = useActiveMembership()
  const errorMessage = useScheduleError()
  const operationId = useOperationId()
  const [confirm, setConfirm] = useState<'publish' | 'copy' | null>(null)
  // A finished copy retires its id: a later copy into this week is a new operation, while a retry
  // after an unclear failure (lost answer) reuses it.
  const [copies, setCopies] = useState(0)
  const refresh = () => queryClient.invalidateQueries({ queryKey: scheduleKeys.all(rid) })
  const publish = useMutation({
    mutationFn: () => publishScheduleWeek(rid, week),
    onSuccess: () => toast.show(t('schedules.publishedToast')),
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    onSettled: () => {
      setConfirm(null)
      void refresh()
    },
  })
  const copy = useMutation({
    mutationFn: () =>
      copyScheduleWeek(rid, addDays(week, -7), week, operationId(`copy:${week}:${copies}`)),
    onSuccess: (count) => {
      setCopies((n) => n + 1)
      toast.show(t('schedules.copied', { count }))
    },
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    onSettled: () => {
      setConfirm(null)
      void refresh()
    },
  })
  return (
    <div className="flex flex-col gap-2">
      {published ? (
        <p className="text-sm text-muted">
          <Badge tone="success">
            {t('schedules.publishedOn', { date: formatDateTime(published, timezone) })}
          </Badge>
        </p>
      ) : (
        <Alert tone="warning">{t('schedules.draft')}</Alert>
      )}
      <div className={cn('grid gap-2', !published && empty && 'grid-cols-2')}>
        {empty && (
          <Button variant="secondary" onClick={() => setConfirm('copy')}>
            <Copy className="size-[1.125rem]" aria-hidden />
            {t('schedules.copyPrev')}
          </Button>
        )}
        {!published && (
          <Button onClick={() => setConfirm('publish')}>
            <Send className="size-[1.125rem]" aria-hidden />
            {t('schedules.publish')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'copy' ? t('schedules.copyPrev') : t('schedules.publish')}
        body={
          confirm === 'copy'
            ? t('schedules.copyConfirm', {
                from: formatDay(addDays(week, -7), { weekday: undefined }),
              })
            : t('schedules.publishConfirm')
        }
        confirmLabel={confirm === 'copy' ? t('schedules.copyPrev') : t('schedules.publish')}
        loading={publish.isPending || copy.isPending}
        onConfirm={() => (confirm === 'copy' ? copy.mutate() : publish.mutate())}
        onClose={() => setConfirm(null)}
      />
    </div>
  )
}

function WeekSummary({
  people,
  week,
  entries,
  timezone,
}: {
  people: Person[]
  week: string
  /** The week plus a day either side (rest across the edges). */
  entries: ScheduleEntry[]
  timezone: string
}) {
  const { t } = useTranslation()
  return (
    <Section title={t('schedules.summary')}>
      {people.map((p) => {
        const mine = entries.filter((e) => e.user_id === p.user_id)
        const minutes = mine
          .filter((e) => e.kind === 'shift' && e.week_start === week)
          .reduce((sum, e) => sum + workedMinutes(e.work_date, e, timezone), 0)
        const last = addDays(week, 6)
        const rests = shortRests(mine, timezone).filter(
          (r) => (r.from >= week && r.from <= last) || (r.to >= week && r.to <= last),
        )
        return (
          <div key={p.user_id} className="flex flex-col gap-1 px-4 py-2.5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{p.name}</span>
              <span className="text-sm text-muted tabular-nums">
                {t('schedules.weekTotal', { time: formatDuration(minutes) })}
              </span>
            </span>
            {rests.map((r) => (
              <span key={r.from} className="flex items-center gap-1.5 text-sm text-warning">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                {t('schedules.shortRest', {
                  from: formatDay(r.from, { month: undefined }),
                  to: formatDay(r.to, { month: undefined }),
                  time: formatDuration(Math.max(0, r.restMinutes)),
                })}
              </span>
            ))}
          </div>
        )
      })}
    </Section>
  )
}
