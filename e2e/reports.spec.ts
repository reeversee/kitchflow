import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

/** A promise and the function that settles it. */
function deferred() {
  let resolve: (() => void) | undefined
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve: () => resolve?.() }
}

const canaryToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary' }).format(new Date())

test.describe('reports (estadísticas)', () => {
  test('a lead reads this week’s figures with links to act on them', async ({ page }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/reports')
    await expect(page.getByRole('heading', { name: 'Estadísticas' })).toBeVisible()
    // This week by default: from Monday to today.
    await expect.poll(() => api.reports.requests.at(-1)?.p_to).toBe(canaryToday())
    const monday = api.reports.requests.at(-1)!.p_from as string
    expect(new Date(`${monday}T12:00:00Z`).getUTCDay()).toBe(1)

    await expect(
      page.getByRole('link', { name: /Agotados.*Solomillo de cerdo.*1/ }),
    ).toHaveAttribute('href', '/inventory?status=out')
    await expect(page.getByText('12 de 14 · 86 %')).toBeVisible()
    await expect(page.getByText('2 días sin registros')).toBeVisible()
    await expect(page.getByText('Avería')).toBeVisible()
    await expect(page.getByText('5,5 h')).toBeVisible()
    await expect(page.getByText('Movimientos de stock')).toBeVisible()
    await expect(page.getByText(/sin estimaciones/)).toBeVisible()
  })

  test('periods, custom dates and filters reach the server', async ({ page }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/reports')
    await page.getByText('Hoy', { exact: true }).click()
    await expect
      .poll(() => api.reports.requests.at(-1))
      .toMatchObject({ p_from: canaryToday(), p_to: canaryToday() })
    await page.getByText('Mes', { exact: true }).click()
    await expect
      .poll(() => api.reports.requests.at(-1))
      .toMatchObject({ p_from: `${canaryToday().slice(0, 8)}01` })

    await page.getByText('Fechas', { exact: true }).click()
    await page.getByLabel('Desde').fill('2026-01-01')
    await page.getByLabel('Hasta').fill('2025-12-01')
    await expect(page.getByText('Elige un rango válido de hasta un año.')).toBeVisible()
    await page.getByLabel('Hasta').fill('2026-01-31')
    await expect
      .poll(() => api.reports.requests.at(-1))
      .toMatchObject({ p_from: '2026-01-01', p_to: '2026-01-31' })

    await page.getByRole('button', { name: 'Filtros' }).click()
    await page.getByLabel('Categoría').selectOption({ label: 'Carnes' })
    await page.getByLabel('Zona').selectOption({ label: 'Cocina fría' })
    await expect
      .poll(() => api.reports.requests.at(-1))
      .toMatchObject({ p_category_id: 'c-meat', p_zone_id: 'z-cold', p_supplier_id: null })
    await expect(page.getByRole('button', { name: 'Filtros (2)' })).toBeVisible()
    // The choice survives a reload (it lives in the address).
    await page.reload()
    await expect(page.getByRole('button', { name: 'Filtros (2)' })).toBeVisible()
    await page.getByRole('button', { name: 'Quitar filtros' }).click()
    await expect
      .poll(() => api.reports.requests.at(-1))
      .toMatchObject({ p_category_id: null, p_zone_id: null })
  })

  test('exports CSV safe for Excel and a JSON copy', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/reports')
    await expect(page.getByText('Movimientos de stock')).toBeVisible()

    const [csv] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'CSV (Excel)' }).click(),
    ])
    expect(csv.suggestedFilename()).toMatch(/^estadisticas-trattoria-del-puerto-.+\.csv$/)
    const text = await readFile((await csv.path())!, 'utf8')
    expect(text.startsWith('﻿')).toBe(true)
    expect(text).toContain('Sección;Indicador;Valor')
    expect(text).toContain('Stock;Agotados;Solomillo de cerdo')
    expect(text).toContain('Mermas;Lo que más se tira (n.º de registros): =1+1;1')
    // No cell typed by a user can start a spreadsheet formula.
    const cells = text.split(/\r\n/).flatMap((line) => line.split(';'))
    expect(cells.filter((c) => /^["]?[=+\-@]/.test(c))).toEqual([])

    const [json] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'JSON' }).click(),
    ])
    const data = JSON.parse(await readFile((await json.path())!, 'utf8'))
    expect(data).toMatchObject({ app: 'KitchFlow', type: 'report', version: 1 })
    expect(data.report.activity.stock_movements).toBe(57)
  })

  test('while new figures load, the old ones cannot be exported under the new filters', async ({
    page,
  }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/reports')
    await expect(page.getByText('Movimientos de stock')).toBeVisible()
    const gate = deferred()
    api.reports.hold = gate.promise
    await page.getByRole('button', { name: 'Filtros' }).click()
    await page.getByLabel('Categoría').selectOption({ label: 'Carnes' })
    await expect(page.getByRole('status').filter({ hasText: 'Actualizando' })).toBeVisible()
    for (const name of ['CSV (Excel)', 'JSON', 'Imprimir'])
      await expect(page.getByRole('button', { name })).toBeDisabled()
    gate.resolve()
    await expect(page.getByRole('status').filter({ hasText: 'Actualizando' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'CSV (Excel)' })).toBeEnabled()
  })

  test('cooks do not see statistics in the menu', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/more')
    await expect(page.getByRole('link', { name: 'Horarios' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Estadísticas' })).toBeHidden()
  })
})
