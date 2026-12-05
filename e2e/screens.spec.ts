import { test } from '@playwright/test'
import { admin, mockSupabase } from './support/mock-api'
import { shots } from './support/screens'

// Design-review captures. Run with: SCREENS=1 npx playwright test screens --project=mobile --project=desktop
test.skip(!process.env.SCREENS, 'screenshots only on demand')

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
