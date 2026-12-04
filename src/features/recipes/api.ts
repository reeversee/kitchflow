import { useQuery } from '@tanstack/react-query'
import type { Allergen, AllergenStatus } from '@/features/allergens/api'
import { toNumber } from '@/features/inventory/stock'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchAll } from '@/lib/pages'
import { supabase } from '@/lib/supabase'
import type { Declared, Line } from './logic'

export interface RecipeSummary {
  id: string
  name: string
  category: string | null
  is_base: boolean
  archived_at: string | null
  current_version: number
  current_version_id: string | null
  servings: number | null
  prep_minutes: number | null
  cook_minutes: number | null
  version_created_at: string | null
  version_created_by: string | null
  allergens_reviewed_at: string | null
  allergen_basis: Partial<Record<Allergen, AllergenStatus>> | null
}

export interface Ingredient extends Line {
  position: number
  name: string | null
  quantity: number | null
  unit_id: string | null
  note: string | null
}

export interface Step {
  position: number
  body: string
  minutes: number | null
}

export interface RecipeVersion {
  id: string
  recipe_id: string
  version: number
  description: string | null
  servings: number
  yield_quantity: number | null
  yield_unit_id: string | null
  prep_minutes: number | null
  cook_minutes: number | null
  equipment: string | null
  storage: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  allergens_reviewed_by: string | null
  allergens_reviewed_at: string | null
  allergen_notes: string | null
  allergen_basis: Partial<Record<Allergen, AllergenStatus>> | null
  /** How many times this version's allergens were reviewed (optimistic concurrency). */
  allergen_review_count: number
  ingredients: Ingredient[]
  steps: Step[]
  /** The review of this version (empty when not reviewed: everything pending). */
  declared: Declared
}

export const recipeKeys = {
  all: (rid: string) => ['recipes', rid] as const,
  list: (rid: string) => ['recipes', rid, 'list'] as const,
  graph: (rid: string) => ['recipes', rid, 'graph'] as const,
  versions: (rid: string, id: string) => ['recipes', rid, 'versions', id] as const,
  version: (rid: string, versionId: string) =>
    ['recipes', rid, 'version-by-id', versionId] as const,
  favorites: (rid: string) => ['recipes', rid, 'favorites'] as const,
}

const SUMMARY =
  'id, name, category, is_base, archived_at, current_version, current_version_id, servings, prep_minutes, cook_minutes, version_created_at, version_created_by, allergens_reviewed_at, allergen_basis'

export function useRecipes() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: recipeKeys.list(rid),
    queryFn: async () => {
      const rows = await fetchAll<Record<string, unknown>>((from, to) =>
        supabase
          .from('recipe_summaries')
          .select(SUMMARY)
          .eq('restaurant_id', rid)
          .order('name')
          .order('id')
          .range(from, to),
      )
      return rows.map((r) => ({
        ...(r as unknown as RecipeSummary),
        servings: toNumber(r.servings),
      }))
    },
  })
}

interface GraphNode {
  recipe_id: string
  version_id: string
  reviewed: boolean
  basis: Partial<Record<Allergen, AllergenStatus>> | null
  lines: Line[]
  declared: Declared
}

/**
 * Every recipe's current version with its lines, review and review basis: what allergens are
 * derived from. One request, one SQL snapshot — a recipe's lines never pair with another
 * version's review.
 */
export function useRecipeGraph() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: recipeKeys.graph(rid),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('recipe_allergen_graph', { p_restaurant_id: rid })
      if (error) throw error
      const nodes = (data ?? []) as GraphNode[]
      return {
        lines: new Map(nodes.map((n) => [n.recipe_id, n.lines])),
        reviewed: new Map(nodes.filter((n) => n.reviewed).map((n) => [n.recipe_id, n.declared])),
        basis: new Map(nodes.map((n) => [n.recipe_id, n.basis])),
      }
    },
  })
}

const VERSION =
  'id, recipe_id, version, description, servings, yield_quantity, yield_unit_id, prep_minutes, cook_minutes, equipment, storage, notes, created_by, created_at, allergens_reviewed_by, allergens_reviewed_at, allergen_notes, allergen_basis, allergen_review_count, recipe_ingredients(position, kind, product_id, subrecipe_id, name, quantity, unit_id, note), recipe_steps(position, body, minutes), recipe_version_allergens(allergen, status)'

