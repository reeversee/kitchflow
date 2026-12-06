// Rasterises the SVG brand marks into the PNG icons the PWA manifest and iOS need.
// Usage: npm run icons   (requires `npx playwright install chromium` once)
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const root = new URL('../', import.meta.url)
const read = (p) => readFile(new URL(p, root), 'utf8')

const jobs = [
  { svg: 'public/assets/brand/isotype.svg', out: 'public/icons/icon-192.png', size: 192 },
  { svg: 'public/assets/brand/isotype.svg', out: 'public/icons/icon-512.png', size: 512 },
  { svg: 'scripts/icon-maskable.svg', out: 'public/icons/icon-maskable-512.png', size: 512 },
  { svg: 'scripts/icon-apple.svg', out: 'public/apple-touch-icon.png', size: 180 },
  { svg: 'public/assets/brand/isotype.svg', out: 'public/icons/favicon-32.png', size: 32 },
]

await mkdir(new URL('public/icons/', root), { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
for (const job of jobs) {
  const svg = await read(job.svg)
  await page.setViewportSize({ width: job.size, height: job.size })
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${job.size}" height="${job.size}" `)}</body></html>`,
  )
  const png = await page.screenshot({
    omitBackground: true,
    clip: { x: 0, y: 0, width: job.size, height: job.size },
  })
  await writeFile(new URL(job.out, root), png)
  console.log('wrote', job.out)
}
await browser.close()
