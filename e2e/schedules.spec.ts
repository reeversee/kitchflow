import { expect, test } from '@playwright/test'
import { admin, cook, mockSupabase } from './support/mock-api'
import { addDays, canaryToday, COOK_ID, demoSchedules, weekStartOf } from './support/mock-schedules'

const week = () => weekStartOf(canaryToday())

test.describe('schedules (horarios)', () => {
  test('a cook reads their published week and month, and the team; no lead controls', async ({
    page,
  }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/schedules')
    await expect(page.getByRole('heading', { name: 'Horarios' })).toBeVisible()
    // Split shifts Mon–Fri with the station, weekend off; the total counts real hours.
    await expect(page.getByText('11:00–15:00 · 19:00–23:30').first()).toBeVisible()
    await expect(page.getByText('Cuarto frío').first()).toBeVisible()
    await expect(page.getByText('Libre')).toHaveCount(2)
    await expect(page.getByText('42 h 30 min planificadas')).toBeVisible()
    await expect(page.getByText(/no es un registro legal de jornada/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Turnos tipo y ajustes' })).toBeHidden()

    await page.getByText('Mes', { exact: true }).click()
    const month = page.getByRole('group', { name: /de \d{4}$/ })
    await expect(month).toBeVisible()
    await month
      .getByRole('button', { name: /11:00–15:00/ })
      .first()
      .click()
    await expect(page.getByText('Cuarto frío')).toBeVisible()

    await page.getByText('Equipo', { exact: true }).click()
    await page.goto(`/schedules?tab=team&day=${addDays(week(), 5)}`)
    // Saturday: Ana closes past midnight, Lucía is off; cooks cannot edit or publish.
    await expect(page.getByText('Ana Jefa')).toBeVisible()
    await expect(page.getByText('18:00–02:00 (+1)')).toBeVisible()
    await expect(page.getByRole('button', { name: /Lucía Cocinera/ })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Publicar semana' })).toBeHidden()
  })

  test('drafts stay hidden from cooks; "own" visibility hides the team tab', async ({ page }) => {
    const schedules = demoSchedules()
    schedules.visibility = 'own'
    await mockSupabase(page, { ...cook, schedules }, { signedIn: true })
    await page.goto(`/schedules?week=${addDays(week(), 7)}`)
    await expect(page.getByText('Esta semana todavía no está publicada.')).toBeVisible()
    await expect(page.getByText('Sin asignar')).toHaveCount(7)
    await expect(
      page.getByText('En este restaurante cada persona ve solo su horario.'),
    ).toBeVisible()
    await expect(page.getByText('Equipo', { exact: true })).toBeHidden()
    await page.goto('/schedules/templates')
    await expect(page.getByRole('heading', { name: 'Turnos tipo y ajustes' })).toBeHidden()
  })

  test('a lead edits a published day with a template, applies it to another day, and the cook is told', async ({
    page,
  }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto(`/schedules?tab=team&day=${week()}`)
    await expect(page.getByText(/Publicada el/)).toBeVisible()
    // Lead summary: totals and the short-rest warning (Fri night → Sat morning).
    await expect(page.getByText(/Menos de 12 h de descanso/).first()).toBeVisible()

    await page.getByRole('button', { name: /Lucía Cocinera/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Lucía Cocinera' })
    await sheet.getByRole('button', { name: /Mañana/ }).click()
    await expect(sheet.getByLabel('Entrada', { exact: true })).toHaveValue('07:00')
    await expect(sheet.getByText('Duración: 7 h 30 min')).toBeVisible()
    await sheet
      .getByRole('group', { name: 'Aplicar también a' })
      .getByRole('button')
      .first()
      .click()
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Horario guardado')).toBeVisible()
    await expect(sheet).toBeHidden()
    await expect(page.getByRole('button', { name: /Lucía Cocinera.*07:00–15:00/ })).toBeVisible()

    const mon = api.schedules.entries.find((e) => e.user_id === COOK_ID && e.work_date === week())
    const tue = api.schedules.entries.find(
      (e) => e.user_id === COOK_ID && e.work_date === addDays(week(), 1),
    )
    expect(mon).toMatchObject({ start_time: '07:00:00', template_id: 'tpl-1', break_minutes: 30 })
    expect(tue).toMatchObject({ start_time: '07:00:00', end_time: '15:00:00' })
    expect(api.schedules.notices.filter((n) => n.user_id === COOK_ID)).toHaveLength(2)
  })

  test('the editor validates night and split shifts and reports a concurrent change', async ({
    page,
  }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto(`/schedules?tab=team&day=${addDays(week(), 2)}`)
    await page.getByRole('button', { name: /Ana Jefa/ }).click()
    const sheet = page.getByRole('dialog', { name: 'Ana Jefa' })
    await sheet.getByLabel('Entrada', { exact: true }).fill('22:00')
    await sheet.getByLabel('Salida', { exact: true }).fill('06:00')
    await expect(sheet.getByText('La salida es al día siguiente')).toBeVisible()
    await sheet.getByLabel('Descanso (min)').fill('480')
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(sheet.getByText(/El descanso tiene que ser menor/)).toBeVisible()
    await sheet.getByLabel('Descanso (min)').fill('30')
    await sheet.getByRole('switch', { name: 'Turno partido' }).click()
    await sheet.getByLabel('Entrada 2').fill('05:00')
    await sheet.getByLabel('Salida 2').fill('07:00')
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(sheet.getByText(/Revisa las horas/)).toBeVisible()
    await sheet.getByRole('switch', { name: 'Turno partido' }).click()

    // Another lead changed the day meanwhile: nothing is overwritten; reopen to see it.
    api.schedules.staleNextSave = true
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText(/Otra persona cambió este día/)).toBeVisible()
    await expect(sheet).toBeHidden()
    await page.getByRole('button', { name: /Ana Jefa/ }).click()
    await sheet.getByLabel('Entrada', { exact: true }).fill('22:00')
    await sheet.getByLabel('Salida', { exact: true }).fill('06:00')
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Horario guardado')).toBeVisible()
    await expect(page.getByRole('button', { name: /Ana Jefa.*22:00–06:00 \(\+1\)/ })).toBeVisible()
  })

  test('a lead copies last week into an empty one and publishes it', async ({ page }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    const next = addDays(week(), 7)
    await page.goto(`/schedules?tab=team&week=${next}`)
    await expect(page.getByText('Borrador: solo lo ven los jefes')).toBeVisible()
    await page.getByRole('button', { name: 'Copiar semana anterior' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Copiar semana anterior' }).click()
    await expect(page.getByText('21 días copiados')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copiar semana anterior' })).toBeHidden()

    await page.getByRole('button', { name: 'Publicar semana' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Publicar semana' }).click()
    await expect(page.getByText('Semana publicada')).toBeVisible()
    await expect(page.getByText(/Publicada el/)).toBeVisible()
    expect(api.schedules.notices.map((n) => n.kind)).toEqual(['published', 'published'])
  })

  test('a cook sees schedule news on the dashboard and acknowledges it', async ({ page }) => {
    const schedules = demoSchedules()
    schedules.notices.push({
      id: 'n-1',
      user_id: COOK_ID,
      week_start: week(),
      work_date: addDays(week(), 2),
      kind: 'changed',
      created_at: new Date().toISOString(),
      seen_at: null,
    })
    await mockSupabase(page, { ...cook, schedules }, { signedIn: true })
    await page.goto('/')
    const weekend = [5, 6].includes((new Date(`${canaryToday()}T12:00:00Z`).getUTCDay() + 6) % 7)
    await expect(
      weekend ? page.getByText('Hoy: Libre') : page.getByText('Tu turno hoy'),
    ).toBeVisible()
    await page.getByRole('link', { name: 'Novedades en tu horario' }).click()
    await expect(page.getByText(/Cambio el/)).toBeVisible()
    await page.getByRole('button', { name: 'Entendido' }).click()
    await expect(page.getByText('Novedades en tu horario')).toBeHidden()
    expect(schedules.notices[0]!.seen_at).not.toBeNull()
  })

  test('a lead manages shift templates and who sees the team schedule', async ({ page }) => {
    const api = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/schedules')
    await page.getByRole('link', { name: 'Turnos tipo y ajustes' }).click()
    await expect(
      page.getByRole('button', { name: /Partido.*11:00–15:00 · 19:00–23:30/ }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Nuevo turno tipo' }).click()
    const sheet = page.getByRole('dialog', { name: 'Nuevo turno tipo' })
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(sheet.getByText('Escribe un nombre.')).toBeVisible()
    await sheet.getByLabel('Nombre').fill('Noche')
    await sheet.getByLabel('Entrada', { exact: true }).fill('20:00')
    await sheet.getByLabel('Salida', { exact: true }).fill('04:00')
    await sheet.getByRole('button', { name: 'Guardar' }).click()
    await expect(page.getByText('Turno tipo guardado')).toBeVisible()
    await expect(page.getByRole('button', { name: /Noche.*20:00–04:00 \(\+1\)/ })).toBeVisible()
    expect(api.schedules.templates.at(-1)).toMatchObject({ name: 'Noche', sort_order: 3 })

    await page.getByRole('button', { name: /Mañana/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Archivar' }).click()
    await expect(page.getByRole('heading', { name: 'Archivados' })).toBeVisible()

    await page.getByText('Solo su propio horario').click()
    await expect(page.getByText('Ajuste guardado')).toBeVisible()
    expect(api.schedules.visibility).toBe('own')
  })
})
