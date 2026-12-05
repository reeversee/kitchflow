import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui'
import { installPlatform, isStandalone } from '@/lib/platform'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/**
 * Install instructions for the browser actually in use; the native prompt where the browser
 * offers one (Chrome, Edge, Samsung). In-app browsers (Instagram, WhatsApp…) cannot install:
 * the person is told to open the link in their browser.
 */
export function InstallHelp() {
  const { t } = useTranslation()
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState<'app' | 'now' | null>(() =>
    isStandalone() ? 'app' : null,
  )
  const [platform] = useState(() => installPlatform(navigator.userAgent, navigator.maxTouchPoints))

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setDeferred(null)
      setInstalled('now')
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed)
    return (
      <p className="flex items-center gap-2 text-sm text-fg">
        <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
        {installed === 'app' ? t('install.installed') : t('install.justInstalled')}
      </p>
    )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <Smartphone className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-muted">{t('install.body')}</p>
          <p className="text-sm text-fg" data-platform={platform}>
            {t(`install.steps.${platform}`)}
          </p>
          {(platform === 'ios-safari' || platform === 'ios-other') && (
            <p className="text-sm text-muted">{t('install.iosStorage')}</p>
          )}
        </div>
      </div>
      {deferred && (
        <Button
          variant="soft"
          onClick={() => {
            void deferred.prompt()
            void deferred.userChoice.then((choice) => {
              if (choice.outcome === 'accepted') setInstalled('now')
            })
            setDeferred(null)
          }}
        >
          {t('install.installNow')}
        </Button>
      )}
    </div>
  )
}
