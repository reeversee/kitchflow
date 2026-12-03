import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/index.css'
import '@/lib/i18n'
import { applyTheme, readThemePreference, watchSystemTheme } from '@/lib/theme'
import { App } from '@/app/App'

applyTheme(readThemePreference())
watchSystemTheme()

const root = document.getElementById('root')
if (!root) throw new Error('Root element missing')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
