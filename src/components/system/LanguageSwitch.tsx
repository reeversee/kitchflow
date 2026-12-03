import { useTranslation } from 'react-i18next'
import { Languages } from 'lucide-react'
import { changeLocale, LOCALES, type Locale } from '@/lib/i18n'
import { cn } from '@/lib/cn'

/** Compact language toggle for screens before sign-in. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { t, i18n } = useTranslation()
  return (
    <div className={cn('inline-flex items-center gap-1', className)}>
      <Languages className="size-4 text-muted" aria-hidden />
      {LOCALES.map((l: Locale) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={i18n.language === l}
          onClick={() => changeLocale(l)}
          className={cn(
            'min-h-11 rounded-md px-2.5 text-sm font-medium',
            i18n.language === l ? 'text-fg' : 'text-muted hover:text-fg',
          )}
        >
          {t(`locales.${l}`)}
        </button>
      ))}
    </div>
  )
}
