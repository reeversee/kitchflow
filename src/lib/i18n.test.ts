import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  localStorage.clear()
  vi.doUnmock('@/locales/it')
  vi.resetModules()
})

async function freshI18n() {
  vi.resetModules()
  return import('./i18n')
}

describe('language loading', () => {
  it('ships Spanish only; Italian loads when someone starts in it', async () => {
    localStorage.setItem('kitchflow.locale', 'it')
    const { default: i18n, i18nReady } = await freshI18n()
    await i18nReady
    expect(i18n.language).toBe('it')
    expect(i18n.t('app.save')).toBe('Salva')
    expect(document.documentElement.lang).toBe('it')
  })

  it('the last choice wins even if an earlier one is still loading', async () => {
    const { default: i18n, i18nReady, changeLocale } = await freshI18n()
    await i18nReady
    expect(i18n.language).toBe('es')
    changeLocale('it') // needs a download
    changeLocale('es') // immediate
    await vi.waitFor(() => expect(i18n.hasResourceBundle('it', 'translation')).toBe(true))
    await new Promise((r) => setTimeout(r, 0))
    expect(i18n.language).toBe('es')
    expect(document.documentElement.lang).toBe('es')
  })

  it('if Italian cannot be loaded (offline, never cached) the app still starts, in Spanish', async () => {
    localStorage.setItem('kitchflow.locale', 'it')
    vi.doMock('@/locales/it', () => {
      throw new Error('offline')
    })
    const { default: i18n, i18nReady } = await freshI18n()
    await expect(i18nReady).resolves.toBeUndefined()
    expect(i18n.language).toBe('es')
    expect(i18n.t('app.save')).toBe('Guardar')
  })
})
