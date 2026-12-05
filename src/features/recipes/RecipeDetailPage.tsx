import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  ChefHat,
  Minus,
  Pencil,
  Plus,
  Printer,
  Share2,
  ShieldCheck,
  Star,
} from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  ListSkeleton,
  Section,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/features/auth/AuthProvider'
import { type Allergen } from '@/features/allergens/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'
import {
  recipeKeys,
  setFavorite,
  setRecipeArchived,
  useRecipeFavorites,
  useRecipeVersion,
  useRecipeVersions,
  type RecipeSummary,
  type RecipeVersion,
} from './api'
import { changedSinceReview, editable, formatAmount, parseServings } from './logic'
import {
  allergenLists,
  ingredientName,
  scaledAmount,
  suggestionFor,
  useRecipeContext,
  useRecipeError,
  type RecipeContext,
} from './display'
import { KitchenMode, type KitchenLine } from './KitchenMode'

export function RecipeDetailPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const ctx = useRecipeContext()
  const recipe = ctx.recipeById.get(id)
  const versionId = params.get('v') ?? recipe?.current_version_id
  const version = useRecipeVersion(id, versionId)

  const back = (
    <Link
      to="/recipes"
      aria-label={t('app.back')}
      className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 print:hidden"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  )
  if (ctx.isLoading || version.isLoading) return <ListSkeleton rows={6} />
  if (ctx.isError || version.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (!recipe || !version.data)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <EmptyState icon={<BookOpen />} title={t('states.notFoundTitle')} />
      </div>
    )
  // Keyed by version: the servings chosen for one version never leak into another.
  return (
    <RecipeView
      key={version.data.id}
      recipe={recipe}
      version={version.data}
      ctx={ctx}
      back={back}
    />
  )
}

