import { useRouteError } from 'react-router'
import { useTranslation } from 'react-i18next'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui'
import { StatePage } from './StatePage'

export function RouteErrorPage() {
  const { t } = useTranslation()
  const error = useRouteError()
  // Details go to the console for debugging; users get a calm message, never a stack trace.
  console.error(error)
  return (
    <div className="px-4">
      <StatePage
        icon={<TriangleAlert />}
        title={t('states.errorTitle')}
        body={t('states.errorBody')}
        action={<Button onClick={() => window.location.reload()}>{t('app.retry')}</Button>}
      />
    </div>
  )
}
