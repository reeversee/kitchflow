import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { env } from '@/lib/env'
import { protectStorage, storageProtection, type StorageProtection } from '@/lib/storage'
import { useAppUpdate, type CheckResult } from './AppUpdates'

/** Build date from the build id (a base-36 timestamp); null in tests or dev. */
function builtOn(): Date | null {
  const ms = parseInt(KITCHFLOW_BUILD_ID, 36)
  return Number.isFinite(ms) && ms > 1_600_000_000_000 ? new Date(ms) : null
}

/** Version, updates and how safe this device's data is: what support needs to know. */
export function AboutApp() {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const update = useAppUpdate()
  const [checking, setChecking] = useState(false)
  const [protection, setProtection] = useState<StorageProtection>('unknown')
  const built = builtOn()

  useEffect(() => {
    void storageProtection().then(setProtection)
  }, [])

  const MESSAGES: Record<Exclude<CheckResult, 'available'>, string> = {
    current: t('about.upToDate'),
    offline: t('about.checkOffline'),
    unsupported: t('about.checkUnsupported'),
    failed: t('about.checkFailed'),
  }

  return (
    <div className="flex flex-col divide-y divide-border">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-fg">
            {t('about.version', { version: env.appVersion })}
          </span>
          <span className="text-sm text-muted">
            {update.available
              ? t('about.updateReady')
              : built
                ? t('about.builtOn', {
                    date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' }).format(
                      built,
                    ),
                  })
                : null}
          </span>
        </div>
        {update.available ? (
          <Button disabled={update.busy} onClick={update.apply}>
            {update.busy ? t('pwa.updateWaiting') : t('pwa.updateNow')}
          </Button>
        ) : (
          <Button
            variant="secondary"
            loading={checking}
            icon={<RefreshCw className="size-4" aria-hidden />}
            onClick={() => {
              setChecking(true)
              void update.check().then((result) => {
                setChecking(false)
                if (result !== 'available') toast.show(MESSAGES[result], { tone: 'info' })
              })
            }}
          >
            {t('about.check')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-fg">{t('about.storageTitle')}</span>
          <span className="text-sm text-muted">{t(`about.storage.${protection}`)}</span>
        </div>
        {protection === 'evictable' && (
          <Button
            variant="secondary"
            icon={<ShieldCheck className="size-4" aria-hidden />}
            onClick={() =>
              void protectStorage().then((result) => {
                setProtection(result)
                if (result !== 'protected') toast.show(t('about.protectDenied'), { tone: 'info' })
              })
            }
          >
            {t('about.protect')}
          </Button>
        )}
      </div>
    </div>
  )
}
