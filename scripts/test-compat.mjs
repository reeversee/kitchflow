// Runs the core e2e specs on real WebKit (Safari's engine) and Firefox.
// Usage: npm run test:compat [-- --project=webkit]   (first: npx playwright install webkit firefox)
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const projects = args.some((a) => a.startsWith('--project'))
  ? []
  : ['--project=webkit', '--project=firefox']
const result = spawnSync('npx', ['playwright', 'test', ...projects, ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, COMPAT: '1' },
})
process.exit(result.status ?? 1)
