export type ThemePreference = 'system' | 'light' | 'dark'

const KEY = 'kitchflow.theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

export function readThemePreference(): ThemePreference {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(pref: ThemePreference): void {
  const dark = pref === 'dark' || (pref === 'system' && media().matches)
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#141416' : '#F5F5F7')
}

export function setThemePreference(pref: ThemePreference): void {
  try {
    if (pref === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {
    /* storage unavailable (private mode): theme still applies for this session */
  }
  applyTheme(pref)
}

function onSystemThemeChange() {
  if (readThemePreference() === 'system') applyTheme('system')
}

/** Follows OS changes while the preference is "system". Returns an unsubscribe. */
export function watchSystemTheme(): () => void {
  const mq = media()
  mq.addEventListener('change', onSystemThemeChange)
  return () => mq.removeEventListener('change', onSystemThemeChange)
}
