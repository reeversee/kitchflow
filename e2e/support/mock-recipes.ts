import type { Route } from '@playwright/test'

/** Stateful fake of the recipe book — response shapes only (authorization and rules are in SQL). */
export interface RecipesState {
  recipes: Record<string, unknown>[]
  versions: Version[]
  favorites: { user_id: string; recipe_id: string }[]
  /** Answer the next save with stale_version (another lead saved meanwhile). */
  staleNextSave?: boolean
}

interface Version extends Record<string, unknown> {
  id: string
  recipe_id: string
  version: number
  recipe_ingredients: Record<string, unknown>[]
  recipe_steps: Record<string, unknown>[]
  recipe_version_allergens: { allergen: string; status: string }[]
}

const ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soybeans',
  'milk',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
]

const ingredient = (position: number, extra: Record<string, unknown>) => ({
  position,
  kind: 'product',
  product_id: null,
  subrecipe_id: null,
  name: null,
  quantity: null,
  unit_id: null,
  note: null,
  ...extra,
})

const version = (id: string, recipeId: string, n: number, extra: Partial<Version>): Version => ({
  id,
  recipe_id: recipeId,
  version: n,
  description: null,
  servings: '10.000',
  yield_quantity: null,
  yield_unit_id: null,
  prep_minutes: null,
  cook_minutes: null,
  equipment: null,
  storage: null,
  notes: null,
  created_by: 'u2',
  created_at: new Date(Date.now() - (3 - n) * 864e5).toISOString(),
  allergens_reviewed_by: null,
  allergens_reviewed_at: null,
  allergen_notes: null,
  allergen_basis: null,
  allergen_review_count: 0,
  allergen_review_op: null,
  recipe_ingredients: [],
  recipe_steps: [],
  recipe_version_allergens: [],
  ...extra,
})

