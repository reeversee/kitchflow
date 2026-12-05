// WCAG 2.2 AA scan (axe-core) of every screen, light and dark, on phone and desktop.
// Usage: npm run test:a11y [-- --project=mobile]   (SHOTS=name,name to scan only some screens)
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const projects = args.some((a) => a.startsWith('--project'))
  ? []
  : ['--project=mobile', '--project=desktop']
const result = spawnSync('npx', ['playwright', 'test', 'a11y', ...projects, ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, A11Y: '1' },
})
process.exit(result.status ?? 1)
