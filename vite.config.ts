import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Changes with every build: the offline cache of an older version is never read by a newer one.
  define: {
    KITCHFLOW_BUILD_ID: JSON.stringify(Date.now().toString(36)),
    KITCHFLOW_VERSION: JSON.stringify(
      (
        JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
          version: string
        }
      ).version,
    ),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // The app shows its own "new version available" prompt; never reload silently.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'KitchFlow',
        short_name: 'KitchFlow',
        description: 'Gestión de cocina profesional: inventario, pedidos, tareas y APPCC.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#101014',
        theme_color: '#101014',
        categories: ['productivity', 'business', 'food'],
        // Opening the app again focuses the window already open (keeping whatever was on
        // screen, e.g. a half-filled form) instead of starting another.
        launch_handler: { client_mode: ['focus-existing', 'auto'] },
        prefer_related_applications: false,
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        // Spanish/Italian only need Latin glyphs; other Inter subsets load on demand via unicode-range.
        globIgnores: ['**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        navigateFallback: '/index.html',
        // Never cache Supabase API responses in the SW: data caching is handled
        // explicitly (per user + restaurant) in IndexedDB so it can be wiped on logout.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: 'hidden', // generated for debugging, not referenced by served files
    chunkSizeWarningLimit: 300,
    rolldownOptions: {
      output: {
        // Stable vendor chunks: app deploys don't invalidate the (large, rarely changing) libraries.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            { name: 'vendor-router', test: /node_modules[\\/](react-router)[\\/]/, priority: 25 },
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 20 },
            {
              name: 'vendor-forms',
              test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/,
              priority: 15,
            },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
})
