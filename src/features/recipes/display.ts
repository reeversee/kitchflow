import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ALLERGENS, useAllergenProfiles, type Allergen } from '@/features/allergens/api'
import { useCatalog, useProducts } from '@/features/inventory/hooks'
import type { Unit } from '@/features/inventory/types'
import { rpcErrorCode } from '@/lib/errors'
import { useRecipeGraph, useRecipes, type Ingredient, type RecipeSummary } from './api'
import {
  formatAmount,
  readable,
  scale,
  suggestAllergens,
  type AllergenGraph,
  type Declared,
  type Line,
  type Suggestion,
} from './logic'

const KNOWN_ERRORS = [
  'invalid_name',
  'duplicate_name',
  'invalid_servings',
  'invalid_quantity',
  'invalid_minutes',
  'invalid_unit',
  'invalid_product',
  'invalid_subrecipe',
  'invalid_ingredient',
  'invalid_step',
  'invalid_text',
  'recipe_cycle',
  'recipe_archived',
  'stale_version',
  'operation_conflict',
] as const

export function useRecipeError() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(error)
    const known = KNOWN_ERRORS.find((k) => k === code)
    return known ? t(`recipes.errors.${known}`) : t('inventory.saveError')
  }
}

/**
 * Everything needed to name ingredients and derive allergens: recipes, products, units, product
 * profiles and each recipe's current lines and review.
 */
export function useRecipeContext() {
  const recipes = useRecipes()
  const graphQuery = useRecipeGraph()
  const products = useProducts()
  const catalog = useCatalog()
  const profiles = useAllergenProfiles()

  const recipeById = useMemo(
    () => new Map((recipes.data ?? []).map((r) => [r.id, r])),
    [recipes.data],
  )
  const productName = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p.name])),
    [products.data],
  )
  const activeProducts = useMemo(
    () => new Set((products.data ?? []).filter((p) => !p.archived_at).map((p) => p.id)),
    [products.data],
  )
  const productBaseUnit = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p.base_unit_id])),
    [products.data],
  )
  const units = useMemo(() => catalog.data?.units ?? [], [catalog.data])
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units])
  const unitByCode = useMemo(
    () => new Map(units.filter((u) => u.code && !u.archived_at).map((u) => [u.code!, u])),
    [units],
  )
  // Lines, reviews and bases all come from one snapshot (useRecipeGraph), never mixed with the list.
  const graph = useMemo<AllergenGraph>(
    () => ({
      lines: graphQuery.data?.lines ?? new Map(),
      reviewed: graphQuery.data?.reviewed ?? new Map(),
      basis: graphQuery.data?.basis ?? new Map(),
      products: profiles.data ?? new Map(),
    }),
    [graphQuery.data, profiles.data],
  )

  const queries = [recipes, graphQuery, products, catalog, profiles]
  return {
    isLoading: queries.some((q) => q.isLoading),
    isError: queries.some((q) => q.isError),
    recipes: recipes.data ?? [],
    recipeById,
    productName,
    activeProducts,
    productBaseUnit,
    units,
    unitById,
    unitByCode,
    graph,
  }
}

export type RecipeContext = ReturnType<typeof useRecipeContext>

export function ingredientName(
  line: Pick<Ingredient, 'kind' | 'product_id' | 'subrecipe_id' | 'name'>,
  ctx: Pick<RecipeContext, 'productName' | 'recipeById'>,
): string {
  if (line.kind === 'product') return ctx.productName.get(line.product_id ?? '') ?? '…'
  if (line.kind === 'subrecipe') return ctx.recipeById.get(line.subrecipe_id ?? '')?.name ?? '…'
  return line.name ?? ''
}

/** "1,5 kg" for an ingredient at a scale factor ("" when it has no quantity). */
export function scaledAmount(
  quantity: number | null,
  unitId: string | null,
  factor: number,
  ctx: Pick<RecipeContext, 'unitById' | 'unitByCode'>,
  locale: string,
): string {
  if (quantity === null) return ''
  const unit: Unit | undefined = unitId ? ctx.unitById.get(unitId) : undefined
  const shown = readable(scale(quantity, factor), unit, ctx.unitByCode)
  return `${formatAmount(shown.value, locale)} ${shown.unit?.symbol ?? ''}`.trim()
}

/** Contains / may contain / pending, from a review (missing = pending) or a suggestion. */
export function allergenLists(
  statuses: Record<Allergen, Suggestion> | Declared,
  fromSuggestion: boolean,
) {
  const status = (a: Allergen) =>
    fromSuggestion
      ? (statuses as Record<Allergen, Suggestion>)[a].status
      : ((statuses as Declared)[a] ?? 'pending')
  return {
    contains: ALLERGENS.filter((a) => status(a) === 'contains'),
    mayContain: ALLERGENS.filter((a) => status(a) === 'may_contain'),
    pending: ALLERGENS.filter((a) => status(a) === 'pending'),
  }
}

/** The suggestion for a recipe's current version, from the graph (lines may be loaded already). */
export function suggestionFor(
  recipe: Pick<RecipeSummary, 'id'>,
  graph: AllergenGraph,
  lines?: readonly Line[],
): Record<Allergen, Suggestion> {
  return suggestAllergens(lines ?? graph.lines.get(recipe.id) ?? [], graph, new Set([recipe.id]))
}

export const totalMinutes = (r: { prep_minutes: number | null; cook_minutes: number | null }) =>
  r.prep_minutes === null && r.cook_minutes === null
    ? null
    : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0)
