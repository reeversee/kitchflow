import { lazy, Suspense } from 'react'
import { PowerOff } from 'lucide-react'
import { StatePage } from '@/components/system/StatePage'
import type { ModuleKey } from '@/features/restaurant/types'
import { Navigate, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AppShell } from '@/components/layout/AppShell'
import { ConfigMissingPage } from '@/components/system/ConfigMissingPage'
import { FullPageLoader } from '@/components/system/FullPageLoader'
import { useAuth } from '@/features/auth/AuthProvider'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { env } from '@/lib/env'
import { Alert, Button } from '@/components/ui'
import { AuthLayout } from '@/components/layout/AuthLayout'

const SetupRestaurantPage = lazy(() =>
  import('@/features/restaurant/SetupRestaurantPage').then((m) => ({
    default: m.SetupRestaurantPage,
  })),
)
const NoAccessPage = lazy(() =>
  import('@/features/restaurant/NoAccessPage').then((m) => ({ default: m.NoAccessPage })),
)

export function PageSuspense({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-[50dvh]" aria-busy="true" />}>{children}</Suspense>
  )
}

/** Pages only for signed-out visitors. */
export function PublicOnly() {
  const { t } = useTranslation()
  const { session, loading } = useAuth()
  if (!env.isConfigured) return <ConfigMissingPage />
  if (loading) return <FullPageLoader label={t('app.loading')} />
  if (session) return <Navigate to="/" replace />
  return <Outlet />
}

/** Signed-in area: resolves membership state before showing the app shell. */
export function ProtectedApp() {
  const { t } = useTranslation()
  const { session, loading } = useAuth()
  const { context, isLoading, error, refetch, active } = useRestaurant()

  if (!env.isConfigured) return <ConfigMissingPage />
  if (loading) return <FullPageLoader label={t('app.loading')} />
  if (!session) return <Navigate to="/welcome" replace />
  if (isLoading) return <FullPageLoader label={t('app.loading')} />
  if (error || !context) {
    return (
      <AuthLayout>
        <div className="flex flex-col gap-4">
          <Alert tone="danger" title={t('states.errorTitle')}>
            {navigator.onLine ? t('states.errorBody') : t('auth.errors.network')}
          </Alert>
          <Button onClick={() => void refetch()}>{t('app.retry')}</Button>
        </div>
      </AuthLayout>
    )
  }
  if (!active) {
    return (
      <Suspense fallback={<FullPageLoader label={t('app.loading')} />}>
        {context.is_platform_admin ? <SetupRestaurantPage /> : <NoAccessPage />}
      </Suspense>
    )
  }
  return <AppShell />
}

/** Hides a module the admin has switched off for this restaurant (data is kept). */
export function ModuleGate({ module, children }: { module: ModuleKey; children: React.ReactNode }) {
  const { t } = useTranslation()
  const { moduleEnabled } = useRestaurant()
  if (moduleEnabled(module)) return <>{children}</>
  return (
    <StatePage
      icon={<PowerOff />}
      title={t('states.moduleDisabledTitle', { module: t(`nav.${module}`) })}
      body={t('states.moduleDisabledBody')}
    />
  )
}