export function demoRecipes(): RecipesState {
  const pending = Object.fromEntries(ALLERGENS.map((a) => [a, 'pending']))
  return {
    recipes: [
      {
        id: 'r-bechamel',
        name: 'Bechamel',
        category: 'Salsas',
        is_base: true,
        archived_at: null,
        current_version: 1,
        current_version_id: 'rv-bech-1',
      },
      {
        id: 'r-lasagna',
        name: 'Lasaña de pollo',
        category: 'Principales',
        is_base: false,
        archived_at: null,
        current_version: 2,
        current_version_id: 'rv-las-2',
      },
      {
        id: 'r-old',
        name: 'Salsa antigua',
        category: 'Salsas',
        is_base: false,
        archived_at: new Date().toISOString(),
        current_version: 1,
        current_version_id: 'rv-old-1',
      },
    ],
    versions: [
      version('rv-bech-1', 'r-bechamel', 1, {
        yield_quantity: '1.000',
        yield_unit_id: 'u-l',
        cook_minutes: 15,
        recipe_ingredients: [
          ingredient(1, { product_id: 'p-harina', quantity: '0.080', unit_id: 'u-kg' }),
          ingredient(2, { product_id: 'p-nata', quantity: '1.000', unit_id: 'u-l' }),
          ingredient(3, { kind: 'text', name: 'Sal', note: 'al gusto' }),
        ],
        recipe_steps: [
          { position: 1, body: 'Tostar la harina con la mantequilla.', minutes: 5 },
          { position: 2, body: 'Añadir la nata poco a poco sin dejar de remover.', minutes: 10 },
        ],
      }),
      version('rv-las-1', 'r-lasagna', 1, {
        recipe_ingredients: [
          ingredient(1, { product_id: 'p-pollo', quantity: '2.000', unit_id: 'u-kg' }),
        ],
        recipe_steps: [{ position: 1, body: 'Versión antigua.', minutes: null }],
      }),
      version('rv-las-2', 'r-lasagna', 2, {
        description: 'Lasaña gratinada para el menú del día.',
        prep_minutes: 40,
        cook_minutes: 35,
        storage: 'Cámara, 3 días.',
        recipe_ingredients: [
          ingredient(1, { product_id: 'p-pollo', quantity: '2.500', unit_id: 'u-kg' }),
          ingredient(2, {
            kind: 'subrecipe',
            subrecipe_id: 'r-bechamel',
            quantity: '0.800',
            unit_id: 'u-l',
          }),
          ingredient(3, {
            product_id: 'p-parmesano',
            quantity: '0.300',
            unit_id: 'u-kg',
            note: 'rallado',
          }),
        ],
        recipe_steps: [
          { position: 1, body: 'Cocer el pollo y desmigarlo.', minutes: 25 },
          { position: 2, body: 'Montar capas de pasta, pollo y bechamel.', minutes: null },
          { position: 3, body: 'Gratinar con el parmesano.', minutes: 10 },
        ],
        allergens_reviewed_by: 'u2',
        allergen_review_count: 1,
        allergens_reviewed_at: new Date().toISOString(),
        // What the ingredients said at review time (unchanged since).
        allergen_basis: { ...pending, gluten: 'contains' },
        recipe_version_allergens: [
          { allergen: 'gluten', status: 'contains' },
          { allergen: 'milk', status: 'contains' },
          { allergen: 'eggs', status: 'may_contain' },
        ],
      }),
      version('rv-old-1', 'r-old', 1, {}),
    ],
    favorites: [],
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const rpcError = (route: Route, message: string, code = '22023') =>
  json(route, { code, message, details: null, hint: null }, 400)
const eq = (url: URL, key: string) => url.searchParams.get(key)?.replace(/^eq\./, '') ?? null

export async function handleRecipes(
  route: Route,
  s: RecipesState,
  userId: string,
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const current = (r: Record<string, unknown>) =>
    s.versions.find((v) => v.id === r.current_version_id)

  if (path === '/rest/v1/recipe_summaries')
    return (
      json(
        route,
        s.recipes
          .map((r): Record<string, unknown> => {
            const v = current(r)
            return {
              ...r,
              servings: v?.servings ?? null,
              prep_minutes: v?.prep_minutes ?? null,
              cook_minutes: v?.cook_minutes ?? null,
              version_created_at: v?.created_at ?? null,
              version_created_by: v?.created_by ?? null,
              allergens_reviewed_at: v?.allergens_reviewed_at ?? null,
              allergen_basis: v?.allergen_basis ?? null,
            }
          })
          .toSorted((a, b) => String(a.name).localeCompare(String(b.name))),
      ),
      true
    )
  if (path === '/rest/v1/rpc/recipe_allergen_graph')
    return (
      json(
        route,
        s.recipes.flatMap((r) => {
          const v = current(r)
          if (!v) return []
          return [
            {
              recipe_id: r.id,
              version_id: v.id,
              reviewed: Boolean(v.allergens_reviewed_at),
              basis: v.allergen_basis ?? null,
              lines: v.recipe_ingredients.map((i) => ({
                kind: i.kind,
                product_id: i.product_id,
                subrecipe_id: i.subrecipe_id,
              })),
              declared: Object.fromEntries(
                v.recipe_version_allergens.map((a) => [a.allergen, a.status]),
              ),
            },
          ]
        }),
      ),
      true
    )
  if (path === '/rest/v1/recipe_versions') {
    const id = eq(url, 'id')
    const recipeId = eq(url, 'recipe_id')
    const rows = s.versions.filter(
      (v) => (!id || v.id === id) && (!recipeId || v.recipe_id === recipeId),
    )
    if (id) return (json(route, single ? (rows[0] ?? null) : rows), true)
    return (
      json(
        route,
        rows.toSorted((a, b) => b.version - a.version),
      ),
      true
    )
  }
  if (path === '/rest/v1/recipe_favorites') {
    if (req.method() === 'GET')
      return (
        json(
          route,
          s.favorites.filter((f) => f.user_id === userId),
        ),
        true
      )
    if (req.method() === 'POST') {
      s.favorites.push({ user_id: userId, recipe_id: body?.recipe_id as string })
      return (json(route, null, 201), true)
    }
    if (req.method() === 'DELETE') {
      const recipeId = eq(url, 'recipe_id')
      s.favorites = s.favorites.filter((f) => !(f.user_id === userId && f.recipe_id === recipeId))
      return (route.fulfill({ status: 204 }), true)
    }
  }

  if (path === '/rest/v1/rpc/save_recipe') {
    const recipeId = body?.p_recipe_id as string
    const versionId = body?.p_version_id as string
    const draft = body?.p_recipe as Record<string, unknown>
    const replay = s.versions.find((v) => v.id === versionId)
    if (replay) return (json(route, replay.version), true)
    const recipe = s.recipes.find((r) => r.id === recipeId)
    if (s.staleNextSave || (recipe && body?.p_expected_version !== recipe.current_version)) {
      s.staleNextSave = false
      return (rpcError(route, 'stale_version', '40001'), true)
    }
    const name = String(draft.name)
    if (
      s.recipes.some(
        (r) =>
          r.id !== recipeId &&
          !r.archived_at &&
          String(r.name).toLowerCase() === name.toLowerCase(),
      )
    )
      return (rpcError(route, 'duplicate_name', '23505'), true)
    const lines = draft.ingredients as Record<string, unknown>[]
    // No loops: following the current versions from the sub-recipes must not reach this recipe.
    const reaches = (from: string, seen = new Set<string>()): boolean => {
      if (from === recipeId) return true
      if (seen.has(from)) return false
      seen.add(from)
      const r = s.recipes.find((x) => x.id === from)
      return (r ? (current(r)?.recipe_ingredients ?? []) : []).some(
        (i) => i.subrecipe_id && reaches(i.subrecipe_id as string, seen),
      )
    }
    if (lines.some((l) => l.subrecipe_id && reaches(l.subrecipe_id as string)))
      return (rpcError(route, 'recipe_cycle'), true)
    const n = ((recipe?.current_version as number | undefined) ?? 0) + 1
    s.versions.push(
      version(versionId, recipeId, n, {
        description: draft.description,
        servings: String(draft.servings),
        yield_quantity: draft.yield_quantity === null ? null : String(draft.yield_quantity),
        yield_unit_id: draft.yield_unit_id,
        prep_minutes: draft.prep_minutes,
        cook_minutes: draft.cook_minutes,
        equipment: draft.equipment,
        storage: draft.storage,
        notes: draft.notes,
        created_by: userId,
        created_at: new Date().toISOString(),
        recipe_ingredients: lines.map((l, i) =>
          ingredient(i + 1, { ...l, quantity: l.quantity === null ? null : String(l.quantity) }),
        ),
        recipe_steps: (draft.steps as Record<string, unknown>[]).map((st, i) => ({
          position: i + 1,
          ...st,
        })),
      }),
    )
    const fields = {
      name,
      category: draft.category,
      is_base: draft.is_base,
      current_version: n,
      current_version_id: versionId,
    }
    if (recipe) Object.assign(recipe, fields)
    else s.recipes.push({ id: recipeId, archived_at: null, ...fields })
    return (json(route, n), true)
  }
  if (path === '/rest/v1/rpc/review_recipe_allergens') {
    const v = s.versions.find((x) => x.id === body?.p_version_id)!
    const recipe = s.recipes.find((r) => r.id === v.recipe_id)!
    if (v.allergen_review_op === body?.p_operation_id)
      return (json(route, v.allergen_review_count), true)
    if (body?.p_expected_review !== v.allergen_review_count || recipe.current_version_id !== v.id)
      return (rpcError(route, 'stale_version', '40001'), true)
    const statuses = body?.p_statuses as Record<string, string>
    Object.assign(v, {
      allergens_reviewed_by: userId,
      allergens_reviewed_at: new Date().toISOString(),
      allergen_notes: body?.p_notes ?? null,
      allergen_basis: body?.p_basis ?? null,
      recipe_version_allergens: Object.entries(statuses)
        .filter(([, st]) => st !== 'pending')
        .map(([allergen, status]) => ({ allergen, status })),
      allergen_review_count: (v.allergen_review_count as number) + 1,
      allergen_review_op: body?.p_operation_id,
    })
    return (json(route, v.allergen_review_count), true)
  }
  if (path === '/rest/v1/rpc/set_recipe_archived') {
    const recipe = s.recipes.find((r) => r.id === body?.p_recipe_id)!
    recipe.archived_at = body?.p_archived ? new Date().toISOString() : null
    return (json(route, null), true)
  }
  return false
}
