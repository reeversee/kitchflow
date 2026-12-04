import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'
import { canaryDay } from './support/mock-lots'

test.describe('expiry dates (FEFO)', () => {
  test('the review list shows what expired first and which lot to use first', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/expiry')
    const rows = page.getByRole('listitem')
    await expect(rows.first()).toContainText('Nata para cocinar')
    await expect(rows.first()).toContainText('Caducado')
    const pollo = rows.filter({ hasText: 'Usar primero' })
    await expect(pollo).toHaveCount(1)
    await expect(pollo).toContainText('Caducidad: mañana')
    await expect(page.getByText('Fondo oscuro')).toBeHidden() // 4 days left: not urgent
    await page.getByText('Todo', { exact: true }).click()
    await expect(page.getByText('Fondo oscuro')).toBeVisible()
  })

  test('a cook withdraws an expired lot and takes it out of stock in one step', async ({
    page,
  }) => {
    const { lots } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/expiry/lot-nata')
    await expect(page.getByText('no se debe usar')).toBeVisible()
    await page.getByRole('button', { name: 'Retirar' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: 'Caducado' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await dialog.getByRole('switch', { name: 'Descontar del inventario como merma' }).click()
    await expect(dialog.getByLabel('Cantidad')).toHaveValue('2')
    await dialog.getByRole('button', { name: 'Retirar' }).click()
    await expect(dialog).toBeHidden()
    expect(lots.lots.find((l) => l.id === 'lot-nata')).toMatchObject({
      status: 'withdrawn',
      withdrawal_reason: 'expired',
    })
    await expect(page.getByText('con merma en inventario')).toBeVisible()
  })

  test('registering a lot: product, type of date and the date from the label', async ({ page }) => {
    const { lots } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/expiry/new')
    await page.getByRole('searchbox', { name: 'Producto' }).fill('pollo')
    await page.getByRole('button', { name: 'Pechuga de pollo' }).click()
    await page.getByRole('button', { name: 'Consumo preferente' }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Indica la fecha')
    await page.getByLabel('Fecha', { exact: true }).fill(canaryDay(5))
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('heading', { name: 'Pechuga de pollo' })).toBeVisible()
    expect(lots.lots[0]).toMatchObject({
      kind: 'product',
      product_id: 'p-pollo',
      date_type: 'best_before',
      expiry_date: canaryDay(5),
      received_on: canaryDay(0),
    })
  })

  test('a lost answer then an edited retry: the draft stays and the user is told nothing changed', async ({
    page,
  }) => {
    const { lots } = await mockSupabase(page, cook, { signedIn: true })
    lots.loseNextCreate = true
    await page.goto('/expiry/new')
    await page.getByRole('searchbox', { name: 'Producto' }).fill('pollo')
    await page.getByRole('button', { name: 'Pechuga de pollo' }).click()
    await page.getByLabel('Fecha', { exact: true }).fill(canaryDay(5))
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toBeVisible() // not confirmed
    await page.getByLabel('Fecha', { exact: true }).fill(canaryDay(3))
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('tus cambios no se han guardado')).toBeVisible()
    await expect(page.getByLabel('Fecha', { exact: true })).toHaveValue(canaryDay(3))
    expect(lots.lots[0]).toMatchObject({ product_id: 'p-pollo', expiry_date: canaryDay(5) })
    await page.getByRole('link', { name: 'Abrir el lote guardado' }).click()
    await expect(page.getByRole('heading', { name: 'Pechuga de pollo' })).toBeVisible()
  })

  test('opening a container records a stricter date typed by the cook', async ({ page }) => {
    const { lots } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/expiry/lot-fondo')
    await page.getByRole('button', { name: 'Abrir envase' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Fecha tras abrir').fill(canaryDay(2))
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(lots.lots.find((l) => l.id === 'lot-fondo')).toMatchObject({
      opened_on: canaryDay(0),
      expiry_date: canaryDay(2),
    })
    await expect(page.getByText('Abierto', { exact: true })).toBeVisible()
  })

  test('the Tasks tab counts expired lots', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/tasks')
    await expect(page.getByRole('link', { name: /Caducidades.*Caducados: 1/ })).toBeVisible()
  })
})

test.describe('allergens', () => {
  test('missing information is never shown as "free"; cooks only read', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/allergens')
    await expect(
      page.getByRole('link', { name: /Harina.*Contiene: Gluten \(cereales\)/ }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /Cebolla.*Sin verificar/ })).toBeVisible()
    await page.getByLabel('Alérgeno').selectOption({ label: 'Gluten (cereales)' })
    await expect(page.getByRole('heading', { name: /Contiene 1/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: /Sin verificar 7/ })).toBeVisible()
    await page.getByRole('link', { name: /Cebolla/ }).click()
    await expect(page.getByText('Nadie ha verificado todavía')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Verificar' })).toHaveCount(0)
  })

  test('a lead verifies a product; unanswered groups stay pending', async ({ page }) => {
    const { lots } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/allergens/p-nata')
    await page.getByRole('button', { name: 'Verificar' }).click()
    await page
      .getByRole('group', { name: 'Leche' })
      .getByRole('button', { name: 'Contiene', exact: true })
      .click()
    await page
      .getByRole('group', { name: 'Huevos' })
      .getByRole('button', { name: 'No contiene', exact: true })
      .click()
    await page.getByRole('button', { name: 'Guardar verificación' }).click()
    await expect(page.getByText(/Verificado por/)).toBeVisible()
    expect(lots.allergens.filter((a) => a.product_id === 'p-nata')).toEqual([
      { product_id: 'p-nata', allergen: 'eggs', status: 'free' },
      { product_id: 'p-nata', allergen: 'milk', status: 'contains' },
    ])
  })
})
