import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { LanguageSwitch } from '@/components/system/LanguageSwitch'
import { WelcomeIllustration } from './WelcomeIllustration'

export function WelcomePage() {
  const { t } = useTranslation()
  return (
    <AuthLayout footer={<LanguageSwitch />}>
      <div className="flex flex-col gap-8">
        <WelcomeIllustration />
        <div className="flex flex-col gap-3">
          <h1 className="text-[2.125rem] leading-[1.1] font-bold tracking-[-0.035em] text-balance text-fg">
            {t('auth.welcomeTitle')}
          </h1>
          <p className="text-base text-pretty text-muted">{t('auth.welcomeBody')}</p>
        </div>
        <div className="flex flex-col gap-3">
          <Link
            to="/login"
            className="inline-flex h-14 items-center justify-center rounded-lg bg-primary px-5 text-base font-semibold text-primary-fg transition-[background-color,scale] duration-150 hover:bg-primary-hover active:scale-[0.98] active:bg-primary-active"
          >
            {t('auth.signIn')}
          </Link>
          <Link
            to="/join"
            className="inline-flex h-14 items-center justify-center rounded-lg bg-surface px-5 text-base font-semibold text-fg shadow-xs ring-1 ring-border transition-[background-color,scale] duration-150 ring-inset hover:bg-surface-2 active:scale-[0.98]"
          >
            {t('auth.haveInvitation')}
          </Link>
        </div>
      </div>
    </AuthLayout>
  )
}
