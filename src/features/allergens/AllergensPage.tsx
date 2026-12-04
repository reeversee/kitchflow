import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Search, Wheat, X } from 'lucide-react'
import { Alert, Badge, EmptyState, ListSkeleton, Select } from '@/components/ui'
import { useProducts } from '@/features/inventory/hooks'
import { fold } from '@/lib/text'
import {
  ALLERGENS,
  statusOf,
  summarize,
  useAllergenProfiles,
  type Allergen,
  type AllergenProfile,
  type AllergenStatus,
} from './api'

/** When filtering by one allergen, unverified products are shown, never hidden as "safe". */
const GROUP_ORDER: readonly AllergenStatus[] = ['contains', 'may_contain', 'pending', 'free']

export function AllergensPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const allergen = ALLERGENS.find((a) => a === params.get('a'))
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const products = useProducts()
  const profiles = useAllergenProfiles()
  const list = useMemo(() => {
    const needle = fold(query.trim())
    return (products.data ?? [])
      .filter((p) => !p.archived_at && (!needle || fold(p.name).includes(needle)))
      .toSorted((a, b) => a.name.localeCompare(b.name))
  }, [products.data, query])

  return (
    <div className="flex flex-col gap-4 pb-4">
      <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('allergens.title')}</h1>
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">{t('allergens.search')}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder={t('allergens.search')}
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
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t('allergens.filter')}</span>
          <Select value={allergen ?? ''} onChange={(e) => setParam('a', e.target.value || null)}>
            <option value="">{t('allergens.filterAll')}</option>
            {ALLERGENS.map((a) => (
              <option key={a} value={a}>
                {t(`allergens.names.${a}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <Alert tone="info">{t('allergens.disclaimer')}</Alert>

      {products.isLoading || profiles.isLoading ? (
        <ListSkeleton rows={5} />
      ) : products.isError || profiles.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Wheat />}
          title={query ? t('allergens.noMatch') : t('allergens.empty')}
        />
      ) : allergen ? (
        GROUP_ORDER.map((status) => {
          const group = list.filter((p) => statusOf(profiles.data?.get(p.id), allergen) === status)
          if (group.length === 0) return null
          return (
            <section key={status} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <StatusBadge status={status} />
                <span className="text-muted">{group.length}</span>
              </h2>
              <ProductList items={group} profiles={profiles.data} />
            </section>
          )
        })
      ) : (
        <ProductList items={list} profiles={profiles.data} />
      )}
    </div>
  )
}

export const STATUS_TONE = {
  contains: 'danger',
  may_contain: 'warning',
  free: 'success',
  pending: 'neutral',
} as const

export function StatusBadge({ status }: { status: AllergenStatus }) {
  const { t } = useTranslation()
  return <Badge tone={STATUS_TONE[status]}>{t(`allergens.status.${status}`)}</Badge>
}

function ProductList({
  items,
  profiles,
}: {
  items: { id: string; name: string }[]
  profiles: Map<string, AllergenProfile> | undefined
}) {
  return (
    <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
      {items.map((p) => (
        <ProductRow key={p.id} id={p.id} name={p.name} profile={profiles?.get(p.id)} />
      ))}
    </ul>
  )
}

function ProductRow({
  id,
  name,
  profile,
}: {
  id: string
  name: string
  profile: AllergenProfile | undefined
}) {
  const { t } = useTranslation()
  const s = summarize(profile)
  const names = (list: readonly Allergen[]) => list.map((a) => t(`allergens.names.${a}`)).join(', ')
  return (
    <li>
      <Link
        to={`/allergens/${id}`}
        className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold">{name}</span>
          {!s.verified ? (
            <span>
              <Badge tone="warning">{t('allergens.unverified')}</Badge>
            </span>
          ) : (
            <span className="flex flex-col gap-0.5 text-sm">
              {s.contains.length > 0 && (
                <span className="font-medium text-danger">
                  {t('allergens.containsLine', { list: names(s.contains) })}
                </span>
              )}
              {s.mayContain.length > 0 && (
                <span className="text-fg">
                  {t('allergens.mayContainLine', { list: names(s.mayContain) })}
                </span>
              )}
              {s.pending > 0 ? (
                <span className="font-medium text-warning">
                  {t('allergens.incomplete', { count: s.pending })}
                </span>
              ) : (
                s.contains.length === 0 &&
                s.mayContain.length === 0 && (
                  <span className="text-muted">{t('allergens.noneDeclared')}</span>
                )
              )}
            </span>
          )}
        </span>
        <ChevronRight className="size-5 shrink-0 text-subtle" aria-hidden />
      </Link>
    </li>
  )
}
