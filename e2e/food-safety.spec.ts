import { expect, test } from '@playwright/test'
import { demoFoodSafety } from './support/mock-food-safety'
import { admin, cook, mockSupabase } from './support/mock-api'

test.describe('temperatures (APPCC)', () => {
  test('cook records readings; out of range requires the corrective action', async ({ page }) => {
    const { foodSafety: fs } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/haccp')
    await page.getByRole('button', { name: 'Registrar temperatura: Cámara de carnes' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Temperatura', { exact: true }).fill('7,5')
    await expect(dialog.getByText(/°C · Fuera de rango/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Indica qué has hecho')
    await dialog.getByLabel('¿Qué has hecho?').fill('Puerta mal cerrada, producto a cámara 2')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(fs.records[0]).toMatchObject({ equipment_id: 'eq-meat', value: '7.5', in_range: false })
    expect(fs.actions).toHaveLength(1)

    // Freezer: the sign button makes negative values easy on a phone keypad.
    await page.getByRole('button', { name: 'Registrar temperatura: Congelador 1' }).click()
    await dialog.getByLabel('Temperatura', { exact: true }).fill('21,5')
    await dialog.getByRole('button', { name: 'Cambiar signo (más o menos)' }).click()
    await expect(dialog.getByText(/°C · Correcta/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(fs.records[0]).toMatchObject({
      equipment_id: 'eq-freezer',
      value: '-21.5',
      in_range: true,
    })
  })

  test('a correction keeps the original reading', async ({ page }) => {
    const state = demoFoodSafety()
    const at = new Date().toISOString()
    state.records.push({
      id: 'rec-a',
      equipment_id: 'eq-meat',
      value: '40.0',
      min_temp: '0.0',
      max_temp: '4.0',
      in_range: false,
      measured_at: at,
      notes: null,
      recorded_by: cook.user.id,
      created_at: at,
      root_id: 'rec-a',
      corrects_id: null,
      correction_reason: null,
    })
    state.actions.push({
      id: 'ca-a',
      record_id: 'rec-a',
      action: 'Repito la medida',
      created_by: cook.user.id,
      created_at: at,
      status: 'pending_review',
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
    })
    const { foodSafety: fs } = await mockSupabase(
      page,
      { ...cook, foodSafety: state },
      { signedIn: true },
    )
    await page.goto('/haccp/equipment/eq-meat')
    await page.getByRole('button', { name: 'Corregir' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Temperatura', { exact: true }).fill('4')
    await dialog.getByLabel('Motivo de la corrección').fill('Faltaba la coma')
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(fs.records[0]).toMatchObject({ corrects_id: 'rec-a', value: '4.0', in_range: true })
    await expect(page.getByText('Corregida')).toBeVisible()
    await expect(page.getByText('Corrige 40,0 °C: Faltaba la coma')).toBeVisible()
  })

  test('head chef reviews a deviation and configures equipment', async ({ page }) => {
    const state = demoFoodSafety()
    const at = new Date().toISOString()
    state.records.push({
      id: 'rec-x',
      equipment_id: 'eq-meat',
      value: '6.0',
      min_temp: '0.0',
      max_temp: '4.0',
      in_range: false,
      measured_at: at,
      notes: null,
      recorded_by: 'u3',
      created_at: at,
      root_id: 'rec-x',
      corrects_id: null,
      correction_reason: null,
    })
    state.actions.push({
      id: 'ca-x',
      record_id: 'rec-x',
      action: 'Termostato regulado',
      created_by: 'u3',
      created_at: at,
      status: 'pending_review',
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
    })
    const { foodSafety: fs } = await mockSupabase(
      page,
      { ...admin, foodSafety: state },
      { signedIn: true },
    )
    await page.goto('/haccp')
    await expect(page.getByRole('heading', { name: 'Desviaciones por revisar' })).toBeVisible()
    await page.getByRole('button', { name: 'Marcar revisada' }).click()
    await page.getByRole('dialog').getByLabel('Nota de revisión').fill('Correcto')
    await page.getByRole('dialog').getByRole('button', { name: 'Marcar revisada' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    expect(fs.actions[0]).toMatchObject({ status: 'reviewed', review_note: 'Correcto' })

    await page.getByRole('link', { name: 'Nuevo equipo' }).click()
    await page.getByLabel('Nombre').fill('Nevera de postres')
    await page.getByLabel('Mínima (°C)').fill('0')
    await page.getByLabel('Máxima (°C)').fill('5')
    await page.getByLabel('Añadir hora').fill('09:30')
    await page.getByRole('button', { name: 'Añadir hora' }).click()
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page).toHaveURL(/\/haccp\/equipment\/[0-9a-f-]{36}$/)
    expect(fs.equipment.at(-1)).toMatchObject({
      name: 'Nevera de postres',
      min_temp: 0,
      max_temp: 5,
      check_times: ['09:30'],
      active: true,
    })
  })

  test('cooks cannot open the equipment form', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/haccp/equipment/new')
    await expect(page.getByText('Acceso restringido')).toBeVisible()
  })
})

test.describe('incidents', () => {
  test('anyone reports an incident in a few taps', async ({ page }) => {
    const { foodSafety: fs } = await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/')
    await expect(page.getByRole('link', { name: /Urgentes: 1/ })).toBeVisible()
    // Reachable from the quick actions and from the incidents card: both go to the same form.
    await page.getByRole('link', { name: 'Comunicar incidencia' }).first().click()
    await page.getByLabel('¿Qué pasa?').fill('Falta nata para el servicio')
    await page.getByRole('button', { name: 'Falta de producto' }).click()
    await page.getByRole('button', { name: 'Alta', exact: true }).click()
    await page.getByRole('button', { name: 'Enviar incidencia' }).click()
    await expect(page.getByRole('heading', { name: 'Falta nata para el servicio' })).toBeVisible()
    expect(fs.incidents[0]).toMatchObject({
      title: 'Falta nata para el servicio',
      category: 'missing_product',
      priority: 'high',
      status: 'open',
    })
    // A cook cannot triage or resolve an incident not assigned to them.
    await expect(page.getByRole('button', { name: 'Marcar resuelta' })).toHaveCount(0)
    await page.getByLabel('Comentario').fill('Avisado el proveedor')
    await page.getByRole('button', { name: 'Comentar' }).click()
    await expect(page.getByText('Avisado el proveedor')).toBeVisible()
  })

  test('lead assigns, resolves and closes', async ({ page }) => {
    const { foodSafety: fs } = await mockSupabase(page, admin, { signedIn: true })
    await page.goto('/incidents')
    await page.getByRole('link', { name: /La campana hace ruido/ }).click()
    await page.getByRole('button', { name: 'Responsable y prioridad' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Responsable').selectOption({ label: 'Ana Jefa' })
    await dialog.getByRole('button', { name: 'Guardar' }).click()
    await expect(dialog).toBeHidden()
    expect(fs.incidents[0]).toMatchObject({ assigned_to: 'u2' })

    await page.getByRole('button', { name: 'Marcar resuelta' }).click()
    await dialog.getByRole('button', { name: 'Marcar resuelta' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Explica cómo se ha resuelto')
    await dialog.getByLabel('Resolución').fill('Limpiado el ventilador')
    await dialog.getByRole('button', { name: 'Marcar resuelta' }).click()
    await expect(dialog).toBeHidden()
    expect(fs.incidents[0]).toMatchObject({
      status: 'resolved',
      resolution: 'Limpiado el ventilador',
    })
    await page.getByRole('button', { name: 'Cerrar incidencia' }).click()
    await dialog.getByRole('button', { name: 'Cerrar incidencia' }).click()
    expect(fs.incidents[0]).toMatchObject({ status: 'closed' })
  })

  test('the Tasks tab includes temperature controls', async ({ page }) => {
    await mockSupabase(page, cook, { signedIn: true })
    await page.goto('/tasks')
    await expect(page.getByRole('link', { name: /Temperaturas/ })).toBeVisible()
  })
})
