import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { CalendarCheck, CalendarClock, History, Plus, Search, X } from 'lucide-react'
import { Alert, Badge, EmptyState, ListSkeleton, SegmentedControl } from '@/components/ui'
import { useCatalog, useCatalogMaps, useProducts } from '@/features/inventory/hooks'
import { useLocalToday } from '@/features/operations/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { fold } from '@/lib/text'
import { useActiveLots, useLotHistory, type Lot } from './api'
import { STATE_ICON, STATE_TONE, formatDay, lotName, useExpiryText } from './display'
import { expiryState, needsAttention, sortByUrgency, sortFefo, useFirstIds } from './logic'

type Tab = 'attention' | 'all' | 'history'

export function ExpiryPage() {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const today = useLocalToday(timezone)
  const [params, setParams] = useSearchParams()
  const tab =
    (['attention', 'all', 'history'] as const).find((x) => x === params.get('tab')) ?? 'attention'
  const query = params.get('q') ?? ''
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const active = useActiveLots()
  const history = useLotHistory(tab === 'history')
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const names = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p.name])),
    [products.data],
  )

  const activeList = active.data ?? []
  const attention = activeList.filter((l) => needsAttention(expiryState(l, today).state))
  const useFirst = useFirstIds(activeList, today)
  const source = tab === 'history' ? history : active
  const base =
    tab === 'attention'
      ? sortByUrgency(attention, today)
      : tab === 'all'
        ? sortFefo(activeList)
        : (history.data ?? [])
  const needle = fold(query.trim())
  const list = needle
    ? base.filter((l) => fold(`${lotName(l, names)} ${l.lot_code ?? ''}`).includes(needle))
    : base

  return (
    <div className="flex flex-col gap-4 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('expiry.title')}</h1>
        <Link
          to="/expiry/new"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-primary-soft px-4 font-semibold text-primary-soft-fg"
        >
          <Plus className="size-[1.125rem]" aria-hidden />
          {t('expiry.new')}
        </Link>
      </header>
      <SegmentedControl
        label={t('expiry.title')}
        hideLabel
        value={tab}
        onChange={(next: Tab) => setParam('tab', next === 'attention' ? null : next)}
        options={[
          {
            value: 'attention',
            label: attention.length
              ? `${t('expiry.tabs.attention')} (${attention.length})`
              : t('expiry.tabs.attention'),
          },
          { value: 'all', label: t('expiry.tabs.all') },
          { value: 'history', label: t('expiry.tabs.history') },
        ]}
      />
      {(base.length > 6 || query) && (
        <label className="relative block">
          <span className="sr-only">{t('expiry.search')}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder={t('expiry.search')}
            enterKeyHint="search"
            autoComplete="off"
            className="h-12 w-full rounded-lg border border-border-strong bg-surface pr-11 pl-11 text-base shadow-xs placeholder:text-subtle focus:border-primary focus:ring-3 focus:ring-primary/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setParam('q', null)}
              aria-label={t('app.close')}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </label>
      )}

      {source.isLoading || products.isLoading ? (
        <ListSkeleton rows={4} />
      ) : source.isError || products.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={
            tab === 'history' ? (
              <History />
            ) : tab === 'attention' && activeList.length ? (
              <CalendarCheck />
            ) : (
              <CalendarClock />
            )
          }
          title={
            query
              ? t('expiry.noMatch')
              : tab === 'history'
                ? t('expiry.emptyHistory')
                : tab === 'attention' && activeList.length
                  ? t('expiry.emptyAttention')
                  : t('expiry.empty')
          }
          body={
            !query && activeList.length === 0 && tab !== 'history'
              ? t('expiry.emptyBody')
              : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {list.map((lot) => (
            <LotRow
              key={lot.id}
              lot={lot}
              today={today}
              name={lotName(lot, names)}
              location={lot.location_id ? maps.locations.get(lot.location_id)?.name : undefined}
              first={useFirst.has(lot.id)}
            />
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">{t('expiry.disclaimer')}</p>
    </div>
  )
}

function LotRow({
  lot,
  today,
  name,
  location,
  first,
}: {
  lot: Lot
  today: string
  name: string
  location: string | undefined
  first: boolean
}) {
  const { t } = useTranslation()
  const { dateLine } = useExpiryText()
  const finished = lot.status !== 'active'
  const { state } = expiryState(lot, today)
  const Icon = STATE_ICON[state]
  return (
    <li>
      <Link
        to={`/expiry/${lot.id}`}
        className={cn(
          'flex min-h-20 flex-col gap-1.5 rounded-lg border bg-surface px-4 py-3 shadow-xs active:bg-surface-2',
          !finished && state === 'expired' ? 'border-danger/50' : 'border-border',
        )}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 font-semibold text-pretty">
            {name}
            {lot.lot_code && <span className="font-normal text-muted"> · {lot.lot_code}</span>}
          </span>
          {finished ? (
            <Badge tone="neutral">{t(`expiry.status.${lot.status}`)}</Badge>
          ) : (
            <Badge tone={STATE_TONE[state]}>
              <Icon className="size-3.5" aria-hidden />
              {t(`expiry.state.${state}`)}
            </Badge>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          {finished ? (
            <span>
              {t(`expiry.dateType.${lot.date_type}`)}: {formatDay(lot.expiry_date, true)}
              {lot.withdrawal_reason && ` · ${t(`expiry.reasons.${lot.withdrawal_reason}`)}`}
            </span>
          ) : (
            <span className={cn(state !== 'ok' && 'font-medium text-fg')}>
              {dateLine(lot, today)}
            </span>
          )}
          {location && (
            <>
              <span aria-hidden>·</span>
              <span>{location}</span>
            </>
          )}
          {lot.opened_on && !finished && (
            <>
              <span aria-hidden>·</span>
              <span>
                {t('expiry.fields.opened')} {formatDay(lot.opened_on)}
              </span>
            </>
          )}
          {first && !finished && <Badge tone="info">{t('expiry.useFirst')}</Badge>}
        </span>
      </Link>
    </li>
  )
}