/** One version with its lines, steps and review — a single request, a single snapshot. */
export function useRecipeVersion(recipeId: string, versionId: string | null | undefined) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: recipeKeys.version(rid, versionId ?? ''),
    enabled: Boolean(versionId),
    queryFn: async (): Promise<RecipeVersion | null> => {
      const { data, error } = await supabase
        .from('recipe_versions')
        .select(VERSION)
        .eq('id', versionId!)
        .eq('recipe_id', recipeId)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const row = data as unknown as Record<string, unknown> & {
        recipe_ingredients: Record<string, unknown>[]
        recipe_steps: Step[]
        recipe_version_allergens: {
          allergen: Allergen
          status: 'contains' | 'may_contain' | 'free'
        }[]
      }
      return {
        ...(row as unknown as RecipeVersion),
        servings: toNumber(row.servings) ?? 1,
        yield_quantity: toNumber(row.yield_quantity),
        ingredients: row.recipe_ingredients
          .map((i) => ({ ...(i as unknown as Ingredient), quantity: toNumber(i.quantity) }))
          .toSorted((a, b) => a.position - b.position),
        steps: row.recipe_steps.toSorted((a, b) => a.position - b.position),
        declared: Object.fromEntries(
          row.recipe_version_allergens.map((a) => [a.allergen, a.status]),
        ) as Declared,
      }
    },
  })
}

/** Every version number of a recipe (history), newest first. */
export function useRecipeVersions(recipeId: string, enabled: boolean) {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: recipeKeys.versions(rid, recipeId),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recipe_versions')
        .select('id, version, created_by, created_at, allergens_reviewed_at')
        .eq('recipe_id', recipeId)
        .order('version', { ascending: false })
      if (error) throw error
      return data as {
        id: string
        version: number
        created_by: string | null
        created_at: string
        allergens_reviewed_at: string | null
      }[]
    },
  })
}

export function useRecipeFavorites() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: recipeKeys.favorites(rid),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recipe_favorites')
        .select('recipe_id')
        .eq('restaurant_id', rid)
      if (error) throw error
      return new Set((data as { recipe_id: string }[]).map((f) => f.recipe_id))
    },
  })
}

export async function setFavorite(rid: string, userId: string, recipeId: string, on: boolean) {
  const { error } = on
    ? await supabase
        .from('recipe_favorites')
        .insert({ user_id: userId, restaurant_id: rid, recipe_id: recipeId })
    : await supabase
        .from('recipe_favorites')
        .delete()
        .eq('recipe_id', recipeId)
        .eq('user_id', userId)
  // Already a favourite (double tap): nothing to do.
  if (error && error.code !== '23505') throw error
}

export interface RecipeDraft {
  name: string
  category: string | null
  is_base: boolean
  description: string | null
  servings: number
  yield_quantity: number | null
  yield_unit_id: string | null
  prep_minutes: number | null
  cook_minutes: number | null
  equipment: string | null
  storage: string | null
  notes: string | null
  ingredients: {
    kind: Line['kind']
    product_id: string | null
    subrecipe_id: string | null
    name: string | null
    quantity: number | null
    unit_id: string | null
    note: string | null
  }[]
  steps: { body: string; minutes: number | null }[]
}

export async function saveRecipe(
  rid: string,
  recipeId: string,
  versionId: string,
  expectedVersion: number | null,
  draft: RecipeDraft,
): Promise<number> {
  const { data, error } = await supabase.rpc('save_recipe', {
    p_restaurant_id: rid,
    p_recipe_id: recipeId,
    p_version_id: versionId,
    p_expected_version: expectedVersion,
    p_recipe: draft,
  })
  if (error) throw error
  return data as number
}

export async function reviewRecipeAllergens(input: {
  versionId: string
  operationId: string
  expectedReview: number
  statuses: Record<Allergen, AllergenStatus>
  notes: string | null
  basis: Record<Allergen, AllergenStatus>
}): Promise<number> {
  const { data, error } = await supabase.rpc('review_recipe_allergens', {
    p_version_id: input.versionId,
    p_operation_id: input.operationId,
    p_expected_review: input.expectedReview,
    p_statuses: input.statuses,
    p_notes: input.notes,
    p_basis: input.basis,
  })
  if (error) throw error
  return data as number
}

export async function setRecipeArchived(recipeId: string, archived: boolean) {
  const { error } = await supabase.rpc('set_recipe_archived', {
    p_recipe_id: recipeId,
    p_archived: archived,
  })
  if (error) throw error
}
