import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('operations', () => {
  test('cook completes today’s opening checklist step by step', async ({ page }) => {
    const { ops } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/checklists')
    await page.getByRole('link', { name: /Apertura de cocina/ }).click()
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')

    await page.getByRole('checkbox', { name: /Encender cámaras/ }).click()
    await page.getByLabel('Temperatura cámara 1').fill('-2,5')
    await page.getByLabel('Temperatura cámara 1').press('Enter')

    // A failed check needs an explanation.
    await page
      .getByRole('group', { name: 'Campana limpia' })
      .getByRole('button', { name: 'Incorrecto' })
      .click()
    // Finished steps move to "Hechas": target the step being answered, not the page order.
    const hood = page.getByRole('listitem').filter({ hasText: 'Campana limpia' })
    await hood.getByRole('button', { name: 'Guardar' }).click()
    await expect(hood.getByRole('alert')).toContainText('Explica qué ha pasado')
    await hood.getByLabel('¿Qué ha pasado?').fill('Grasa acumulada, avisado al jefe')
    await hood.getByRole('button', { name: 'Guardar' }).click()

    await expect(page.getByText('Completada')).toBeVisible()
    const run = ops.runs.find((r) => r.id === 'run-open')!
    expect(run.status).toBe('completed')
    expect(run.items.find((i) => i.id === 'i2')).toMatchObject({ value_number: -2.5 })
  })

  test('cleaning has its own list from the same engine', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/cleaning')
    await expect(page.getByRole('heading', { name: 'Limpieza' })).toBeVisible()
    await expect(page.getByRole('link', { name: /Limpiar plancha/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /Apertura de cocina/ })).toHaveCount(0)
  })

  test('cook records mise en place progress', async ({ page }) => {
    const { ops } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/mise-en-place')
    await page.getByRole('button', { name: /Salsa de tomate/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Cantidad hecha').fill('3')
    await dialog.getByRole('button', { name: 'Empezar' }).click()
    await expect(dialog).toBeHidden()
    expect(ops.prep[0]).toMatchObject({ status: 'in_progress', quantity_done: 3 })
    await expect(page.getByRole('button', { name: 'Nueva elaboración' })).toHaveCount(0)
  })

  test('head chef creates a checklist template', async ({ page }) => {
    const { ops } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/checklists/templates/new')
    await page.getByLabel('Nombre').fill('Cierre de cocina')
    await page.getByText('Algunos días', { exact: true }).click()
    await page.getByRole('button', { name: 'lun' }).click()
    await page.getByRole('button', { name: 'vie' }).click()
    await page.getByLabel('Pasos 1').fill('Apagar fuegos')
    await page.getByRole('button', { name: 'Añadir paso' }).click()
    await page.getByLabel('Pasos 2').fill('Temperatura congelador')
    await page.getByLabel('Respuesta').nth(1).selectOption('number')
    await page.getByRole('button', { name: 'Guardar plantilla' }).click()
    await expect(page).toHaveURL(/\/checklists\/templates$/)
    expect(ops.templates[0]).toMatchObject({
      name: 'Cierre de cocina',
      frequency: 'weekly',
      weekdays: [1, 5],
    })
    expect(
      (ops.templates[0]!.items as { text: string; response_type: string }[]).map((i) => [
        i.text,
        i.response_type,
      ]),
    ).toEqual([
      ['Apagar fuegos', 'check'],
      ['Temperatura congelador', 'number'],
    ])
  })

  test('the Tasks tab and dashboard summarise today', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/tasks')
    await expect(page.getByRole('link', { name: /Mise en place.*Pendientes: 1/ })).toBeVisible()
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible()
  })
})
