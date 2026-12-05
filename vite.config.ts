import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Pins the CSP connect-src of public/_headers to this deployment's Supabase project (the file
 * ships a wildcard placeholder). Without it, injected code could talk to any *.supabase.co
 * project. Cloudflare Pages builds (CF_PAGES) must have the URL; elsewhere it is only a warning.
 */
function pinSupabaseOrigin(url: string | undefined): Plugin {
  const placeholder = "connect-src 'self' https://*.supabase.co;"
  let outDir = 'dist'
  return {
    name: 'kitchflow-pin-csp',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    // Last, after every output is written (public/ is copied late in the build).
    closeBundle: {
      order: 'post',
      handler() {
        const file = join(outDir, '_headers')
        if (!existsSync(file)) this.error('public/_headers was not copied to the build')
        let origin = ''
        try {
          origin = new URL(url ?? '').origin
        } catch {
          origin = ''
        }
        if (!origin.startsWith('https://')) {
          const message =
            'VITE_SUPABASE_URL is not an https URL: CSP connect-src left as a wildcard'
          if (process.env.CF_PAGES) this.error(message)
          this.warn(message)
          return
        }
        const text = readFileSync(file, 'utf8')
        if (!text.includes(placeholder)) this.error('CSP placeholder missing in public/_headers')
        writeFileSync(file, text.replace(placeholder, `connect-src 'self' ${origin};`))
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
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
    pinSupabaseOrigin(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL),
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
            // Everything else used at start-up. Libraries only some screens need (fflate: the ZIP of
            // Copias y datos) stay out, in those screens' own chunks.
            { name: 'vendor', test: /node_modules[\\/](?!fflate[\\/])/, priority: 10 },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}))
