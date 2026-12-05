import { test, type Page } from '@playwright/test'
import { admin, mockSupabase } from './support/mock-api'

// Design-review captures. Run with: SCREENS=1 npx playwright test screens --project=mobile --project=desktop
test.skip(!process.env.SCREENS, 'screenshots only on demand')

const shots: {
  name: string
  path: string
  signedIn: boolean
  action?: (p: Page) => Promise<void>
}[] = [
  { name: 'welcome', path: '/welcome', signedIn: false },
  { name: 'login', path: '/login', signedIn: false },
  { name: 'dashboard', path: '/', signedIn: true },
  { name: 'inventory', path: '/inventory', signedIn: true },
  {
    name: 'stock-sheet',
    path: '/inventory',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: /Pechuga de pollo: 2 kg/ }).click()
      await p.getByRole('dialog').getByLabel('Cantidad').fill('7,5')
    },
  },
  { name: 'review', path: '/inventory/review', signedIn: true },
  { name: 'product', path: '/inventory/p/p-pollo', signedIn: true },
  { name: 'product-quick', path: '/inventory/p/p-solomillo', signedIn: true },
  { name: 'product-form', path: '/inventory/new', signedIn: true },
  { name: 'catalog', path: '/inventory/catalog', signedIn: true },
  { name: 'team', path: '/team', signedIn: true },
  {
    name: 'invite-sheet',
    path: '/team/invitations',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Nueva invitación' }).first().click()
    },
  },
  { name: 'more', path: '/more', signedIn: true },
  { name: 'purchasing', path: '/purchasing', signedIn: true },
  { name: 'prepare', path: '/purchasing/prepare/s-norte', signedIn: true },
  {
    name: 'order',
    path: '/purchasing/prepare/s-norte',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Marcar como pedido realizado' }).click()
      await p.getByRole('dialog').getByRole('button', { name: 'Sí, está enviado' }).click()
      await p.waitForURL(/orders/)
    },
  },
  { name: 'supplier', path: '/suppliers/s-norte', signedIn: true },
  { name: 'checklists', path: '/checklists', signedIn: true },
  { name: 'run', path: '/checklists/run/run-open', signedIn: true },
  { name: 'prep', path: '/mise-en-place', signedIn: true },
  { name: 'template-form', path: '/checklists/templates/new', signedIn: true },
  { name: 'tasks', path: '/tasks', signedIn: true },
  { name: 'supplier-form', path: '/suppliers/new', signedIn: true },
  { name: 'haccp', path: '/haccp', signedIn: true },
  {
    name: 'haccp-record',
    path: '/haccp',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Registrar temperatura: Cámara de carnes' }).click()
      await p.getByRole('dialog').getByLabel('Temperatura', { exact: true }).fill('6,5')
    },
  },
  { name: 'equipment-form', path: '/haccp/equipment/new', signedIn: true },
  { name: 'incidents', path: '/incidents', signedIn: true },
  { name: 'incident', path: '/incidents/inc-1', signedIn: true },
  { name: 'incident-form', path: '/incidents/new', signedIn: true },
  { name: 'expiry', path: '/expiry', signedIn: true },
  { name: 'lot', path: '/expiry/lot-nata', signedIn: true },
  {
    name: 'lot-withdraw',
    path: '/expiry/lot-nata',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Retirar' }).click()
      await p.getByRole('dialog').getByRole('switch').click()
    },
  },
  { name: 'lot-form', path: '/expiry/new', signedIn: true },
  { name: 'allergens', path: '/allergens', signedIn: true },
  { name: 'allergens-filter', path: '/allergens?a=gluten', signedIn: true },
  {
    name: 'allergen-edit',
    path: '/allergens/p-harina',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Verificar' }).click()
    },
  },
  { name: 'waste', path: '/waste', signedIn: true },
  {
    name: 'waste-form',
    path: '/waste/new?product=p-pollo',
    signedIn: true,
    action: async (p) => {
      await p.getByLabel('Cantidad (kg)').fill('0,5')
      await p.getByRole('button', { name: 'Deterioro', exact: true }).click()
    },
  },
  {
    name: 'waste-detail',
    path: '/waste',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: /Pechuga de pollo.*1,5 kg/ }).click()
      await p.getByRole('dialog').getByRole('button', { name: 'Anular' }).click()
    },
  },
  { name: 'waste-reasons', path: '/waste/reasons', signedIn: true },
  { name: 'recipes', path: '/recipes', signedIn: true },
  {
    name: 'recipe-detail',
    path: '/recipes/r-lasagna',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('textbox', { name: 'Raciones' }).fill('25')
    },
  },
  {
    name: 'recipe-cook',
    path: '/recipes/r-lasagna',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: 'Modo cocina' }).click()
      await p.getByRole('checkbox', { name: /Pechuga de pollo/ }).click()
      await p.getByRole('checkbox', { name: /Paso 1/ }).click()
    },
  },
  { name: 'recipe-form', path: '/recipes/r-lasagna/edit', signedIn: true },
  { name: 'recipe-allergens', path: '/recipes/r-bechamel/allergens', signedIn: true },
  { name: 'schedule', path: '/schedules', signedIn: true },
  { name: 'schedule-month', path: '/schedules?view=month', signedIn: true },
  { name: 'schedule-team', path: '/schedules?tab=team', signedIn: true },
  {
    name: 'schedule-edit',
    path: '/schedules?tab=team',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: /Lucía Cocinera/ }).click()
      await p.getByRole('dialog').getByRole('switch', { name: 'Turno partido' }).waitFor()
    },
  },
  { name: 'schedule-templates', path: '/schedules/templates', signedIn: true },
  { name: 'reports', path: '/reports', signedIn: true },
  { name: 'notifications', path: '/notifications', signedIn: true },
  { name: 'notification-settings', path: '/notifications/settings', signedIn: true },
  {
    name: 'offline-inventory',
    path: '/inventory',
    signedIn: true,
    action: async (p) => {
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).waitFor()
      await p.context().setOffline(true)
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
      await p.getByText('Guardado en este dispositivo').waitFor()
    },
  },
  {
    name: 'sync-pending',
    path: '/inventory',
    signedIn: true,
    action: async (p) => {
      // Returning user: every screen is served by the service worker, also offline.
      await p.evaluate(async () => {
        await navigator.serviceWorker.ready
      })
      await p.reload()
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).waitFor()
      await p.context().setOffline(true)
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
      await p.getByRole('button', { name: /Solomillo: Queda poco/ }).click()
      await p.getByRole('status').filter({ hasText: 'pendientes de enviar' }).click()
      await p.getByRole('heading', { name: 'Pendientes de enviar' }).waitFor()
    },
  },
  {
    name: 'sync-conflict',
    path: '/inventory',
    signedIn: true,
    action: async (p) => {
      await p.route('**/rest/v1/rpc/set_quick_status', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            product_id: 'p-cebolla',
            status: 'out',
            quantity: 0,
            stock_version: 3,
            replayed: false,
            conflict: true,
          }),
        }),
      )
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).waitFor()
      await p.context().setOffline(true)
      await p.getByRole('button', { name: /Cebolla: Suficiente/ }).click()
      await p.context().setOffline(false)
      await p.getByRole('status').filter({ hasText: 'revisión' }).click()
      await p.getByRole('heading', { name: 'Necesitan tu revisión' }).waitFor()
    },
  },
  {
    name: 'profile-about',
    path: '/profile',
    signedIn: true,
    action: async (p) => {
      await p.getByText('Datos en este dispositivo').scrollIntoViewIfNeeded()
      await p.mouse.wheel(0, 300)
    },
  },
  {
    name: 'unsupported',
    path: '/',
    signedIn: true,
    action: async (p) => {
      await p.addInitScript(() => {
        delete (Array.prototype as { toSorted?: unknown }).toSorted
      })
      await p.reload()
      await p.getByRole('alert').waitFor()
    },
  },
  { name: 'data', path: '/data', signedIn: true },
  {
    name: 'data-import',
    path: '/data',
    signedIn: true,
    action: async (p) => {
      await p.getByLabel('Elegir archivo CSV').setInputFiles({
        name: 'productos.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Nombre;Unidad\nTomate;kg\nRúcula;kg\nSal Maldon;cucharada\n'),
      })
      await p.getByText('1 nuevo').waitFor()
      await p.getByText('1 nuevo').scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'reports-filters',
    path: '/reports?period=custom&from=2026-11-01&to=2026-11-30&cat=c-meat',
    signedIn: true,
  },
]

const only = process.env.SHOTS?.split(',')

for (const scheme of ['light', 'dark'] as const) {
  for (const s of shots) {
    if (only && !only.includes(s.name)) continue
    test(`${s.name} ${scheme}`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await mockSupabase(page, admin, { signedIn: s.signedIn })
      await page.goto(s.path)
      await page.waitForLoadState('networkidle')
      if (s.action) await s.action(page)
      await page.waitForTimeout(300)
      await page.screenshot({
        path: `.impeccable/review/${info.project.name}-${s.name}-${scheme}.png`,
      })
    })
  }
}
