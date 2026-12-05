import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/index.css'
import { i18nReady } from '@/lib/i18n'
import { applyTheme, readThemePreference, watchSystemTheme } from '@/lib/theme'
import { App } from '@/app/App'
import { isStandalone } from '@/lib/platform'
import { protectStorageWhenInstalled } from '@/lib/storage'

const root = document.getElementById('root')
// compat.js already explained that this browser is too old: do not start a broken app.
if (root && !window.kitchflowUnsupported) {
  applyTheme(readThemePreference())
  watchSystemTheme()
  protectStorageWhenInstalled(isStandalone(), navigator.userAgent)
  void i18nReady.then(() =>
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
}
