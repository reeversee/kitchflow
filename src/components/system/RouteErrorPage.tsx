import { useRouteError } from 'react-router'
import { useIsMutating } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { RefreshCw, TriangleAlert, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui'
import { isChunkLoadError } from '@/lib/chunks'
import { StatePage } from './StatePage'

export function RouteErrorPage() {
  const { t } = useTranslation()
  const error = useRouteError()
  // Reloading never cuts off a save in progress.
  const saving = useIsMutating() > 0
  // Details go to the console for debugging; users get a calm message, never a stack trace.
  console.error(error)
  const reload = (
    <Button disabled={saving} onClick={() => window.location.reload()}>
      {t('app.retry')}
    </Button>
  )
  if (isChunkLoadError(error))
    return (
      <div className="px-4">
        {navigator.onLine ? (
          <StatePage
            icon={<RefreshCw />}
            title={t('states.newVersionTitle')}
            body={t('states.newVersionBody')}
            action={reload}
          />
        ) : (
          <StatePage
            icon={<WifiOff />}
            title={t('states.screenOfflineTitle')}
            body={t('states.screenOfflineBody')}
            action={reload}
          />
        )}
      </div>
    )
  return (
    <div className="px-4">
      <StatePage
        icon={<TriangleAlert />}
        title={t('states.errorTitle')}
        body={t('states.errorBody')}
        action={reload}
      />
    </div>
  )
}
