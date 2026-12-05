import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()

test.describe('notification centre', () => {
  test('the bell counts unread notices and the centre explains each one', async ({ page }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/')
    // Situations are recomputed when the app opens.
    await expect.poll(() => api.notifications.refreshes).toBeGreaterThan(0)
    await page.getByRole('link', { name: 'Notificaciones: 4 sin leer' }).click()
    await expect(page).toHaveURL(/\/notifications$/)
    await expect(page.getByRole('heading', { name: 'Notificaciones' })).toBeVisible()
    await expect(page.getByText('4 sin leer', { exact: true })).toBeVisible()

    const temp = page.getByRole('button', { name: /Cámara de carnes: 9,5 °C fuera de rango/ })
    await expect(temp).toContainText('2 veces')
    await expect(temp).toContainText('Nueva')
    await expect(
      page.getByRole('button', { name: /Nueva incidencia: Fuga en el lavavajillas/ }),
    ).toContainText('Urgente')
    await expect(page.getByRole('button', { name: /4 productos agotados/ })).toContainText(
      'Nata 35 %, Solomillo de cerdo, Tomate pera y 1 más',
    )
    // Already read: no "Nueva" label.
    await expect(page.getByRole('button', { name: /1 pedido con retraso/ })).not.toContainText(
      'Nueva',
    )

    // Opening one reads it and goes to the place to act.
    await page.getByRole('button', { name: /4 productos agotados/ }).click()
    await expect(page).toHaveURL(/\/inventory\?status=out$/)
    expect(api.notifications.items.find((n) => n.id === 'n-out')?.read_at).not.toBeNull()
    await page.goBack()
    await expect(page.getByText('3 sin leer', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Marcar todas como leídas' }).click()
    await expect(page.getByText('Todo leído')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Notificaciones', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Marcar todas como leídas' })).toBeHidden()
  })

  test('a cook chooses among their own kinds only', async ({ page }) => {
    const api = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/notifications')
    await expect(page.getByRole('button', { name: /Te han asignado: Fondo oscuro/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Se ha publicado tu horario/ })).toContainText(
      'Semana del',
    )
    await page.getByRole('link', { name: 'Preferencias' }).click()
    await expect(
      page.getByRole('heading', { name: 'Preferencias de notificaciones' }),
    ).toBeVisible()
    const switches = page.getByRole('switch')
    await expect(switches).toHaveCount(6)
    await expect(page.getByRole('switch', { name: 'Productos agotados' })).toHaveCount(0)
    const soon = page.getByRole('switch', { name: 'Caducidad próxima' })
    await expect(soon).toHaveAttribute('aria-checked', 'true')
    await soon.click()
    await expect(soon).toHaveAttribute('aria-checked', 'false')
    expect([...api.notifications.muted]).toEqual(['expiry_soon'])
    await page.reload()
    await expect(page.getByRole('switch', { name: 'Caducidad próxima' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  test('an old unread notice is never pushed out by many recent read ones', async ({ page }) => {
    const read = Array.from({ length: 120 }, (_, i) => ({
      id: `r-${i}`,
      kind: 'stock_low',
      data: { count: 1, names: ['Pollo'] },
      link: '/inventory?status=low',
      occurrences: 1,
      created_at: ago(1 + i / 10),
      updated_at: ago(1 + i / 10),
      read_at: ago(0.5),
    }))
    const old = {
      id: 'old',
      kind: 'incident',
      data: { event: 'assigned', title: 'Campana extractora', priority: 'normal' },
      link: '/incidents/inc-1',
      occurrences: 1,
      created_at: ago(24 * 20),
      updated_at: ago(24 * 20),
      read_at: null,
    }
    await mockSupabase(
      page,
      { ...admin, notifications: { items: [...read, old], muted: new Set(), refreshes: 0 } },
      { signedIn: true },
    )
    await page.goto('/notifications')
    await expect(page.getByText('1 sin leer', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Te han asignado la incidencia: Campana extractora/ }),
    ).toBeVisible()
  })

  test('nothing yet: an honest empty state', async ({ page }) => {
    await mockSupabase(
      page,
      { ...admin, notifications: { items: [], muted: new Set(), refreshes: 0 } },
      { signedIn: true },
    )
    await page.goto('/notifications')
    await expect(page.getByText('No hay notificaciones')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Notificaciones', exact: true })).toBeVisible()
  })
})
