import { useTranslation } from 'react-i18next'
import { Shield } from 'lucide-react'
import { StatePage } from './StatePage'

export function ForbiddenPage() {
  const { t } = useTranslation()
  return (
    <StatePage
      icon={<Shield />}
      title={t('states.forbiddenTitle')}
      body={t('states.forbiddenBody')}
    />
  )
}
