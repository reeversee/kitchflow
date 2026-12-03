import { useTranslation } from 'react-i18next'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui'

/**
 * Controlled updates: a new service worker waits until the user chooses to reload,
 * so nobody loses a half-filled form in the middle of service.
 */
export function UpdatePrompt() {
  const { t } = useTranslation()
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Check for updates hourly while the app is open (one tiny request; no aggressive polling).
      if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000)
    },
  })
  if (!needRefresh) return null
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-50 mx-auto flex max-w-md animate-toast-in items-center gap-3 rounded-lg border border-border bg-surface p-3 pl-4 shadow-lg lg:bottom-6"
    >
      <RefreshCw className="size-5 shrink-0 text-accent" aria-hidden />
      <p className="flex-1 text-sm font-medium">{t('pwa.updateAvailable')}</p>
      <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
        {t('pwa.later')}
      </Button>
      <Button size="sm" onClick={() => void updateServiceWorker(true)}>
        {t('pwa.updateNow')}
      </Button>
    </div>
  )
}
