import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff } from 'lucide-react'

/** Persistent, non-blocking offline notice. Never claims data was saved to the server. */
export function ConnectionStatus() {
  const { t } = useTranslation()
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  if (online) return null
  return (
    <div
      role="status"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] text-sm font-semibold text-warning"
    >
      <WifiOff className="size-4" aria-hidden />
      {t('pwa.offline')}
    </div>
  )
}
