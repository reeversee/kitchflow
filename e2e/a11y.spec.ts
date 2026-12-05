import { appendFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { admin, mockSupabase } from './support/mock-api'
import { shots } from './support/screens'

// WCAG 2.2 AA check (axe-core) of every screen in light and dark, with the mocked API.
// Run with: npm run test:a11y (CI too)
// A11Y_REPORT=<file> appends every violation as JSON lines instead of failing (for audits).
test.skip(!process.env.A11Y, 'accessibility scan: npm run test:a11y')
test.skip(({ browserName }) => browserName !== 'chromium', 'one engine is enough for axe')

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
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
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      const found = violations.map((v) => ({
        screen: `${info.project.name}/${s.name}/${scheme}`,
        rule: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => ({
          target: n.target.join(' '),
          html: n.html.slice(0, 160),
          detail: n.failureSummary?.split('\n').slice(1).join(' ').slice(0, 240),
        })),
      }))
      // House rule (CLAUDE.md), stricter than WCAG's 24 px: on phones every control is at least
      // 44 × 44 px. Links inside running text are exempt (WCAG 2.5.8 inline exception).
      if (info.project.name === 'mobile') {
        const small = await page.evaluate(() => {
          // An input inside its label (checkbox, radio, file) is operated through the whole label.
          // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs in the page
          const hitArea = (el: HTMLElement) =>
            el.matches('input') ? ((el.closest('label') as HTMLElement | null) ?? el) : el
          return [
            ...document.querySelectorAll<HTMLElement>(
              'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=switch], [role=checkbox], [role=radio], [role=tab], summary',
            ),
          ]
            .filter((el) => {
              // Only what cannot be touched is skipped: aria-hidden alone still takes taps.
              if (el.closest('[inert]')) return false
              const style = getComputedStyle(el)
              if (style.visibility === 'hidden' || style.display === 'none') return false
              const target = hitArea(el)
              const r = target.getBoundingClientRect()
              if (r.width === 0 || r.height === 0) return false
              // WCAG 2.5.8 inline exception: a link inside a sentence. The sentence is the
              // parent's own text, not counting other controls (a row of small links is no prose).
              if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') {
                const parent = el.parentElement
                if (parent) {
                  const controls = parent.querySelectorAll('a, button, [role=button]')
                  const controlText = [...controls].reduce(
                    (n, c) => n + (c.textContent?.trim().length ?? 0),
                    0,
                  )
                  const prose = (parent.textContent?.trim().length ?? 0) - controlText
                  if (prose >= 20) return false
                }
              }
              return r.width < 43.5 || r.height < 43.5
            })
            .map((el) => {
              const r = hitArea(el).getBoundingClientRect()
              const name = (el.getAttribute('aria-label') ?? el.textContent ?? '')
                .trim()
                .slice(0, 40)
              return `${el.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}×${Math.round(r.height)}`
            })
        })
        found.push(
          ...small.map((element) => ({
            screen: `${info.project.name}/${s.name}/${scheme}`,
            rule: 'target-44',
            impact: 'moderate' as const,
            help: `Touch target under 44 × 44 px: ${element}`,
            nodes: [],
          })),
        )
      }
      if (process.env.A11Y_REPORT) {
        for (const f of found) appendFileSync(process.env.A11Y_REPORT, `${JSON.stringify(f)}\n`)
        return
      }
      expect(found).toEqual([])
    })
  }
}
