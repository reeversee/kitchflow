import { expect, test } from '@playwright/test'
import { admin, mockSupabase } from './support/mock-api'

// Performance budget (docs/ARCHITECTURE.md): LCP < 2.5 s on a mid-range phone with 4G. Cold
// start (empty cache, first visit) with the CPU slowed 4×. "4g" is the budget; "slow-4g"
// (Lighthouse's harsh mobile profile) is only reported, to see how far a bad signal pushes it.
// After the first visit the service worker serves the app from the phone: no download at all.
// On demand: PERF=1 npx playwright test perf --project=mobile --workers=1
test.skip(!process.env.PERF, 'performance measurement only on demand')
test.skip(({ browserName }) => browserName !== 'chromium', 'needs Chrome DevTools throttling')

const networks = {
  '4g': { latency: 100, down: 9 * 1024 * 1024, up: 1.5 * 1024 * 1024, budget: 2_500 },
  'slow-4g': { latency: 150, down: 1.6 * 1024 * 1024, up: 750 * 1024, budget: null },
}

const screens = [
  { name: 'welcome', path: '/welcome', signedIn: false, ready: 'Tu cocina, en armonía.' },
  // Italian texts load before the first render: their startup is longer.
  {
    name: 'welcome-it',
    path: '/welcome',
    signedIn: false,
    ready: 'La tua cucina, in armonia.',
    locale: 'it',
  },
  { name: 'home', path: '/', signedIn: true, ready: 'Hoy' },
  { name: 'inventory', path: '/inventory', signedIn: true, ready: 'Inventario' },
]

type Lcp = { lcp: number }

for (const [network, n] of Object.entries(networks)) {
  for (const s of screens) {
    test(`LCP ${s.name} on ${network}, CPU 4× slower`, async ({ page }) => {
      await mockSupabase(page, admin, { signedIn: s.signedIn })
      if (s.locale)
        await page.addInitScript((l) => localStorage.setItem('kitchflow.locale', l), s.locale)
      // Keep the latest LCP candidate from the very start of the navigation.
      await page.addInitScript(() => {
        const w = window as unknown as Lcp
        w.lcp = 0
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) w.lcp = e.startTime
        }).observe({ type: 'largest-contentful-paint', buffered: true })
      })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: n.latency,
        downloadThroughput: n.down / 8,
        uploadThroughput: n.up / 8,
      })
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })

      await page.goto(s.path)
      await expect(page.getByRole('heading', { name: s.ready }).first()).toBeVisible({
        timeout: 20_000,
      })
      // Let the screen finish (data, images, late chunks) so a later, larger paint is counted.
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(1_000)
      const lcp = await page.evaluate(() => (window as unknown as Lcp).lcp)
      expect(lcp).toBeGreaterThan(0)
      process.stdout.write(`LCP ${s.name} ${network}: ${Math.round(lcp)} ms\n`)
      if (n.budget) expect(lcp).toBeLessThan(n.budget)
    })
  }
}
