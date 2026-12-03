import { useTranslation } from 'react-i18next'
import { Database } from 'lucide-react'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { EmptyState } from '@/components/ui'

export function ConfigMissingPage() {
  const { t } = useTranslation()
  return (
    <AuthLayout>
      <EmptyState
        titleAs="h1"
        icon={<Database />}
        title={t('states.configTitle')}
        body={t('states.configBody')}
      />
    </AuthLayout>
  )
}
