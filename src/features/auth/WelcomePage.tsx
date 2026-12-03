import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Boxes, ClipboardCheck, ShoppingCart, Thermometer } from 'lucide-react'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { LanguageSwitch } from '@/components/system/LanguageSwitch'

const POINTS = [
  { icon: Boxes, key: 'nav.inventory' },
  { icon: ShoppingCart, key: 'nav.purchasing' },
  { icon: ClipboardCheck, key: 'nav.tasks' },
  { icon: Thermometer, key: 'nav.haccp' },
] as const

export function WelcomePage() {
  const { t } = useTranslation()
  return (
    <AuthLayout footer={<LanguageSwitch />}>
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-[2rem] leading-[1.1] font-bold tracking-[-0.035em] text-balance text-fg">
            {t('auth.welcomeTitle')}
          </h1>
          <p className="text-base text-pretty text-muted">{t('auth.welcomeBody')}</p>
        </div>
        <ul className="grid grid-cols-2 gap-2" aria-hidden>
          {POINTS.map(({ icon: Icon, key }) => (
            <li
              key={key}
              className="flex items-center gap-2.5 rounded-md border border-border bg-surface px-3 py-2.5 text-sm font-medium text-fg"
            >
              <Icon className="size-4 text-accent" />
              {t(key)}
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2.5">
          <Link
            to="/login"
            className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-base font-semibold text-primary-fg shadow-xs hover:bg-primary-hover active:bg-primary-active"
          >
            {t('auth.signIn')}
          </Link>
          <Link
            to="/join"
            className="inline-flex h-12 items-center justify-center rounded-lg border border-border-strong bg-surface px-5 text-base font-semibold text-fg hover:bg-surface-2"
          >
            {t('auth.haveInvitation')}
          </Link>
        </div>
      </div>
    </AuthLayout>
  )
}
