import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

const headChef = {
  ...admin,
  memberships: [{ ...admin.memberships[0]!, role: 'head_chef' as const }],
}

test.describe('backups and data (Copias y datos)', () => {
  test('an admin downloads a full copy and checks it on the device', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/more')
    await page.getByRole('link', { name: 'Copias y datos' }).click()
    await expect(page.getByRole('heading', { name: 'Copias y datos' })).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar copia completa' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(
      /^kitchflow-trattoria-del-puerto-\d{4}-\d{2}-\d{2}\.json$/,
    )
    const text = await readFile((await download.path())!, 'utf8')
    const copy = JSON.parse(text) as {
      format: string
      checksum: string
      app_version: string
      history_from: string | null
    }
    expect(copy.format).toBe('kitchflow.restaurant')
    // Default: the last year of logs (a date one year back in the restaurant's calendar).
    expect(copy.history_from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(copy.checksum).toMatch(/^[0-9a-f]{64}$/)

    // The same file checks as correct…
    await page.getByLabel('Elegir copia').setInputFiles({
      name: 'copia.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    })
    await expect(page.getByText(/Copia correcta de «Trattoria del Puerto»/)).toBeVisible()
    await expect(page.getByText(/productos$/).first()).toBeVisible()
    await expect(page.getByText(/^Historial desde el \d+ de \w+ de \d{4}\.$/)).toBeVisible()

    // …and an edited one is rejected.
    await page.getByLabel('Elegir copia').setInputFiles({
      name: 'copia.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text.replace('Cebolla', 'Cebolleta')),
    })
    await expect(page.getByRole('alert')).toContainText('Esta copia no sirve')
    await expect(page.getByRole('alert')).toContainText('dañado o modificado')

    // "Todo" asks for the complete history.
    await page.getByText('Todo', { exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Todo' })).toBeChecked()
    const [full] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar copia completa' }).click(),
    ])
    const all = JSON.parse(await readFile((await full.path())!, 'utf8')) as {
      history_from: string | null
    }
    expect(all.history_from).toBeNull()
  })

  test('spreadsheets download as one ZIP', async ({ page }) => {
    await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/data')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar hojas de cálculo' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/\.zip$/)
  })

  test('a head chef imports products from a CSV after a validated preview', async ({ page }) => {
    const api = await mockSupabase(page, headChef, { signedIn: true })
    await page.goto('/data')
    // Head chefs import; the full copy is admin only.
    await expect(page.getByRole('button', { name: 'Descargar copia completa' })).toHaveCount(0)

    const csv =
      'Nombre;Unidad;Mínimo\nTomate;kg;2\nRúcula;kg;1\nSal Maldon;cucharada;\nRúcula;kg;1\n'
    await page.getByLabel('Elegir archivo CSV').setInputFiles({
      name: 'productos.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    })
    await expect(page.getByText('1 nuevo')).toBeVisible()
    await expect(page.getByText('1 ya existe')).toBeVisible()
    await expect(page.getByText('2 con errores')).toBeVisible()
    await expect(page.getByText('Fila 4 · Sal Maldon: unidad desconocida')).toBeVisible()
    await expect(page.getByText('Fila 5 · Rúcula: nombre repetido en el archivo')).toBeVisible()
    // Nothing can be imported while a row is wrong.
    await expect(page.getByRole('button', { name: /^Importar/ })).toHaveCount(0)

    await page.getByLabel('Elegir archivo CSV').setInputFiles({
      name: 'productos.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Nombre;Unidad;Mínimo\nTomate;kg;2\nRúcula;kg;1,5\n'),
    })
    await page.getByRole('button', { name: 'Importar 1 producto' }).click()
    await expect(page.getByText('1 producto importado')).toBeVisible()
    const final = api.data.imports.at(-1)!
    expect(final.dry).toBe(false)
    expect(final.op).toMatch(/^[0-9a-f-]{36}$/)
    expect(final.rows).toEqual([
      { name: 'Tomate', unit: 'kg', min_stock: '2' },
      { name: 'Rúcula', unit: 'kg', min_stock: '1.5' },
    ])
  })

  test('a file that is not a product sheet is explained', async ({ page }) => {
    await mockSupabase(page, headChef, { signedIn: true })
    await page.goto('/data')
    await page.getByLabel('Elegir archivo CSV').setInputFiles({
      name: 'otra.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Fecha;Importe\n2026-12-01;30\n'),
    })
    await expect(page.getByRole('alert')).toContainText('No se encuentra la columna «Nombre»')
  })

  test('cooks do not see backups or imports', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/more')
    await expect(page.getByRole('heading', { name: 'Más' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Copias y datos' })).toHaveCount(0)
    await page.goto('/data')
    await expect(page.getByRole('heading', { name: 'Acceso restringido' })).toBeVisible()
  })
})
