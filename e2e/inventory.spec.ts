import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('inventory', () => {
  test('cook changes a quick status with one tap and can undo', async ({ page }) => {
    const { calls, products } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    const pill = page.getByRole('button', { name: /Cebolla: Suficiente/ })
    await pill.click()
    await expect(page.getByRole('button', { name: /Cebolla: Queda poco/ })).toBeVisible()
    // The pill changes at once (optimistic); the write reaches the server just after.
    await expect.poll(() => products.find((p) => p.id === 'p-cebolla')?.quick_status).toBe('low')

    await page.getByRole('button', { name: 'Deshacer' }).click()
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    const rpcCalls = () => calls.filter((c) => c.path === '/rest/v1/rpc/set_quick_status')
    await expect.poll(() => rpcCalls().length).toBe(2)
    // Every write carries a unique operation id (idempotency).
    const ops = rpcCalls().map((c) => (c.body as { p_operation_id: string }).p_operation_id)
    expect(new Set(ops).size).toBe(2)
  })

  test('cook does not see product management actions', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await expect(page.getByRole('heading', { name: 'Inventario' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Nuevo producto' })).toHaveCount(0)
    await page.goto('/inventory/new')
    await expect(page.getByRole('heading', { name: 'Acceso restringido' })).toBeVisible()
  })

  test('search is accent-insensitive and filters combine', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await page.getByRole('searchbox').fill('champinones')
    await expect(page.getByRole('link', { name: 'Champiñones' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Tomate' })).toHaveCount(0)
    await page.getByRole('searchbox').fill('')
    await page.getByRole('button', { name: /Agotados/ }).click()
    await expect(page.getByRole('link', { name: 'Tomate' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Cebolla' })).toHaveCount(0)
  })

  test('exact product: count via the stock sheet updates quantity and status', async ({ page }) => {
    const { products } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await page.getByRole('button', { name: /Pechuga de pollo: 2 kg/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Ahora: 2 kg')).toBeVisible()
    await dialog.getByLabel('Cantidad').fill('7,5')
    await expect(dialog.getByText('Quedará: 7,5 kg')).toBeVisible()
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(products.find((p) => p.id === 'p-pollo')?.quantity).toBe(7.5)
  })

  test('exact product: refuses taking more than available', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await page.getByRole('button', { name: /Pechuga de pollo: 2 kg/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Salida', { exact: true }).click()
    await dialog.getByLabel('Cantidad').fill('5')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog.getByRole('alert')).toContainText('No hay tanto stock')
  })

  test('quick review: one tap per product with progress', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory/review')
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
    await page
      .getByRole('group', { name: 'Tomate' })
      .getByRole('button', { name: 'Suficiente' })
      .click()
    await page
      .getByRole('group', { name: 'Harina' })
      .getByRole('button', { name: 'Queda poco' })
      .click()
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
  })

  test('head of kitchen creates a product', async ({ page }) => {
    const { products } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/inventory/new')
    await page.getByLabel('Nombre').fill('Salsa carbonara')
    await page.getByText('Exacto', { exact: true }).click()
    await page.getByLabel('Unidad base').selectOption({ label: 'Litro (l)' })
    await page.getByLabel(/Stock mínimo/).fill('2')
    await page.getByLabel(/Stock objetivo/).fill('1')
    await page.getByRole('button', { name: 'Guardar producto' }).click()
    await expect(page.getByText('El objetivo no puede ser menor que el mínimo.')).toBeVisible()
    await page.getByLabel(/Stock objetivo/).fill('6')
    await page.getByRole('button', { name: 'Guardar producto' }).click()
    await expect(page).toHaveURL(/\/inventory\/p\//)
    expect(products.at(-1)).toMatchObject({
      name: 'Salsa carbonara',
      tracking_mode: 'exact',
      min_stock: 2,
      target_stock: 6,
    })
  })

  test('dashboard shows real attention counts linking to the filtered list', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/')
    const out = page.getByRole('link', { name: /Agotados/ })
    await expect(out).toContainText('1')
    await out.click()
    await expect(page).toHaveURL(/status=out/)
    await expect(page.getByRole('link', { name: 'Tomate' })).toBeVisible()
  })
})
