import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Pencil, Plus } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Field,
  IconButton,
  Input,
  ListSkeleton,
  Section,
  SegmentedControl,
  Select,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { createCatalogItem, inventoryKeys, updateCatalogItem } from './api'
import { useCatalog } from './hooks'
import { opsKeys, useZones } from '@/features/operations/api'
import type { LocationKind, UnitDimension } from './types'

type Tab = 'categories' | 'locations' | 'units' | 'zones'
const TABLE = {
  categories: 'product_categories',
  locations: 'storage_locations',
  units: 'units',
  zones: 'restaurant_zones',
} as const
const KINDS: LocationKind[] = [
  'cold_room',
  'freezer',
  'fridge',
  'dry_store',
  'prep',
  'service',
  'other',
]

interface Row {
  id: string
  name: string
  archived_at: string | null
  sort_order: number
  kind?: LocationKind
  symbol?: string
  code?: string | null
  dimension?: UnitDimension
}

interface Draft {
  id: string | null
  name: string
  kind: LocationKind
  symbol: string
  dimension: UnitDimension
}

export function CatalogPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { restaurant_id: rid } = useActiveMembership()
  const catalog = useCatalog()
  const zones = useZones()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('categories')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  const rowsFor = (which: Tab): Row[] =>
    (which === 'categories'
      ? catalog.data?.categories
      : which === 'locations'
        ? catalog.data?.locations
        : which === 'zones'
          ? zones.data
          : catalog.data?.units) ?? []
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.catalog(rid) })
    void queryClient.invalidateQueries({ queryKey: opsKeys.zones(rid) })
  }

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const name = d.name.trim()
      const values: Record<string, unknown> =
        tab === 'locations'
          ? { name, kind: d.kind }
          : tab === 'units'
            ? { name, symbol: d.symbol.trim() || name.slice(0, 6) }
            : { name }
      if (d.id) return updateCatalogItem(TABLE[tab], d.id, values)
      const rows = rowsFor(tab)
      const sort_order = Math.max(0, ...rows.map((r) => r.sort_order)) + 10
      return createCatalogItem(TABLE[tab], rid, {
        ...values,
        sort_order,
        ...(tab === 'units'
          ? // Custom units never convert (no factor is asked), so they are always count-like.
            { dimension: 'count', factor_to_si: null, allows_decimals: true }
          : {}),
      })
    },
    onSuccess: () => {
      toast.show(t('inventory.catalogPage.saved'))
      setDraft(null)
      invalidate()
    },
    onError: (e: { code?: string }) =>
      setError(
        e.code === '23505' ? t('inventory.catalogPage.duplicate') : t('inventory.saveError'),
      ),
  })

  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      updateCatalogItem(TABLE[tab], id, {
        archived_at: archived ? new Date().toISOString() : null,
      }),
    onSuccess: () => invalidate(),
    onError: (e: { code?: string }) =>
      toast.show(
        e.code === '23505' ? t('inventory.catalogPage.duplicate') : t('inventory.saveError'),
        { tone: 'error' },
      ),
  })

  if (!can('inventory.manageProducts')) return <ForbiddenPage />

  const rows: Row[] = rowsFor(tab)
  const active = rows.filter((r) => !r.archived_at)
  const archived = rows.filter((r) => r.archived_at)

  const openNew = () => {
    setError(null)
    setDraft({ id: null, name: '', kind: 'other', symbol: '', dimension: 'count' })
  }
  const openEdit = (r: Row) => {
    setError(null)
    setDraft({
      id: r.id,
      name: r.name,
      kind: r.kind ?? 'other',
      symbol: r.symbol ?? '',
      dimension: r.dimension ?? 'count',
    })
  }
  const newLabel =
    tab === 'categories'
      ? t('inventory.catalogPage.newCategory')
      : tab === 'locations'
        ? t('inventory.catalogPage.newLocation')
        : tab === 'zones'
          ? t('inventory.catalogPage.newZone')
          : t('inventory.catalogPage.newUnit')

  const subtitle = (r: Row) =>
    tab === 'locations' && r.kind
      ? t(`inventory.catalogPage.kinds.${r.kind}`)
      : tab === 'units' && r.dimension
        ? `${r.symbol} · ${t(`inventory.catalogPage.dimensions.${r.dimension}`)}`
        : null

  return (
    <div className="flex flex-col gap-5 pb-8">
      <header className="flex items-center gap-2">
        <Link
          to="/inventory"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="flex-1 text-xl font-bold tracking-[-0.02em]">
          {t('inventory.catalogPage.title')}
        </h1>
        <IconButton
          label={newLabel}
          icon={<Plus className="size-6" />}
          onClick={openNew}
          className="-mr-2 text-accent"
        />
      </header>

      <SegmentedControl
        label={t('inventory.catalogPage.title')}
        hideLabel
        value={tab}
        onChange={setTab}
        options={[
          { value: 'categories', label: t('inventory.catalogPage.categories') },
          { value: 'locations', label: t('inventory.catalogPage.locations') },
          { value: 'units', label: t('inventory.catalogPage.units') },
          { value: 'zones', label: t('inventory.catalogPage.zones') },
        ]}
      />

      {catalog.isLoading ? (
        <ListSkeleton />
      ) : (
        <>
          <Section>
            {active.map((r) => (
              <div key={r.id} className="flex min-h-14 items-center gap-2 py-1 pr-2 pl-4">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2 truncate font-medium">
                    {r.name}
                    {tab === 'units' && r.code && (
                      <Badge>{t('inventory.catalogPage.systemUnit')}</Badge>
                    )}
                  </span>
                  {subtitle(r) && (
                    <span className="truncate text-sm text-muted">{subtitle(r)}</span>
                  )}
                </div>
                <IconButton
                  label={t('inventory.catalogPage.rename')}
                  icon={<Pencil className="size-[1.125rem]" />}
                  onClick={() => openEdit(r)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => archive.mutate({ id: r.id, archived: true })}
                >
                  {t('inventory.catalogPage.archive')}
                </Button>
              </div>
            ))}
            <button
              type="button"
              onClick={openNew}
              className="flex min-h-14 w-full items-center gap-3 px-4 font-semibold text-accent hover:bg-surface-2"
            >
              <Plus className="size-5" aria-hidden />
              {newLabel}
            </button>
          </Section>

          {archived.length > 0 && (
            <Section title={t('inventory.catalogPage.archivedSection')}>
              {archived.map((r) => (
                <div key={r.id} className="flex min-h-14 items-center gap-2 py-1 pr-2 pl-4">
                  <span className="flex-1 truncate text-muted">{r.name}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => archive.mutate({ id: r.id, archived: false })}
                  >
                    {t('inventory.catalogPage.restore')}
                  </Button>
                </div>
              ))}
            </Section>
          )}
        </>
      )}

      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? t('inventory.catalogPage.rename') : newLabel}
        closeLabel={t('app.close')}
        footer={
          <Button
            loading={save.isPending}
            disabled={!draft?.name.trim()}
            onClick={() => draft && save.mutate(draft)}
          >
            {t('app.save')}
          </Button>
        }
      >
        {draft && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.name.trim()) save.mutate(draft)
            }}
          >
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label={t('inventory.catalogPage.name')}>
              <Input
                value={draft.name}
                maxLength={tab === 'units' ? 30 : 60}
                autoFocus
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            {tab === 'locations' && (
              <Field label={t('inventory.catalogPage.kind')}>
                <Select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as LocationKind })}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`inventory.catalogPage.kinds.${k}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {tab === 'units' && (
              <div>
                <Field label={t('inventory.catalogPage.symbol')}>
                  <Input
                    value={draft.symbol}
                    maxLength={12}
                    onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </form>
        )}
      </Sheet>
    </div>
  )
}
