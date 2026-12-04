import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('recipes (recetario)', () => {
  test('a cook searches, filters and reads a recipe; scaling 10 → 25 servings is exact', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/recipes')
    // Archived recipes are hidden; cooks cannot create.
    await expect(page.getByRole('link', { name: /Bechamel/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /Salsa antigua/ })).toBeHidden()
    await expect(page.getByRole('link', { name: 'Nueva' })).toBeHidden()
    await page.getByRole('button', { name: /^Bases/ }).click()
    await expect(page.getByRole('link', { name: /Lasaña/ })).toBeHidden()
    await page.getByRole('button', { name: 'Todas' }).click()
    await page.getByRole('searchbox', { name: 'Buscar receta' }).fill('lasana')
    await expect(page.getByRole('link', { name: /Bechamel/ })).toBeHidden()
    await page.getByRole('link', { name: /Lasaña de pollo/ }).click()

    await expect(page.getByRole('heading', { name: 'Lasaña de pollo' })).toBeVisible()
    await expect(page.getByText('2,5 kg', { exact: true })).toBeVisible()
    await page.getByRole('textbox', { name: 'Raciones' }).fill('25')
    await expect(page.getByText('6,25 kg', { exact: true })).toBeVisible()
    await expect(page.getByText('0,75 kg', { exact: true })).toBeVisible()
    await expect(page.getByText('2 l', { exact: true })).toBeVisible()
    await expect(page.getByText(/Cantidades para 25 raciones \(base 10\)/)).toBeVisible()
    await page.getByRole('button', { name: 'Volver a la base' }).click()
    await expect(page.getByText('2,5 kg', { exact: true })).toBeVisible()

    // Reviewed allergens, no lead actions for a cook.
    await expect(page.getByText('Gluten (cereales), Leche')).toBeVisible()
    await expect(page.getByText('Trazas Huevos')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Editar' })).toBeHidden()
    await expect(page.getByRole('link', { name: 'Revisar alérgenos' })).toBeHidden()

    // Sub-recipes link to their own sheet; an unreviewed one says so.
    await page.getByRole('link', { name: 'Bechamel' }).click()
    await expect(page.getByRole('heading', { name: 'Bechamel' })).toBeVisible()
    await expect(page.getByText(/Sin revisar: lo que indican los ingredientes/)).toBeVisible()
    await expect(page.getByText('Gluten (cereales)', { exact: true })).toBeVisible()
  })

  test('kitchen mode: big checklist, ticks survive, exits back to the sheet', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/recipes/r-lasagna')
    await page.getByRole('button', { name: 'Modo cocina' }).click()
    const mode = page.getByRole('region', { name: 'Modo cocina' })
    await expect(mode).toBeVisible()
    await expect(mode.getByText('0 de 3 ingredientes')).toBeVisible()
    const pollo = mode.getByRole('checkbox', { name: /Pechuga de pollo/ })
    await pollo.click()
    await expect(pollo).toHaveAttribute('aria-checked', 'true')
    await expect(mode.getByText('1 de 3 ingredientes')).toBeVisible()
    await mode.getByRole('checkbox', { name: /Paso 1/ }).click()
    await expect(mode.getByRole('checkbox', { name: /Paso 1/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await page.getByRole('button', { name: 'Salir del modo cocina' }).click()
    await expect(mode).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Lasaña de pollo' })).toBeVisible()
  })

  test('a lead creates a recipe with a product, a sub-recipe and free text', async ({ page }) => {
    const { calls, recipes } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes')
    await page.getByRole('link', { name: 'Nueva' }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Escribe el nombre')

    await page.getByLabel('Nombre').fill('Crema de champiñones')
    await page.getByLabel('Raciones base').fill('4')
    const first = page.getByRole('group', { name: 'Ingrediente 1' })
    await first.getByRole('searchbox', { name: 'Producto' }).fill('champi')
    await first.getByRole('button', { name: 'Champiñones' }).click()
    await first.getByLabel('Cantidad').fill('0,5')

    await page.getByRole('button', { name: 'Añadir ingrediente' }).click()
    const second = page.getByRole('group', { name: 'Ingrediente 2' })
    await second.getByText('Subreceta', { exact: true }).click()
    await second.getByRole('combobox', { name: 'Subreceta' }).selectOption({ label: 'Bechamel' })
    await second.getByLabel('Cantidad').fill('0,2')
    await second.getByRole('combobox', { name: 'Unidad' }).selectOption({ label: 'l' })

    await page.getByRole('button', { name: 'Añadir ingrediente' }).click()
    const third = page.getByRole('group', { name: 'Ingrediente 3' })
    await third.getByText('Otro', { exact: true }).click()
    await third.getByRole('textbox', { name: 'Otro' }).fill('Sal')
    // A quantity without a unit is refused before sending.
    await third.getByLabel('Cantidad').fill('5')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Elige la unidad')
    await third.getByLabel('Cantidad').fill('')

    await page.getByRole('textbox', { name: 'Paso 1' }).fill('Sofreír los champiñones.')
    await page.getByRole('button', { name: 'Guardar' }).click()

    await expect(page.getByText('Receta guardada (versión 1)')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Crema de champiñones' })).toBeVisible()
    await expect(page.getByText(/Sin revisar/)).toBeVisible()
    await expect(page.getByText('0,5 kg', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bechamel' })).toBeVisible()

    const save = calls.find((c) => c.path === '/rest/v1/rpc/save_recipe')!.body as {
      p_expected_version: number | null
      p_recipe: { servings: number; ingredients: Record<string, unknown>[]; steps: unknown[] }
    }
    expect(save.p_expected_version).toBeNull()
    expect(save.p_recipe.servings).toBe(4)
    expect(save.p_recipe.ingredients).toEqual([
      expect.objectContaining({
        kind: 'product',
        product_id: 'p-champi',
        quantity: 0.5,
        unit_id: 'u-kg',
      }),
      expect.objectContaining({
        kind: 'subrecipe',
        subrecipe_id: 'r-bechamel',
        quantity: 0.2,
        unit_id: 'u-l',
      }),
      expect.objectContaining({ kind: 'text', name: 'Sal', quantity: null, unit_id: null }),
    ])
    expect(save.p_recipe.steps).toEqual([{ body: 'Sofreír los champiñones.', minutes: null }])
    expect(recipes.recipes.some((r) => r.name === 'Crema de champiñones')).toBe(true)
  })

  test('editing makes a new version; old versions stay readable', async ({ page }) => {
    const { calls } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes/r-lasagna')
    await page.getByRole('link', { name: 'Editar' }).click()
    await expect(page.getByLabel('Nombre')).toHaveValue('Lasaña de pollo')
    await expect(
      page.getByRole('group', { name: 'Ingrediente 3' }).getByLabel('Cantidad'),
    ).toHaveValue('0,3')
    await page
      .getByRole('textbox', { name: 'Paso 3' })
      .fill('Gratinar 12 minutos con el parmesano.')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Receta guardada (versión 3)')).toBeVisible()
    const save = calls.find((c) => c.path === '/rest/v1/rpc/save_recipe')!.body as {
      p_expected_version: number
    }
    expect(save.p_expected_version).toBe(2)
    // The new version is not reviewed: allergens must be checked again.
    await expect(page.getByText(/Sin revisar/)).toBeVisible()

    await page.getByText('Versiones (3)').click()
    await page.getByRole('link', { name: /Versión 1/ }).click()
    await expect(page.getByText('Estás viendo la versión 1. La actual es la 3.')).toBeVisible()
    await expect(page.getByText('Versión antigua.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Editar' })).toBeHidden()
    await page.getByRole('link', { name: 'Ver la actual' }).click()
    await expect(page.getByText('Gratinar 12 minutos con el parmesano.')).toBeVisible()
  })

  test('the server refuses loops and stale edits with clear messages', async ({ page }) => {
    const { recipes } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes/r-bechamel/edit')
    await page.getByRole('button', { name: 'Añadir ingrediente' }).click()
    const fourth = page.getByRole('group', { name: 'Ingrediente 4' })
    await fourth.getByText('Subreceta', { exact: true }).click()
    await fourth
      .getByRole('combobox', { name: 'Subreceta' })
      .selectOption({ label: 'Lasaña de pollo' })
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('se formaría un círculo')

    await fourth.getByRole('button', { name: /Quitar/ }).click()
    recipes.staleNextSave = true
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Otra persona guardó cambios')
  })

  test('a lead reviews allergens with the ingredient suggestion as a guide', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes/r-bechamel')
    await page.getByRole('link', { name: 'Revisar alérgenos' }).click()
    const gluten = page.getByRole('group', { name: 'Gluten (cereales)' })
    await expect(gluten.getByText(/Ingredientes: Contiene — Por: Harina/)).toBeVisible()
    await expect(gluten.getByRole('button', { name: 'Contiene', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Unknown ingredients keep the rest pending until a person decides.
    const milk = page.getByRole('group', { name: 'Leche' })
    await expect(milk.getByText(/Nata para cocinar/)).toBeVisible()
    await milk.getByRole('button', { name: 'Contiene', exact: true }).click()
    await page.getByRole('button', { name: 'Guardar revisión' }).click()
    await expect(page.getByText('Alérgenos revisados')).toBeVisible()
    await expect(page.getByText(/^Revisados por/)).toBeVisible()
    await expect(page.getByText('Gluten (cereales), Leche')).toBeVisible()
  })

  test('a review is never applied over one saved meanwhile by someone else', async ({ page }) => {
    const { recipes, calls } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes/r-lasagna/allergens')
    await page
      .getByRole('group', { name: 'Leche' })
      .getByRole('button', { name: 'No contiene' })
      .click()
    // Another lead reviews the same version while this form is open.
    recipes.versions.find((x) => x.id === 'rv-las-2')!.allergen_review_count = 2
    await page.getByRole('button', { name: 'Guardar revisión' }).click()
    await expect(page.getByText(/Otra persona ha revisado o cambiado la receta/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Lasaña de pollo' })).toBeVisible()
    const sent = calls.find((c) => c.path === '/rest/v1/rpc/review_recipe_allergens')!.body as {
      p_expected_review: number
      p_operation_id: string
    }
    expect(sent.p_expected_review).toBe(1)
    expect(sent.p_operation_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(
      recipes.versions
        .find((x) => x.id === 'rv-las-2')!
        .recipe_version_allergens.find((a) => a.allergen === 'milk')?.status,
    ).toBe('contains')
  })

  test('a review whose ingredients changed asks to be redone', async ({ page }) => {
    const { recipes } = await mockSupabase(page, admin, { signedIn: true })
    const v = recipes.versions.find((x) => x.id === 'rv-las-2')!
    v.allergen_basis = { ...(v.allergen_basis as object), gluten: 'free' }
    await page.goto('/recipes')
    await expect(
      page.getByRole('link', { name: /Lasaña de pollo/ }).getByText('Revisar alérgenos'),
    ).toBeVisible()
    await page.getByRole('link', { name: /Lasaña de pollo/ }).click()
    await expect(
      page.getByText(/Los ingredientes han cambiado desde la revisión \(Gluten/),
    ).toBeVisible()
  })

  test('favorites and archiving', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/recipes/r-bechamel')
    await page.getByRole('button', { name: 'Marcar como favorita' }).click()
    await expect(page.getByRole('button', { name: 'Quitar de favoritas' })).toBeVisible()
    await page.getByRole('link', { name: 'Volver' }).click()
    await page.getByRole('button', { name: /^Favoritas/ }).click()
    await expect(page.getByRole('link', { name: /Bechamel/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /Lasaña/ })).toBeHidden()

    await page.getByRole('link', { name: /Bechamel/ }).click()
    await page.getByRole('button', { name: 'Archivar' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Archivar' }).click()
    await expect(page.getByText('Receta archivada')).toBeVisible()
    await expect(page.getByRole('link', { name: /Bechamel/ })).toBeHidden()
    await page.getByRole('button', { name: 'Archivadas' }).click()
    await expect(page.getByRole('link', { name: /Bechamel/ })).toBeVisible()
  })
})
