import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const alias = { '@': fileURLToPath(new URL('./src', import.meta.url)) }

export default defineConfig({
  define: { KITCHFLOW_BUILD_ID: JSON.stringify('test'), KITCHFLOW_VERSION: '"0.0.0-test"' },
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/tests/setup.ts'],
          restoreMocks: true,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'db',
          environment: 'node',
          include: ['supabase/tests/**/*.test.ts'],
          // Each file boots its own in-memory Postgres (PGlite); allow time for WASM start-up.
          testTimeout: 30_000,
          hookTimeout: 60_000,
          // Each PGlite reserves a large WASM memory: one per CPU core can exhaust the system's
          // commit limit on a busy machine ("Commit wasm code space … out of memory").
          maxWorkers: 2,
          // A different worker limit needs its own group (runs after the unit tests).
          sequence: { groupOrder: 1 },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/tests/**', 'src/main.tsx'],
    },
  },
})
