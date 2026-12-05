import { expect, test } from '@playwright/test'
import { cook, mockSupabase } from './support/mock-api'

const INSTAGRAM_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.3.23.54'

test.describe('installation, updates and compatibility', () => {
  test('a browser that is too old gets a clear message instead of a broken app', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // Simulate an old engine (e.g. iOS 15): no Array.prototype.toSorted.
      delete (Array.prototype as { toSorted?: unknown }).toSorted
    })
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText('Tu navegador es demasiado antiguo')
    await expect(page.getByRole('alert')).toContainText('iOS 16.4')
    await expect(page.locator('#root')).toBeEmpty()
  })

  test('Profile shows the version, checks for updates and says how safe local data is', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/profile')
    await expect(page.getByRole('heading', { name: 'Acerca de la app' })).toBeVisible()
    await expect(page.getByText(/^Versión \d+\.\d+\.\d+$/)).toBeVisible()
    await expect(page.getByText('Datos en este dispositivo')).toBeVisible()
    await page.getByRole('button', { name: 'Buscar actualizaciones' }).click()
    // The check asks the service worker for the server's version: slower when the machine is
    // busy (it once took over 5 s during the full parallel run).
    await expect(
      page.getByText(/Ya tienes la última versión|no permite buscar actualizaciones/),
    ).toBeVisible({ timeout: 15_000 })
  })

  test('a screen never opened on this device says so when there is no connection', async ({
    page,
    context,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    // First visit: the service worker is not controlling the page yet, so screens not opened
    // so far cannot be loaded offline.
    await page.goto('/more')
    await expect(page.getByRole('link', { name: 'Recetario' }).first()).toBeVisible()
    await context.setOffline(true)
    await page.getByRole('link', { name: 'Recetario' }).first().click()
    await expect(
      page.getByRole('heading', { name: 'Esta pantalla no está guardada en el dispositivo' }),
    ).toBeVisible()
  })
})

test.describe('install instructions inside another app', () => {
  test.use({ userAgent: INSTAGRAM_IPHONE })

  test('Instagram/WhatsApp browsers are told to open the link in Safari or Chrome', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/profile')
    await expect(page.getByText(/Estás dentro de otra app/)).toBeVisible()
  })
})
