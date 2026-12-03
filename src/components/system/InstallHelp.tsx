import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Smartphone } from 'lucide-react'
import { Button } from '@/components/ui'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
}

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

type Platform = 'ios' | 'android' | 'desktop'
function detectPlatform(): Platform {
  const ua = navigator.userAgent
  if (/iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1))
    return 'ios'
  if (/Android/.test(ua)) return 'android'
  return 'desktop'
}

/** Platform-specific install instructions; uses the native prompt where the browser offers one. */
export function InstallHelp() {
  const { t } = useTranslation()
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [standalone] = useState(isStandalone)
  const platform = detectPlatform()

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setDeferred(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (standalone) return <p className="text-sm text-muted">{t('install.installed')}</p>

  const steps =
    platform === 'ios'
      ? t('install.iosSteps')
      : platform === 'android'
        ? t('install.androidSteps')
        : t('install.desktopSteps')
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <Smartphone className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted">{t('install.body')}</p>
          <p className="text-sm text-fg">{steps}</p>
        </div>
      </div>
      {deferred && (
        <Button
          variant="soft"
          onClick={() => {
            void deferred.prompt()
            setDeferred(null)
          }}
        >
          {t('install.installNow')}
        </Button>
      )}
    </div>
  )
}
