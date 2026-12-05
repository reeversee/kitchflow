import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'

const QUEUED = 'Guardado en este dispositivo. Se enviará al volver la conexión.'

test.describe('working without connection', () => {
  test('a status change waits on the device, marked as pending, and is sent when the connection returns', async ({
    page,
    context,
  }) => {
    const { calls, products } = await mockSupabase(page, cook, { signedIn: true })
    const onion = () => products.find((p) => p.id === 'p-cebolla')!
    await page.goto('/inventory')
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()

    await context.setOffline(true)
    await expect(page.getByText('Sin conexión. Ves los últimos datos guardados')).toBeVisible()
    await page.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    await expect(page.getByRole('button', { name: /Cebolla: Queda poco/ })).toBeVisible()
    const row = page.getByRole('listitem').filter({ hasText: 'Cebolla' })
    // Never presented as saved on the server.
    await expect(row.getByText('Pendiente de enviar')).toBeVisible()
    await expect(
      page.getByRole('status').filter({ hasText: '1 cambio pendiente de enviar' }),
    ).toBeVisible()
    expect(onion().quick_status).toBe('ok')

    await context.setOffline(false)
    await expect.poll(() => onion().quick_status).toBe('low')
    await expect(row.getByText('Pendiente de enviar')).toBeHidden()
    await expect(page.getByText('1 cambio pendiente de enviar')).toBeHidden()
    await expect(page.getByRole('button', { name: /Cebolla: Queda poco/ })).toBeVisible()
    const sent = calls.filter((c) => c.path === '/rest/v1/rpc/set_quick_status')
    // Delivered once, with the version the cook saw (the server can detect a newer change).
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ p_status: 'low', p_expected_version: 1 })
  })

  test('changing it back before the connection returns sends nothing', async ({
    page,
    context,
  }) => {
    const { calls } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    await context.setOffline(true)
    await page.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
    await expect(page.getByText('1 cambio pendiente de enviar')).toBeVisible()
    await page.getByRole('button', { name: 'Deshacer' }).click()
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    await expect(page.getByText('1 cambio pendiente de enviar')).toBeHidden()
    await context.setOffline(false)
    await page.waitForTimeout(500)
    expect(calls.filter((c) => c.path === '/rest/v1/rpc/set_quick_status')).toHaveLength(0)
  })

  test('if someone else changed it meanwhile, the person decides (no silent overwrite)', async ({
    page,
    context,
  }) => {
    const { calls, products } = await mockSupabase(page, admin, { signedIn: true })
    const onion = () => products.find((p) => p.id === 'p-cebolla')!
    await page.goto('/inventory')
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    await context.setOffline(true)
    await page.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    // Meanwhile another cook marks it as out on their phone.
    onion().quick_status = 'out'
    onion().version = 2

    await context.setOffline(false)
    const banner = page.getByRole('status').filter({ hasText: '1 cambio necesita tu revisión' })
    await expect(banner).toBeVisible()
    expect(onion().quick_status).toBe('out')
    await banner.click()
    await expect(page).toHaveURL(/\/sync$/)
    await expect(page.getByRole('heading', { name: 'Necesitan tu revisión' })).toBeVisible()
    await expect(
      page.getByText('Otra persona lo cambió mientras estabas sin conexión'),
    ).toBeVisible()
    await expect(page.getByText('Estado: Queda poco')).toBeVisible()
    await expect(page.getByText('Conflicto', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Aplicar mi cambio' }).click()
    await expect(page.getByText('Todo enviado')).toBeVisible()
    expect(onion().quick_status).toBe('low')
    const last = calls.filter((c) => c.path === '/rest/v1/rpc/set_quick_status').at(-1)!
    expect((last.body as { p_expected_version: unknown }).p_expected_version).toBeNull()
  })

  test('a reading taken without connection keeps its time and its operation id', async ({
    page,
    context,
  }) => {
    const { calls } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/haccp')
    await expect(
      page.getByRole('button', { name: 'Registrar temperatura: Cámara de carnes' }),
    ).toBeVisible()
    await context.setOffline(true)
    const taken = Date.now()
    await page.getByRole('button', { name: 'Registrar temperatura: Cámara de carnes' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Temperatura', { exact: true }).fill('3,5')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    await expect(
      page.getByRole('link', { name: /1 lectura guardada en este dispositivo, sin enviar/ }),
    ).toBeVisible()

    await context.setOffline(false)
    await expect(page.getByText('1 lectura guardada en este dispositivo')).toBeHidden()
    const sent = calls.filter((c) => c.path === '/rest/v1/rpc/record_temperature')
    expect(sent).toHaveLength(1)
    const body = sent[0]!.body as { p_measured_at: string; p_operation_id: string; p_value: number }
    expect(body.p_value).toBe(3.5)
    expect(body.p_operation_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(Math.abs(new Date(body.p_measured_at).getTime() - taken)).toBeLessThan(30_000)
  })

  test('a checklist step ticked offline is sent with its id and the revision the cook saw', async ({
    page,
    context,
  }) => {
    const { calls, ops } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/checklists/run/run-open')
    const step = page.getByRole('checkbox', { name: /^Encender cámaras/ })
    await expect(step).toBeVisible()
    await context.setOffline(true)
    await step.click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    await expect(step).toBeChecked()
    await expect(page.getByText('Pendiente de enviar', { exact: true })).toBeVisible()

    await context.setOffline(false)
    const item = () => ops.runs[0]!.items.find((i) => i.id === 'i1')!
    await expect.poll(() => item().done).toBe(true)
    const sent = calls.filter((c) => c.path === '/rest/v1/rpc/set_run_item')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ p_done: true, p_expected_revision: 0 })
    expect((sent[0]!.body as { p_operation_id: string }).p_operation_id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('prep progress made offline over a task someone else changed asks the cook', async ({
    page,
    context,
  }) => {
    const { ops } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/mise-en-place')
    await expect(page.getByRole('button', { name: /Salsa de tomate/ })).toBeVisible()
    await context.setOffline(true)
    await page.getByRole('button', { name: /Salsa de tomate/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Cantidad hecha').fill('3')
    await dialog.getByRole('button', { name: 'Empezar' }).click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    // Meanwhile a colleague finished it and set it back to pending (same status: A → B → A).
    Object.assign(ops.prep[0]!, { status: 'pending', quantity_done: 0, revision: 2 })

    await context.setOffline(false)
    await expect(
      page.getByRole('status').filter({ hasText: '1 cambio necesita tu revisión' }),
    ).toBeVisible()
    expect(ops.prep[0]).toMatchObject({ status: 'pending', quantity_done: 0 })
  })

  test('signing out with unsent changes warns first', async ({ page, context, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'needs the service worker (mocking through it: Chromium only)',
    )
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    // A returning user: the app (all its screens) is served by the service worker.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.reload()
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    await context.setOffline(true)
    await page.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
    await expect(page.getByText(QUEUED)).toBeVisible()
    // Top bar on phones, side bar on desktop.
    await page.locator('a[href="/profile"]:visible').first().click()
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Tienes 1 cambio sin enviar')
    // Cancel keeps everything; the change is still waiting.
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(page.getByText('1 cambio pendiente de enviar')).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión igualmente' }).click()
    await expect(page).toHaveURL(/\/welcome$/)
    // Nothing of that person is left on the device.
    const names = await page.evaluate(async () =>
      (await indexedDB.databases()).map((d) => d.name ?? ''),
    )
    expect(names.filter((n) => n.startsWith('kitchflow-u-'))).toEqual([])
  })

  test('opening the app without connection shows the last data saved on the device', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'needs the service worker (mocking through it: Chromium only)',
    )
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/inventory')
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
    // The app itself is served by its service worker; the data comes from the device copy.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.waitForTimeout(2_500) // the copy is saved (throttled) a moment after loading
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText('Sin conexión. Ves los últimos datos guardados')).toBeVisible()
    await expect(page.getByRole('button', { name: /Cebolla: Suficiente/ })).toBeVisible()
  })
})

test('a list never loaded on this device says so instead of looking empty', async ({
  page,
  context,
}) => {
  await mockSupabase(page, cook, { signedIn: true })
  await page.goto('/mise-en-place')
  await expect(page.getByRole('heading', { name: 'Mise en place' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  await page.getByText('Mañana', { exact: true }).click()
  await expect(
    page.getByText('Esta información no estaba guardada en el dispositivo'),
  ).toBeVisible()
  await expect(page.getByText('No hay elaboraciones para este día')).toHaveCount(0)
})
