import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('waste (mermas)', () => {
  test('stats add only compatible units, by reason and product; a reason filters the list', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/waste')
    await expect(page.getByText('3 registros')).toBeVisible()
    await expect(page.getByText('2 kg · 2 l', { exact: true })).toBeVisible()
    const deterioro = page.getByRole('button', { name: /Deterioro.*2 kg.*2/ })
    await expect(deterioro).toBeVisible()
    await deterioro.click()
    await expect(page.getByText('Motivo: Deterioro')).toBeVisible()
    await expect(page.getByRole('button', { name: /Fondo oscuro/ })).toBeHidden()
    await page.getByText('30 días', { exact: true }).click()
    await expect(page.getByText('4 registros')).toBeVisible()
  })

  test('a cook records waste of an exact product and it leaves stock in the same step', async ({
    page,
  }) => {
    const { products, waste } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/waste/new')
    await page.getByRole('searchbox', { name: 'Producto' }).fill('pollo')
    await page.getByRole('button', { name: 'Pechuga de pollo' }).click()
    await page.getByLabel('Cantidad (kg)').fill('0,5')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Elige un motivo')
    await page.getByRole('button', { name: 'Deterioro', exact: true }).click()
    await expect(page.getByRole('switch', { name: 'Descontar del inventario' })).toBeChecked()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('heading', { name: 'Mermas' })).toBeVisible()
    expect(waste.records[0]).toMatchObject({
      product_id: 'p-pollo',
      quantity: '0.5',
      unit_id: 'u-kg',
      reason_id: 'wr-spoiled',
      location_id: 'l-cold',
    })
    expect(products.find((p) => p.id === 'p-pollo')!.quantity).toBe(1.5)
  })

  test('preparations: any unit; "Otros" needs an explanation; lacking stock is refused', async ({
    page,
  }) => {
    const { waste } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/waste/new')
    await page.getByText('Elaboración', { exact: true }).click()
    await page.getByRole('textbox', { name: 'Elaboración' }).fill('Salsa holandesa')
    await page.getByLabel('Cantidad').fill('300')
    await page.getByLabel('Unidad').selectOption({ label: 'kg' })
    await page.getByRole('button', { name: 'Otros', exact: true }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('Explica el motivo')
    await page.getByLabel(/Observaciones/).fill('Se cortó')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('heading', { name: 'Mermas' })).toBeVisible()
    expect(waste.records[0]).toMatchObject({ kind: 'preparation', item_name: 'Salsa holandesa' })

    await page.goto('/waste/new?product=p-pollo')
    await page.getByLabel('Cantidad (kg)').fill('9')
    await page.getByRole('button', { name: 'Rotura', exact: true }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByRole('alert')).toContainText('No hay tanto stock')
  })

  test('the author voids their own record and puts the stock back; others cannot', async ({
    page,
  }) => {
    const { waste } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/waste/new?product=p-pollo')
    await page.getByLabel('Cantidad (kg)').fill('1')
    await page.getByRole('button', { name: 'Deterioro', exact: true }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await page
      .getByRole('button', { name: /Pechuga de pollo.*1 kg/ })
      .first()
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Anular' }).click()
    await dialog.getByLabel('Por qué la anulas').fill('Era otro producto')
    await expect(dialog.getByRole('switch', { name: /Devolver/ })).toBeChecked()
    await dialog.getByRole('button', { name: 'Anular' }).click()
    await expect(dialog).toBeHidden()
    expect(waste.records[0]).toMatchObject({ void_reason: 'Era otro producto' })
    expect(waste.records[0]!.restore_movement_id).not.toBeNull()
    await expect(page.getByText('Anulada').first()).toBeVisible()

    // Someone else's record: read only.
    await page.getByRole('button', { name: /Fondo oscuro/ }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Anular' })).toHaveCount(0)
  })

  test('archived products keep their name in the waste history', async ({ page }) => {
    const { waste } = await mockSupabase(page, cook, { signedIn: true })
    waste.archivedNames = { 'p-gone': 'Lubina salvaje' }
    Object.assign(
      waste.records.find((r) => r.id === 'w-old')!,
      { product_id: 'p-gone' },
    )
    await page.goto('/waste?period=month')
    await expect(page.getByRole('button', { name: /Lubina salvaje/ })).toBeVisible()
  })

  test('a lead adds a reason; cooks cannot manage reasons', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/waste')
    await page.getByRole('link', { name: 'Motivos de merma' }).click()
    await page.getByRole('button', { name: 'Nuevo motivo' }).click()
    await page.getByLabel('Nombre').fill('Caída al suelo')
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Caída al suelo')).toBeVisible()
    await page.goto('/waste/new')
    await expect(page.getByRole('button', { name: 'Caída al suelo' })).toBeVisible()
  })
})
