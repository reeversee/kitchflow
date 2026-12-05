import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Alert, ListSkeleton, PageHeader, Section, Switch, useToast } from '@/components/ui'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { useNotificationPreferences, useSetPreference } from './api'
import { kindsFor } from './logic'

export function NotificationSettingsPage() {
  const { t } = useTranslation()
  const { role, enabled_modules: modules } = useActiveMembership()
  const muted = useNotificationPreferences()
  const save = useSetPreference()
  const toast = useToast()
  const kinds = kindsFor(role, modules)

  return (
    <div className="flex flex-col gap-5 pb-4">
      <Link
        to="/notifications"
        aria-label={t('app.back')}
        className="-mb-4 -ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
      >
        <ArrowLeft className="size-5" aria-hidden />
      </Link>
      <PageHeader
        title={t('notifications.settingsTitle')}
        description={t('notifications.settingsHint')}
      />
      {muted.isLoading ? (
        <ListSkeleton rows={6} />
      ) : muted.isError || !muted.data ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <Section>
          {kinds.map((kind) => {
            const pending = save.isPending && save.variables?.kind === kind
            const checked = pending ? save.variables!.enabled : !muted.data.has(kind)
            return (
              <div key={kind} className="px-4">
                <Switch
                  label={t(`notifications.kinds.${kind}`)}
                  description={t(`notifications.hints.${kind}`)}
                  checked={checked}
                  disabled={save.isPending}
                  onChange={(enabled) =>
                    save.mutate(
                      { kind, enabled },
                      {
                        onError: () => toast.show(t('notifications.saveError'), { tone: 'error' }),
                      },
                    )
                  }
                />
              </div>
            )
          })}
        </Section>
      )}
      <p className="text-sm text-muted">{t('notifications.inApp')}</p>
    </div>
  )
}