function RecipeView({
  recipe,
  version,
  ctx,
  back,
}: {
  recipe: RecipeSummary
  version: RecipeVersion
  ctx: RecipeContext
  back: React.ReactNode
}) {
  const { t, i18n } = useTranslation()
  const { can } = useRestaurant()
  const { timezone } = useActiveMembership()
  const lead = can('recipes.manage')
  const current = version.id === recipe.current_version_id
  const [servings, setServings] = useState(version.servings)
  const [servingsText, setServingsText] = useState(editable(version.servings))
  const [cooking, setCooking] = useState(false)
  const factor = servings / version.servings
  const names = useProfileNames([version.created_by, version.allergens_reviewed_by])
  const locale = i18n.language

  const lines: KitchenLine[] = version.ingredients.map((i) => ({
    key: String(i.position),
    amount: scaledAmount(i.quantity, i.unit_id, factor, ctx, locale),
    name: ingredientName(i, ctx),
    note: i.note,
    subrecipeId: i.kind === 'subrecipe' ? i.subrecipe_id : null,
  }))

  const setTarget = (next: number) => {
    const clean = Math.min(Math.max(Math.round(next * 1000) / 1000, 0.001), 100000)
    setServings(clean)
    setServingsText(editable(clean))
  }
  const step = version.servings >= 1 ? 1 : version.servings

  const yieldText =
    version.yield_quantity !== null
      ? scaledAmount(version.yield_quantity, version.yield_unit_id, factor, ctx, locale)
      : null
  const info = [
    version.prep_minutes !== null && [
      t('recipes.info.prep'),
      t('recipes.minutes', { count: version.prep_minutes }),
    ],
    version.cook_minutes !== null && [
      t('recipes.info.cook'),
      t('recipes.minutes', { count: version.cook_minutes }),
    ],
    yieldText && [t('recipes.info.yield'), yieldText],
    version.equipment && [t('recipes.info.equipment'), version.equipment],
    version.storage && [t('recipes.info.storage'), version.storage],
    version.notes && [t('recipes.info.notes'), version.notes],
  ].filter((x): x is [string, string] => Boolean(x))

  if (cooking)
    return (
      <KitchenMode
        title={recipe.name}
        servings={t('recipes.servings', { count: servings })}
        lines={lines}
        steps={version.steps}
        onClose={() => setCooking(false)}
      />
    )

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-start gap-2">
        {back}
        <div className="min-w-0 flex-1 pt-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em] text-pretty">{recipe.name}</h1>
          <p className="text-sm text-muted">
            {t('recipes.versionLine', {
              n: version.version,
              date: formatDateTime(version.created_at, timezone, { timeStyle: undefined }),
              name: names.data?.get(version.created_by ?? '') ?? '—',
            })}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden">
            {recipe.category && <Badge>{recipe.category}</Badge>}
            {recipe.is_base && <Badge tone="info">{t('recipes.base')}</Badge>}
            {recipe.archived_at && <Badge tone="warning">{t('recipes.archived')}</Badge>}
          </div>
        </div>
        <FavoriteButton recipeId={recipe.id} />
      </header>

      {!current && (
        <Alert tone="info">
          <span className="block">
            {t('recipes.oldVersion', { n: version.version, current: recipe.current_version })}
          </span>
          <Link to={`/recipes/${recipe.id}`} className="font-semibold underline underline-offset-2">
            {t('recipes.seeCurrent')}
          </Link>
        </Alert>
      )}

      {version.description && <p className="text-pretty">{version.description}</p>}

      <div className="grid grid-cols-2 gap-2 print:hidden">
        <Button size="lg" onClick={() => setCooking(true)} className="col-span-2">
          <ChefHat className="size-5" aria-hidden />
          {t('recipes.actions.cook')}
        </Button>
        <ShareButton recipe={recipe} version={version} lines={lines} servings={servings} />
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer className="size-[1.125rem]" aria-hidden />
          {t('recipes.actions.print')}
        </Button>
      </div>

      <section
        aria-labelledby="servings-label"
        className="rounded-lg border border-border bg-surface px-4 py-3 shadow-xs"
      >
        <div className="flex items-center justify-between gap-3">
          <label id="servings-label" htmlFor="servings" className="font-semibold">
            {t('recipes.scale.label')}
          </label>
          <div className="flex items-center gap-1 print:hidden">
            <IconButton
              label={t('recipes.scale.less')}
              icon={<Minus className="size-5" aria-hidden />}
              disabled={servings - step < 0.001}
              onClick={() => setTarget(servings - step)}
            />
            <div className="w-20">
              <Input
                id="servings"
                inputMode="decimal"
                value={servingsText}
                className="text-center font-semibold tabular-nums"
                onChange={(e) => {
                  setServingsText(e.target.value)
                  // Only a complete, unambiguous number rescales ("10.0000" is not 10).
                  const n = parseServings(e.target.value)
                  if (n !== null) setServings(n)
                }}
                onBlur={() => setServingsText(editable(servings))}
              />
            </div>
            <IconButton
              label={t('recipes.scale.more')}
              icon={<Plus className="size-5" aria-hidden />}
              onClick={() => setTarget(servings + step)}
            />
          </div>
        </div>
        <p className="mt-1 text-sm text-muted" aria-live="polite">
          {servings === version.servings ? (
            t('recipes.scale.base', { count: version.servings })
          ) : (
            <>
              {t('recipes.scale.scaled', {
                count: servings,
                base: formatAmount(version.servings, locale),
              })}{' '}
              <button
                type="button"
                className="inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-2 print:hidden"
                onClick={() => setTarget(version.servings)}
              >
                {t('recipes.scale.reset')}
              </button>
            </>
          )}
        </p>
      </section>

      <Section title={t('recipes.sections.ingredients')}>
        {lines.length === 0 ? (
          <p className="px-4 py-3 text-muted">{t('recipes.ingredient.none')}</p>
        ) : (
          lines.map((l) => (
            <div key={l.key} className="flex min-h-12 items-baseline gap-3 px-4 py-2.5">
              <span className="min-w-20 shrink-0 text-right font-semibold tabular-nums">
                {l.amount || '—'}
              </span>
              <span className="min-w-0 flex-1">
                {l.subrecipeId ? (
                  <Link
                    to={`/recipes/${l.subrecipeId}`}
                    className="inline-flex min-h-11 items-center font-medium text-accent underline underline-offset-2"
                  >
                    {l.name}
                  </Link>
                ) : (
                  l.name
                )}
                {l.note && <span className="text-muted"> · {l.note}</span>}
              </span>
            </div>
          ))
        )}
      </Section>

      <Section title={t('recipes.sections.steps')}>
        {version.steps.length === 0 ? (
          <p className="px-4 py-3 text-muted">{t('recipes.step.none')}</p>
        ) : (
          <ol>
            {version.steps.map((s) => (
              <li
                key={s.position}
                className="flex gap-3 border-b border-border px-4 py-3 last:border-0"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold tabular-nums">
                  {s.position}
                </span>
                <span className="min-w-0 flex-1 text-pretty whitespace-pre-line">
                  {s.body}
                  {s.minutes !== null && (
                    <span className="text-muted">
                      {' '}
                      · {t('recipes.minutes', { count: s.minutes })}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      {info.length > 0 && (
        <Section title={t('recipes.sections.info')}>
          <dl>
            {info.map(([label, value]) => (
              <div
                key={label}
                className="flex flex-col gap-0.5 border-b border-border px-4 py-2.5 last:border-0"
              >
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="text-pretty whitespace-pre-line">{value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <AllergenPanel
        recipe={recipe}
        version={version}
        ctx={ctx}
        current={current}
        reviewer={names.data?.get(version.allergens_reviewed_by ?? '')}
      />

      <Versions recipe={recipe} shown={version.id} />

      {lead && current && <LeadActions recipe={recipe} />}
    </div>
  )
}

function FavoriteButton({ recipeId }: { recipeId: string }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { restaurant_id: rid } = useActiveMembership()
  const queryClient = useQueryClient()
  const toast = useToast()
  const favorites = useRecipeFavorites()
  const on = favorites.data?.has(recipeId) ?? false
  const toggle = useMutation({
    mutationFn: () => setFavorite(rid, session!.user.id, recipeId, !on),
    onSettled: () => queryClient.invalidateQueries({ queryKey: recipeKeys.favorites(rid) }),
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })
  return (
    <IconButton
      label={on ? t('recipes.removeFavorite') : t('recipes.addFavorite')}
      aria-pressed={on}
      disabled={!session || favorites.isLoading || toggle.isPending}
      icon={<Star className={cn('size-6', on && 'fill-current text-warning')} aria-hidden />}
      className="print:hidden"
      onClick={() => toggle.mutate()}
    />
  )
}

function ShareButton({
  recipe,
  version,
  lines,
  servings,
}: {
  recipe: RecipeSummary
  version: RecipeVersion
  lines: KitchenLine[]
  servings: number
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const share = async () => {
    const text = [
      `${recipe.name} — ${t('recipes.version', { n: version.version })}`,
      t('recipes.servings', { count: servings }),
      '',
      `${t('recipes.sections.ingredients')}:`,
      ...lines.map(
        (l) => `- ${[l.amount, l.name].filter(Boolean).join(' ')}${l.note ? ` (${l.note})` : ''}`,
      ),
      '',
      `${t('recipes.sections.steps')}:`,
      ...version.steps.map((s) => `${s.position}. ${s.body}`),
    ].join('\n')
    try {
      if (navigator.share) {
        await navigator.share({ title: recipe.name, text })
        return
      }
      await navigator.clipboard.writeText(text)
      toast.show(t('recipes.actions.copied'))
    } catch (e) {
      // The user closed the share sheet: nothing to report.
      if (e instanceof DOMException && e.name === 'AbortError') return
      toast.show(t('inventory.saveError'), { tone: 'error' })
    }
  }
  return (
    <Button variant="secondary" onClick={() => void share()}>
      <Share2 className="size-[1.125rem]" aria-hidden />
      {t('recipes.actions.share')}
    </Button>
  )
}

function AllergenPanel({
  recipe,
  version,
  ctx,
  current,
  reviewer,
}: {
  recipe: RecipeSummary
  version: RecipeVersion
  ctx: RecipeContext
  current: boolean
  reviewer: string | undefined
}) {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { timezone } = useActiveMembership()
  const reviewed = Boolean(version.allergens_reviewed_at)
  const suggestion = suggestionFor(recipe, ctx.graph, version.ingredients)
  const changed = reviewed && current ? changedSinceReview(version.allergen_basis, suggestion) : []
  const lists = reviewed ? allergenLists(version.declared, false) : allergenLists(suggestion, true)
  const name = (a: Allergen) => t(`allergens.names.${a}`)

  return (
    <section className="flex flex-col gap-2" aria-labelledby="recipe-allergens">
      <h2 id="recipe-allergens" className="px-1 text-sm font-semibold">
        {t('recipes.sections.allergens')}
      </h2>
      {reviewed ? (
        <p className="px-1 text-sm text-muted">
          {t('recipes.allergens.declared', {
            name: reviewer ?? '—',
            date: formatDateTime(version.allergens_reviewed_at!, timezone),
          })}
        </p>
      ) : (
        <Alert tone="warning">{t('recipes.allergens.notReviewed')}</Alert>
      )}
      {changed.length > 0 && (
        <Alert tone="warning">
          {t('recipes.allergens.changed', { list: changed.map(name).join(', ') })}
        </Alert>
      )}
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-4 py-3 shadow-xs">
        {!reviewed && (
          <p className="text-sm font-semibold text-muted">{t('recipes.allergens.suggestion')}</p>
        )}
        {lists.contains.length > 0 && (
          <p>
            <Badge tone="danger">{t('allergens.status.contains')}</Badge>{' '}
            <span className="font-semibold">{lists.contains.map(name).join(', ')}</span>
          </p>
        )}
        {lists.mayContain.length > 0 && (
          <p>
            <Badge tone="warning">{t('allergens.short.may_contain')}</Badge>{' '}
            {lists.mayContain.map(name).join(', ')}
          </p>
        )}
        {lists.pending.length > 0 ? (
          <p className="text-sm text-muted">
            {t('recipes.allergens.pendingCount', { count: lists.pending.length })}:{' '}
            {lists.pending.map(name).join(', ')}
          </p>
        ) : (
          lists.contains.length === 0 &&
          lists.mayContain.length === 0 &&
          reviewed && <p className="font-semibold">{t('recipes.allergens.allFree')}</p>
        )}
        {version.allergen_notes && (
          <p className="text-sm text-pretty text-muted">{version.allergen_notes}</p>
        )}
      </div>
      {can('recipes.manage') && current && !recipe.archived_at && (
        <Link
          to={`/recipes/${recipe.id}/allergens`}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface font-semibold hover:bg-surface-2 print:hidden"
        >
          <ShieldCheck className="size-5" aria-hidden />
          {t('recipes.allergens.review')}
        </Link>
      )}
      <p className="px-1 text-sm text-muted">{t('recipes.disclaimer')}</p>
    </section>
  )
}

function Versions({ recipe, shown }: { recipe: RecipeSummary; shown: string }) {
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const [open, setOpen] = useState(false)
  const versions = useRecipeVersions(recipe.id, open && recipe.current_version > 1)
  const names = useProfileNames((versions.data ?? []).map((v) => v.created_by))
  if (recipe.current_version <= 1) return null
  return (
    <details
      className="rounded-lg border border-border bg-surface shadow-xs print:hidden"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">
        {t('recipes.history')} ({recipe.current_version})
      </summary>
      {versions.isLoading ? (
        <div className="px-4 pb-3">
          <ListSkeleton rows={2} />
        </div>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {(versions.data ?? []).map((v) => (
            <li key={v.id}>
              <Link
                to={
                  v.id === recipe.current_version_id
                    ? `/recipes/${recipe.id}`
                    : `/recipes/${recipe.id}?v=${v.id}`
                }
                aria-current={v.id === shown ? 'page' : undefined}
                className={cn(
                  'flex min-h-12 flex-col justify-center px-4 py-2 hover:bg-surface-2',
                  v.id === shown && 'bg-surface-2',
                )}
              >
                <span className="font-medium">{t('recipes.version', { n: v.version })}</span>
                <span className="text-sm text-muted">
                  {formatDateTime(v.created_at, timezone)} ·{' '}
                  {names.data?.get(v.created_by ?? '') ?? '—'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

function LeadActions({ recipe }: { recipe: RecipeSummary }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useRecipeError()
  const [confirm, setConfirm] = useState(false)
  const archive = useMutation({
    mutationFn: (archived: boolean) => setRecipeArchived(recipe.id, archived),
    onSuccess: (_, archived) => {
      void queryClient.invalidateQueries({ queryKey: recipeKeys.all(rid) })
      setConfirm(false)
      toast.show(archived ? t('recipes.actions.archived') : t('recipes.actions.restored'))
      if (archived) navigate('/recipes', { replace: true })
    },
    onError: (e) => {
      setConfirm(false)
      toast.show(errorMessage(e), { tone: 'error' })
    },
  })
  return (
    <div className="grid grid-cols-2 gap-2 print:hidden">
      {recipe.archived_at ? (
        <Button
          variant="secondary"
          className="col-span-2"
          loading={archive.isPending}
          onClick={() => archive.mutate(false)}
        >
          <ArchiveRestore className="size-[1.125rem]" aria-hidden />
          {t('recipes.actions.restore')}
        </Button>
      ) : (
        <>
          <Link
            to={`/recipes/${recipe.id}/edit`}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-fg font-semibold text-bg"
          >
            <Pencil className="size-[1.125rem]" aria-hidden />
            {t('recipes.actions.edit')}
          </Link>
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            <Archive className="size-[1.125rem]" aria-hidden />
            {t('recipes.actions.archive')}
          </Button>
        </>
      )}
      <ConfirmDialog
        open={confirm}
        title={t('recipes.actions.archive')}
        body={t('recipes.actions.archiveConfirm', { name: recipe.name })}
        confirmLabel={t('recipes.actions.archive')}
        destructive
        loading={archive.isPending}
        onConfirm={() => archive.mutate(true)}
        onClose={() => setConfirm(false)}
      />
    </div>
  )
}
