import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

test('welcome → sign in → dashboard', async ({ page }) => {
  await mockSupabase(page, cook)
  await page.goto('/')
  await expect(page).toHaveURL(/\/welcome$/)
  await expect(page.getByRole('heading', { name: 'Tu cocina, en armonía.' })).toBeVisible()

  await page.getByRole('link', { name: 'Iniciar sesión' }).click()
  await page.getByLabel('Correo electrónico').fill('cocinero@demo.test')
  await page.getByLabel('Contraseña', { exact: true }).fill('una-clave-larga')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lucía')
  // A cook does not see team management.
  await expect(page.getByRole('link', { name: 'Invita a tu equipo' })).toHaveCount(0)
})

test('wrong password shows an error and stays on login', async ({ page }) => {
  await mockSupabase(page, cook)
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill('cocinero@demo.test')
  await page.getByLabel('Contraseña', { exact: true }).fill('x')
  await page.getByRole('button', { name: 'Iniciar sesión' }).click()
  await expect(page.getByRole('alert')).toContainText('Correo o contraseña incorrectos')
  await expect(page).toHaveURL(/\/login$/)
})

test('employee joins with an invitation link (code in URL fragment)', async ({ page }) => {
  const { calls } = await mockSupabase(page, cook)
  await page.goto('/join#K7M2P-QX9RT')
  await expect(page.getByLabel('Código de invitación')).toHaveValue('K7M2P-QX9RT')
  await page.getByRole('button', { name: 'Comprobar código' }).click()

  await expect(page.getByText('Trattoria del Puerto')).toBeVisible()
  await page.getByLabel('Tu nombre').fill('Lucía Cocinera')
  await page.getByLabel('Correo electrónico').fill('cocinero@demo.test')
  await page.getByLabel('Contraseña', { exact: true }).fill('una-clave-larga')
  await page.getByRole('button', { name: 'Crear cuenta y entrar' }).click()

  await expect(page).toHaveURL(/\/$/)
  const signup = calls.find(
    (c) => c.path === '/functions/v1/join' && (c.body as { action: string }).action === 'signup',
  )
  expect(signup?.body).toMatchObject({
    code: 'K7M2PQX9RT',
    email: 'cocinero@demo.test',
    locale: 'es',
  })
})

test('invalid invitation code is explained', async ({ page }) => {
  await mockSupabase(page, cook)
  await page.goto('/join')
  await page.getByLabel('Código de invitación').fill('AAAAA-BBBBB')
  await page.getByRole('button', { name: 'Comprobar código' }).click()
  await expect(page.getByRole('alert')).toContainText('El código no es válido')
})

test('admin creates an invitation and sees the code once', async ({ page }) => {
  await mockSupabase(page, admin, { signedIn: true })
  await page.goto('/team/invitations')
  await page.getByRole('button', { name: 'Nueva invitación' }).first().click()
  await page.getByRole('dialog').getByText('Jefe de cocina').click()
  await page.getByRole('button', { name: 'Generar código' }).click()
  await expect(page.getByRole('dialog').getByText('K7M2P-QX9RT')).toBeVisible()
})

test('user without restaurant sees the redeem screen', async ({ page }) => {
  await mockSupabase(page, { ...cook, memberships: [] }, { signedIn: true })
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Todavía no perteneces a ningún restaurante' }),
  ).toBeVisible()
})

test('language switches to Italian', async ({ page }) => {
  await mockSupabase(page, cook)
  await page.goto('/welcome')
  await page.getByRole('button', { name: 'Italiano' }).click()
  await expect(page.getByRole('heading', { name: 'La tua cucina, in armonia.' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'it')
})

test('Italian speakers start in Italian, with no Spanish shown first', async ({ page }) => {
  await mockSupabase(page, cook)
  await page.addInitScript(() => localStorage.setItem('kitchflow.locale', 'it'))
  // Record every heading text the page ever shows (the Italian texts load on demand).
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { seenHeadings: string[] }).seenHeadings = seen
    new MutationObserver(() => {
      for (const h of document.querySelectorAll('h1')) seen.push(h.textContent ?? '')
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })
  await page.goto('/welcome')
  await expect(page.getByRole('heading', { name: 'La tua cucina, in armonia.' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'it')
  const seen = await page.evaluate(
    () => (window as unknown as { seenHeadings: string[] }).seenHeadings,
  )
  expect(seen).not.toContain('Tu cocina, en armonía.')
})

test('statistics are for leads: a cook gets an honest restricted page', async ({ page }) => {
  await mockSupabase(page, cook, { signedIn: true })
  await page.goto('/reports')
  await expect(page.getByRole('heading', { name: 'Acceso restringido' })).toBeVisible()
})

test('unknown routes show 404', async ({ page }) => {
  await mockSupabase(page, cook, { signedIn: true })
  await page.goto('/no-existe')
  await expect(page.getByRole('heading', { name: 'Esta página no existe' })).toBeVisible()
})
