import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('purchasing', () => {
  test('cook sees the shopping list grouped by supplier but cannot prepare orders', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/purchasing')
    await expect(page.getByRole('heading', { name: 'Distribuciones Norte' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Sin proveedor' })).toBeVisible()
    await expect(page.getByText('Urgente')).toBeVisible()
    await expect(page.getByText('Falta cantidad')).toBeVisible()
    await expect(page.getByRole('link', { name: /Preparar pedido/ })).toHaveCount(0)
  })

  test('cook proposes a product from its detail page', async ({ page }) => {
    const { purchasing } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory/p/p-cebolla')
    await page.getByRole('button', { name: 'Añadir a la lista de compra' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Cebolla')).toBeVisible()
    await dialog.getByLabel('Nota').fill('Para el fin de semana')
    await dialog.getByRole('button', { name: 'Añadir', exact: true }).click()
    await expect(page.getByText('Cebolla añadido a la lista')).toBeVisible()
    expect(purchasing.requirements.at(-1)).toMatchObject({
      product_id: 'p-cebolla',
      note: 'Para el fin de semana',
      source: 'manual',
    })
  })

  test('head chef prepares, shares and confirms an order, then receives it', async ({ page }) => {
    const { purchasing, products } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/purchasing')
    await page.getByRole('link', { name: 'Preparar pedido (1)' }).first().click()

    await expect(page.getByRole('heading', { name: 'Pedido a Distribuciones Norte' })).toBeVisible()
    // Items without quantity cannot be included until reviewed.
    await expect(page.getByRole('checkbox', { name: 'Incluir: Solomillo' })).toBeDisabled()
    const preview = page.locator('pre')
    await expect(preview).toContainText('PEDIDO — Trattoria del Puerto')
    await expect(preview).toContainText('• Tomate: 2 cajas')
    await expect(preview).not.toContainText('Solomillo')
    await page.getByLabel('Observaciones').fill('Entrega por la mañana')
    await expect(preview).toContainText('Observaciones: Entrega por la mañana')
    await expect(page.getByRole('link', { name: 'Abrir WhatsApp' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\/34600111222\?text=PEDIDO/,
    )

    // Opening WhatsApp is not confirmation: the chef confirms explicitly.
    await page.getByRole('button', { name: 'Marcar como pedido realizado' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sí, está enviado' }).click()
    await expect(page).toHaveURL(/\/purchasing\/orders\/o-1$/)
    expect(purchasing.requirements.find((r) => r.id === 'r-tomate')?.status).toBe('ordered')

    await page.getByRole('button', { name: 'Registrar recepción' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByLabel('Recibido: Tomate')).toHaveValue('2')
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Recepción registrada. Inventario actualizado.')).toBeVisible()
    expect(purchasing.orders[0]?.status).toBe('received')
    expect(products.find((p) => p.id === 'p-tomate')?.quick_status).toBe('ok')
  })

  test('head chef sets a missing quantity before ordering', async ({ page }) => {
    const { purchasing } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/purchasing')
    await page.getByRole('button', { name: /Solomillo/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Cantidad a pedir').fill('4')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(purchasing.requirements.find((r) => r.id === 'r-solomillo')).toMatchObject({
      quantity: 4,
      status: 'reviewed',
    })
  })

  test('supplier directory with one-tap contact actions', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/suppliers')
    await page.getByRole('link', { name: /Distribuciones Norte/ }).click()
    await expect(page.getByRole('link', { name: 'Llamar' })).toHaveAttribute(
      'href',
      'tel:+34922000000',
    )
    await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/34600111222',
    )
    await expect(page.getByRole('link', { name: 'Correo' })).toHaveAttribute(
      'href',
      'mailto:pedidos@norte.test',
    )
    await expect(page.getByRole('button', { name: 'Editar proveedor' })).toHaveCount(0)
  })

  test('head chef creates a supplier with validation', async ({ page }) => {
    const { purchasing } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/suppliers/new')
    await page.getByLabel('Nombre comercial').fill('Mercado Central')
    await page.getByLabel('Enlace a su app o tienda online').fill('mercado.test')
    await page.getByRole('button', { name: 'Guardar proveedor' }).click()
    await expect(page.getByText('Debe empezar por https://').first()).toBeVisible()
    await page.getByLabel('Enlace a su app o tienda online').fill('https://mercado.test/pedidos')
    await page.getByRole('button', { name: 'jue' }).click()
    await page.getByRole('button', { name: 'Guardar proveedor' }).click()
    await expect(page).toHaveURL(/\/suppliers\/s-2$/)
    expect(purchasing.suppliers.at(-1)).toMatchObject({
      name: 'Mercado Central',
      app_url: 'https://mercado.test/pedidos',
      delivery_days: [4],
    })
  })
})
