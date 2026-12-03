import { useTranslation } from 'react-i18next'
import { Compass } from 'lucide-react'
import { StatePage } from './StatePage'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <StatePage
      icon={<Compass />}
      title={t('states.notFoundTitle')}
      body={t('states.notFoundBody')}
    />
  )
}
