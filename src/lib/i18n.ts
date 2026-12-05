import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import es from '@/locales/es'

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

/**
 * Spanish (source and fallback) ships with the app; Italian (~20 KB) is fetched only by those who
 * use it. The service worker precaches it like every other file, so it also works offline.
 */
const loaders: Record<Exclude<Locale, 'es'>, () => Promise<{ default: typeof es }>> = {
  it: () => import('@/locales/it'),
}

/** Loads a language's texts if they are not there yet (tests and changeLocale). */
export async function ensureLocale(locale: Locale): Promise<void> {
  if (locale === 'es' || i18n.hasResourceBundle(locale, 'translation')) return
  const { default: messages } = await loaders[locale]()
  i18n.addResourceBundle(locale, 'translation', messages)
}

/** Only the latest choice applies: a slow load must not override a later pick. */
let latest = 0

async function applyLocale(locale: Locale): Promise<void> {
  const request = ++latest
  try {
    await ensureLocale(locale)
  } catch {
    return // could not load (e.g. offline before it was ever cached): keep the current language
  }
  if (request !== latest) return
  await i18n.changeLanguage(locale)
  document.documentElement.lang = locale
}

export function changeLocale(locale: Locale): void {
  try {
    localStorage.setItem(KEY, locale)
  } catch {
    /* ignore */
  }
  void applyLocale(locale)
}

/**
 * Resolves once the person's language is ready: render after it (no flash of Spanish). Never
 * rejects: whatever happens, the app renders (in Spanish at worst).
 */
export const i18nReady: Promise<void> = i18n
  .use(initReactI18next)
  .init({
    resources: { es: { translation: es } },
    lng: 'es',
    fallbackLng: 'es',
    supportedLngs: LOCALES,
    partialBundledLanguages: true,
    interpolation: { escapeValue: false }, // React already escapes
    returnNull: false,
  })
  .then(() => applyLocale(detectInitialLocale()))
  .catch(() => {})
  .finally(() => {
    document.documentElement.lang = i18n.language
  })

export default i18n
