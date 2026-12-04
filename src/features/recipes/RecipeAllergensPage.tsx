import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { Alert, Button, EmptyState, Field, ListSkeleton, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { AllergenChoice } from '@/features/allergens/AllergenChoice'
import { ALLERGENS, type Allergen, type AllergenStatus } from '@/features/allergens/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import { useOperationId } from '@/lib/useOperationId'
import {
  recipeKeys,
  reviewRecipeAllergens,
  useRecipeVersion,
  type RecipeSummary,
  type RecipeVersion,
} from './api'
import { basisOf, type Suggestion } from './logic'
import { ingredientName, suggestionFor, useRecipeContext, type RecipeContext } from './display'

export function RecipeAllergensPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const ctx = useRecipeContext()
  const recipe = ctx.recipeById.get(id)
  const version = useRecipeVersion(id, recipe?.current_version_id)

  if (ctx.isLoading || version.isLoading) return <ListSkeleton rows={8} />
  if (ctx.isError || version.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (!recipe || !version.data || recipe.archived_at)
    return (
      <div className="flex flex-col gap-4">
        <Back to="/recipes" />
        <EmptyState icon={<BookOpen />} title={t('states.notFoundTitle')} />
      </div>
    )
  return <ReviewForm recipe={recipe} version={version.data} ctx={ctx} />
}

function Back({ to }: { to: string }) {
  const { t } = useTranslation()
  return (
    <Link
      to={to}
      aria-label={t('app.back')}
      className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  )
}

function ReviewForm({
  recipe,
  version,
  ctx,
}: {
  recipe: RecipeSummary
  version: RecipeVersion
  ctx: RecipeContext
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  // The suggestion the reviewer is shown is the one stored with the review (to detect changes).
  const [suggestion] = useState(() => suggestionFor(recipe, ctx.graph, version.ingredients))
  const reviewed = Boolean(version.allergens_reviewed_at)
  const [statuses, setStatuses] = useState(
    () =>
      Object.fromEntries(
        ALLERGENS.map((a) => [
          a,
          reviewed ? (version.declared[a] ?? 'pending') : suggestion[a].status,
        ]),
      ) as Record<Allergen, AllergenStatus>,
  )
  const [notes, setNotes] = useState(version.allergen_notes ?? '')
  const [error, setError] = useState<string | null>(null)
  // The review this form started from: if someone reviews meanwhile, ours is refused, not applied.
  const [expectedReview] = useState(version.allergen_review_count)
  const operationId = useOperationId()
  const detail = `/recipes/${recipe.id}`

  const save = useMutation({
    mutationFn: () => {
      const input = {
        versionId: version.id,
        expectedReview,
        statuses,
        notes: notes.trim() || null,
        basis: basisOf(suggestion),
      }
      // Same answers retried keep their id (replay); changed answers are a new operation.
      return reviewRecipeAllergens({ ...input, operationId: operationId(JSON.stringify(input)) })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: recipeKeys.all(rid) })
      toast.show(t('recipes.allergens.saved'))
      navigate(detail, { replace: true })
    },
    onError: (e) => {
      if (!navigator.onLine) return setError(t('inventory.offlineNotSaved'))
      if (rpcErrorCode(e) === 'stale_version') {
        // A new version was saved meanwhile: this review would describe the wrong ingredients.
        void queryClient.invalidateQueries({ queryKey: recipeKeys.all(rid) })
        toast.show(t('recipes.allergens.stale'), { tone: 'error' })
        return navigate(detail, { replace: true })
      }
      setError(t('inventory.saveError'))
    },
  })

  const hint = (s: Suggestion) => {
    const status = t(`allergens.status.${s.status}`)
    if (s.because.length === 0) return t('recipes.allergens.hint', { status })
    const names = s.because.map((l) =>
      l.kind === 'text'
        ? t('recipes.allergens.unknownLine')
        : ingredientName({ ...l, name: null }, ctx),
    )
    return `${t('recipes.allergens.hint', { status })} — ${t('recipes.allergens.because', {
      list: [...new Set(names)].join(', '),
    })}`
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        save.mutate()
      }}
    >
      <header className="flex items-start gap-2">
        <Back to={detail} />
        <div className="min-w-0 pt-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em]">
            {t('recipes.allergens.reviewTitle')}
          </h1>
          <p className="text-sm text-muted">
            {recipe.name} · {t('recipes.version', { n: version.version })}
          </p>
        </div>
      </header>
      <p className="text-pretty text-muted">{t('recipes.allergens.reviewHelp')}</p>
      {ALLERGENS.map((a) => (
        <AllergenChoice
          key={a}
          allergen={a}
          value={statuses[a]}
          hint={hint(suggestion[a])}
          onChange={(value) => setStatuses((s) => ({ ...s, [a]: value }))}
        />
      ))}
      <Field label={t('allergens.notes')} optionalLabel={t('app.optional')}>
        <Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('recipes.allergens.save')}
      </Button>
      <p className="text-sm text-muted">{t('recipes.disclaimer')}</p>
    </form>
  )
}
