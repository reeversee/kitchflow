import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui'
import { useAppUpdate } from './AppUpdates'

/**
 * "New version" reminder. Updating is always the person's choice (never mid-service), it waits
 * for any save in progress, and "Later" only pauses the reminder (it is also in Profile).
 */
export function UpdatePrompt() {
  const { t } = useTranslation()
  const update = useAppUpdate()
  if (!update.available || update.snoozed) return null
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-50 mx-auto flex max-w-md animate-toast-in items-center gap-3 rounded-lg border border-border bg-surface p-3 pl-4 shadow-lg lg:bottom-6"
    >
      <RefreshCw className="size-5 shrink-0 text-accent" aria-hidden />
      <p className="flex-1 text-sm font-medium">
        {update.busy ? t('pwa.updateWaiting') : t('pwa.updateAvailable')}
      </p>
      <Button size="sm" variant="ghost" onClick={update.snooze}>
        {t('pwa.later')}
      </Button>
      <Button size="sm" disabled={update.busy} onClick={update.apply}>
        {t('pwa.updateNow')}
      </Button>
    </div>
  )
}
