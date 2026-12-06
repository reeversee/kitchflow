import { useTranslation } from 'react-i18next'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { RedeemInvitationForm } from './RedeemInvitationForm'

export function NoAccessPage() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  return (
    <AuthLayout
      footer={
        <Button variant="ghost" onClick={() => void signOut()}>
          {t('auth.signOut')}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-[-0.025em] text-balance lg:text-4xl">
            {t('setup.noAccessTitle')}
          </h1>
          <p className="text-[0.9375rem] text-muted">{t('setup.noAccessBody')}</p>
        </div>
        <RedeemInvitationForm />
      </div>
    </AuthLayout>
  )
}
