/**
 * Performance budget (docs/ARCHITECTURE.md): fails the build when the JavaScript a phone must
 * download before the first screen grows past the budget, or a single screen's chunk does.
 * Sizes are gzip, as served. Run after `vite build` (part of `npm run check`).
 *
 * "Initial" is the app shell index.html preloads. On top of it come the first screen's own chunk
 * (≤ CHUNK_KB) and, for Italian speakers, the Italian texts (awaited before the first render, so
 * counted in their own startup total). The end-to-end check is LCP (e2e/perf.spec.ts).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const INITIAL_KB = 280
const INITIAL_IT_KB = 305
const CHUNK_KB = 15
// Loaded on demand but not screens: shared form libraries and the Italian texts.
const SHARED = /^(vendor-forms|it)-/

const dist = new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const assets = join(dist, 'assets')
const kb = (file) => gzipSync(readFileSync(join(assets, file))).length / 1024

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const initial = new Set([...html.matchAll(/\/assets\/([^"]+\.js)"/g)].map((m) => m[1]))
const total = [...initial].reduce((sum, f) => sum + kb(f), 0)

const italian = readdirSync(assets).find((f) => /^it-.*\.js$/.test(f))
const totalIt = total + (italian ? kb(italian) : 0)

const problems = []
if (!italian) problems.push('Italian texts chunk (it-*.js) not found')
if (total > INITIAL_KB)
  problems.push(`initial JS ${total.toFixed(1)} KB gzip > budget ${INITIAL_KB} KB`)
if (totalIt > INITIAL_IT_KB)
  problems.push(`initial JS in Italian ${totalIt.toFixed(1)} KB gzip > budget ${INITIAL_IT_KB} KB`)
for (const file of readdirSync(assets)) {
  if (!file.endsWith('.js') || initial.has(file) || SHARED.test(file)) continue
  const size = kb(file)
  if (size > CHUNK_KB) problems.push(`${file} ${size.toFixed(1)} KB gzip > ${CHUNK_KB} KB`)
}

if (problems.length) {
  console.error(`Bundle budget exceeded:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(
  `Bundle budget OK: initial JS ${total.toFixed(1)} / ${INITIAL_KB} KB gzip (Italian ${totalIt.toFixed(1)} / ${INITIAL_IT_KB})`,
)
