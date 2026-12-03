import { test } from '@playwright/test'
import { admin, mockSupabase } from './support/mock-api'

// Design-review captures. Run with: SCREENS=1 npx playwright test screens --project=mobile --project=desktop
test.skip(!process.env.SCREENS, 'screenshots only on demand')

const shots: { name: string; path: string; signedIn: boolean; action?: string }[] = [
  { name: 'welcome', path: '/welcome', signedIn: false },
  { name: 'login', path: '/login', signedIn: false },
  { name: 'dashboard', path: '/', signedIn: true },
  { name: 'team', path: '/team', signedIn: true },
  { name: 'invite-sheet', path: '/team/invitations', signedIn: true, action: 'invite' },
  { name: 'settings', path: '/settings', signedIn: true },
  { name: 'more', path: '/more', signedIn: true },
]

for (const scheme of ['light', 'dark'] as const) {
  for (const s of shots) {
    test(`${s.name} ${scheme}`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await mockSupabase(page, admin, { signedIn: s.signedIn })
      await page.goto(s.path)
      await page.waitForLoadState('networkidle')
      if (s.action === 'invite') {
        await page.getByRole('button', { name: 'Nueva invitación' }).first().click()
      }
      await page.waitForTimeout(250)
      await page.screenshot({
        path: `.impeccable/review/${info.project.name}-${s.name}-${scheme}.png`,
        fullPage: false,
      })
    })
  }
}
