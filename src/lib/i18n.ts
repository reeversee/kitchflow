import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import es from '@/locales/es'
import it from '@/locales/it'

export const LOCALES = ['es', 'it'] as const
export type Locale = (typeof LOCALES)[number]

const KEY = 'kitchflow.locale'

export function isLocale(v: unknown): v is Locale {
  return v === 'es' || v === 'it'
}

/** Order: explicit user choice (stored) → browser language → Spanish. */
export function detectInitialLocale(): Locale {
  try {
    const stored = localStorage.getItem(KEY)
    if (isLocale(stored)) return stored
  } catch {
    /* ignore */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'es'
  return isLocale(nav) ? nav : 'es'
}

export function changeLocale(locale: Locale): void {
  try {
    localStorage.setItem(KEY, locale)
  } catch {
    /* ignore */
  }
  void i18n.changeLanguage(locale)
  document.documentElement.lang = locale
}

void i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, it: { translation: it } },
  lng: detectInitialLocale(),
  fallbackLng: 'es',
  supportedLngs: LOCALES,
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
})

document.documentElement.lang = i18n.language

export default i18n
