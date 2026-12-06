import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CheckCircle2, PartyPopper } from 'lucide-react'
import { Alert, Button, Chip, EmptyState, ListSkeleton } from '@/components/ui'
import { SyncMark } from '@/features/offline/SyncStatus'
import { cn } from '@/lib/cn'
import { useCatalog, useCatalogMaps, useProducts, useQuickStatusMutation } from './hooks'
import { StockSheet } from './StockSheet'
import { LevelGauge } from './StatusVisuals'
import { formatQuantity } from './stock'
import type { ProductWithStock, StockStatus } from './types'

const CHOICES: Exclude<StockStatus, 'unknown'>[] = ['ok', 'low', 'out']

const CHOICE_STYLE: Record<Exclude<StockStatus, 'unknown'>, { on: string; off: string }> = {
  ok: { on: 'bg-success text-on-state border-success dark:text-[#0a1f10]', off: 'text-success' },
  low: { on: 'bg-warning text-on-state border-warning dark:text-[#1a1408]', off: 'text-warning' },
  out: { on: 'bg-danger text-on-state border-danger dark:text-[#1f0b0b]', off: 'text-danger' },
}

/**
 * Walk-the-kitchen review: pick a zone, tap one big button per product. Each tap is saved
 * immediately (with undo). Progress counts products confirmed in this session.
 */
export function QuickReviewPage() {
  const { t, i18n } = useTranslation()
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const quick = useQuickStatusMutation()
  const [locationId, setLocationId] = useState<string>('')
  const [pendingOnly, setPendingOnly] = useState(false)
  const [reviewed, setReviewed] = useState<Set<string>>(() => new Set())
  const [counting, setCounting] = useState<ProductWithStock | null>(null)

  const locations = (catalog.data?.locations ?? []).filter((l) => !l.archived_at)
  const inZone = useMemo(
    () =>
      (products.data ?? [])
        .filter((p) => !locationId || p.default_location_id === locationId)
        .toSorted((a, b) => a.name.localeCompare(b.name, i18n.language)),
    [products.data, locationId, i18n.language],
  )
  const visible = pendingOnly ? inZone.filter((p) => !reviewed.has(p.id)) : inZone
  const done = inZone.filter((p) => reviewed.has(p.id)).length
  const total = inZone.length

  const markReviewed = (id: string) => setReviewed((prev) => new Set(prev).add(id))

  return (
    <div className="flex flex-col gap-4 pb-8">
      <header className="flex items-center gap-2">
        <Link
          to="/inventory"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold tracking-[-0.02em]">
            {t('inventory.reviewMode.title')}
          </h1>
          <p className="text-sm text-muted">{t('inventory.reviewMode.subtitle')}</p>
        </div>
      </header>

      <div className="sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-20 -mx-4 flex flex-col gap-3 bg-bg/95 px-4 pt-1 pb-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
        <div className="flex items-center gap-3">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            aria-label={t('inventory.reviewMode.progress', { done, total })}
            className="h-2 flex-1 overflow-hidden rounded-full bg-border"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-[var(--ease-out-expo)]"
              style={{ width: total ? `${(done / total) * 100}%` : '0%' }}
            />
          </div>
          <span className="text-sm font-semibold tabular-nums">
            {t('inventory.reviewMode.progress', { done, total })}
          </span>
        </div>
        <div
          role="group"
          aria-label={t('inventory.reviewMode.location')}
          className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          <Chip selected={!locationId} onClick={() => setLocationId('')}>
            {t('inventory.filters.allLocations')}
          </Chip>
          {locations.map((l) => (
            <Chip key={l.id} selected={locationId === l.id} onClick={() => setLocationId(l.id)}>
              {l.name}
            </Chip>
          ))}
        </div>
        <Chip
          selected={pendingOnly}
          onClick={() => setPendingOnly((v) => !v)}
          className="self-start"
        >
          {t('inventory.reviewMode.pendingOnly')}
        </Chip>
      </div>

      {products.isLoading ? (
        <ListSkeleton rows={5} />
      ) : products.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : total === 0 ? (
        <EmptyState title={t('inventory.reviewMode.empty')} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<PartyPopper />}
          title={t('inventory.reviewMode.allDone')}
          body={t('inventory.reviewMode.allDoneBody')}
          action={
            <Link
              to="/"
              className="inline-flex h-11 items-center rounded-md bg-primary px-5 font-semibold text-primary-fg"
            >
              {t('inventory.reviewMode.finish')}
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {visible.map((p) => {
            const isDone = reviewed.has(p.id)
            return (
              <li
                key={p.id}
                className={cn(
                  'rounded-xl bg-surface p-3 shadow-xs transition-colors [contain-intrinsic-size:auto_7.5rem] [content-visibility:auto]',
                  isDone && 'ring-1 ring-success/40 ring-inset',
                )}
              >
                <div className="flex items-center gap-2 px-1 pb-2.5">
                  {isDone ? (
                    <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
                  ) : (
                    <LevelGauge status={p.status} className="shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  <SyncMark state={p.sync} />
                  {p.tracking_mode === 'exact' && (
                    <span className="text-sm text-muted tabular-nums">
                      {p.status === 'unknown'
                        ? '—'
                        : formatQuantity(p.quantity, maps.units.get(p.base_unit_id), i18n.language)}
                    </span>
                  )}
                </div>
                {p.tracking_mode === 'quick' ? (
                  <div role="group" aria-label={p.name} className="grid grid-cols-3 gap-2">
                    {CHOICES.map((s) => {
                      const selected = p.quick_status === s
                      return (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            // Counted once the server confirmed it, or once it is saved on the
                            // device (then shown as pending until it is sent).
                            quick.mutate(
                              { product: p, status: s },
                              { onSuccess: () => markReviewed(p.id) },
                            )
                          }}
                          className={cn(
                            'flex min-h-12 items-center justify-center rounded-md border px-1 text-center text-sm leading-tight font-semibold text-balance transition-colors duration-150 active:scale-[0.98]',
                            selected
                              ? CHOICE_STYLE[s].on
                              : `border-border-strong bg-surface ${CHOICE_STYLE[s].off}`,
                          )}
                        >
                          {t(`inventory.status.${s}`)}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    block
                    onClick={() => {
                      setCounting(p)
                    }}
                  >
                    {t('inventory.reviewMode.countAction')}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <StockSheet
        product={counting}
        initialType="count"
        onSaved={() => counting && markReviewed(counting.id)}
        onClose={() => setCounting(null)}
      />
    </div>
  )
}
