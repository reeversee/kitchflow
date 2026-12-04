import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BookOpen, ChevronRight, Plus, Search, Star } from 'lucide-react'
import { Alert, Badge, Chip, EmptyState, Input, ListSkeleton } from '@/components/ui'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { fold } from '@/lib/text'
import { useRecipeFavorites, type RecipeSummary } from './api'
import { changedSinceReview } from './logic'
import { suggestionFor, totalMinutes, useRecipeContext } from './display'

type Filter = 'all' | 'favorites' | 'base' | 'archived'

export function RecipesPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const lead = can('recipes.manage')
  const [params, setParams] = useSearchParams()
  const ctx = useRecipeContext()
  const favorites = useRecipeFavorites()
  const search = params.get('q') ?? ''
  const filter: Filter =
    (['favorites', 'base', 'archived'] as const).find((f) => f === params.get('show')) ?? 'all'
  const category = params.get('category')
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const active = ctx.recipes.filter((r) => !r.archived_at)
  const categories = useMemo(
    () =>
      [
        ...new Set(ctx.recipes.filter((r) => !r.archived_at).flatMap((r) => r.category ?? [])),
      ].toSorted((a, b) => a.localeCompare(b)),
    [ctx.recipes],
  )
  const needle = fold(search.trim())
  const visible = ctx.recipes.filter((r) => {
    if (filter === 'archived' ? !r.archived_at : r.archived_at) return false
    if (filter === 'favorites' && !favorites.data?.has(r.id)) return false
    if (filter === 'base' && !r.is_base) return false
    if (category && r.category !== category) return false
    if (needle && !fold(`${r.name} ${r.category ?? ''}`).includes(needle)) return false
    return true
  })

  return (
    <div className="flex flex-col gap-4 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">{t('recipes.title')}</h1>
        {lead && (
          <Link
            to="/recipes/new"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-primary-soft px-4 font-semibold text-primary-soft-fg"
          >
            <Plus className="size-[1.125rem]" aria-hidden />
            {t('recipes.new')}
          </Link>
        )}
      </header>

      {ctx.isLoading || favorites.isLoading ? (
        <ListSkeleton rows={5} />
      ) : ctx.isError || favorites.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : ctx.recipes.length === 0 ? (
        <EmptyState
          icon={<BookOpen />}
          title={t('recipes.empty')}
          body={lead ? t('recipes.emptyBody') : t('recipes.emptyCook')}
        />
      ) : (
        <>
          <div className="relative">
            <Input
              type="search"
              aria-label={t('recipes.search')}
              placeholder={t('recipes.search')}
              value={search}
              className="pl-11"
              onChange={(e) => setParam('q', e.target.value || null)}
            />
            <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted">
              <Search className="size-5" aria-hidden />
            </span>
          </div>

          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            <Chip
              selected={filter === 'all' && !category}
              onClick={() => setParams({}, { replace: true })}
            >
              {t('recipes.filters.all')}
            </Chip>
            <Chip
              selected={filter === 'favorites'}
              icon={<Star className="size-4" aria-hidden />}
              count={active.filter((r) => favorites.data?.has(r.id)).length}
              onClick={() => setParam('show', filter === 'favorites' ? null : 'favorites')}
            >
              {t('recipes.filters.favorites')}
            </Chip>
            <Chip
              selected={filter === 'base'}
              count={active.filter((r) => r.is_base).length}
              onClick={() => setParam('show', filter === 'base' ? null : 'base')}
            >
              {t('recipes.filters.base')}
            </Chip>
            {categories.map((c) => (
              <Chip
                key={c}
                selected={category === c}
                onClick={() => setParam('category', category === c ? null : c)}
              >
                {c}
              </Chip>
            ))}
            {lead && ctx.recipes.some((r) => r.archived_at) && (
              <Chip
                selected={filter === 'archived'}
                onClick={() => setParam('show', filter === 'archived' ? null : 'archived')}
              >
                {t('recipes.filters.archived')}
              </Chip>
            )}
          </div>

          {visible.length === 0 ? (
            <EmptyState icon={<Search />} title={t('recipes.noMatch')} />
          ) : (
            <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
              {visible.map((r) => (
                <RecipeRow
                  key={r.id}
                  recipe={r}
                  favorite={favorites.data?.has(r.id) ?? false}
                  ctx={ctx}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function RecipeRow({
  recipe: r,
  favorite,
  ctx,
}: {
  recipe: RecipeSummary
  favorite: boolean
  ctx: ReturnType<typeof useRecipeContext>
}) {
  const { t } = useTranslation()
  const minutes = totalMinutes(r)
  const meta = [
    r.category,
    r.servings !== null ? t('recipes.servings', { count: r.servings }) : null,
    minutes !== null ? t('recipes.minutes', { count: minutes }) : null,
  ].filter(Boolean)
  // Review state from the same snapshot as the lines it is compared with.
  const reviewed = ctx.graph.reviewed.has(r.id)
  const changed =
    reviewed &&
    changedSinceReview(ctx.graph.basis.get(r.id) ?? null, suggestionFor(r, ctx.graph)).length > 0
  return (
    <li>
      <Link
        to={`/recipes/${r.id}`}
        className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-1.5 font-semibold text-pretty">
            {favorite && (
              <Star
                className="size-4 shrink-0 fill-current text-warning"
                aria-label={t('recipes.favorite')}
              />
            )}
            {r.name}
          </span>
          {meta.length > 0 && <span className="text-sm text-muted">{meta.join(' · ')}</span>}
          <span className="flex flex-wrap gap-1.5">
            {r.is_base && <Badge tone="info">{t('recipes.base')}</Badge>}
            {r.archived_at && <Badge>{t('recipes.archived')}</Badge>}
            {!reviewed ? (
              <Badge tone="warning">{t('recipes.allergens.badgeNotReviewed')}</Badge>
            ) : (
              changed && <Badge tone="warning">{t('recipes.allergens.badgeChanged')}</Badge>
            )}
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  )
}
