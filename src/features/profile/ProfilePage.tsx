import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import {
  Button,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Section,
  SegmentedControl,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { AboutApp } from '@/components/system/AboutApp'
import { InstallHelp } from '@/components/system/InstallHelp'
import { useAuth } from '@/features/auth/AuthProvider'
import { useOffline } from '@/features/offline/OfflineProvider'
import { RedeemInvitationForm } from '@/features/restaurant/RedeemInvitationForm'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { changeLocale, type Locale } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import { readThemePreference, setThemePreference, type ThemePreference } from '@/lib/theme'

export function ProfilePage() {
  const { t, i18n } = useTranslation()
  const { session, signOut } = useAuth()
  // Everything this device still has to send (also for other restaurants): lost on sign-out.
  const unsent = useOffline().ops.length
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const { context } = useRestaurant()
  const membership = useActiveMembership()
  const toast = useToast()
  const queryClient = useQueryClient()
  // The shell renders only after my_context loaded, so the initial values are already correct.
  const [name, setName] = useState(context?.profile?.display_name ?? '')
  const [theme, setTheme] = useState<ThemePreference>(
    context?.profile?.theme ?? readThemePreference(),
  )
  const locale: Locale = i18n.language === 'it' ? 'it' : 'es'

  const save = useMutation({
    mutationFn: async (patch: { name?: string; locale?: Locale; theme?: ThemePreference }) => {
      const { error } = await supabase.rpc('upsert_my_profile', {
        p_display_name: (patch.name ?? name).trim(),
        p_locale: patch.locale ?? locale,
        p_theme: patch.theme ?? theme,
      })
      if (error) throw error
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['my-context'] }),
    onError: () => toast.show(t('auth.errors.unknown'), { tone: 'error' }),
  })

  const nameValid = name.trim().length >= 1 && name.trim().length <= 80

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('profile.title')} description={session?.user.email} />

      <Section>
        <form
          className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            if (nameValid) save.mutate({ name }, { onSuccess: () => toast.show(t('app.saved')) })
          }}
        >
          <Field label={t('profile.name')} className="flex-1">
            <Input
              value={name}
              maxLength={80}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={!nameValid} loading={save.isPending}>
            {t('app.save')}
          </Button>
        </form>
      </Section>

      <Section>
        <div className="flex flex-col gap-5 p-4">
          <SegmentedControl
            label={t('profile.language')}
            value={locale}
            onChange={(v) => {
              changeLocale(v)
              save.mutate({ locale: v })
            }}
            options={[
              { value: 'es', label: t('locales.es') },
              { value: 'it', label: t('locales.it') },
            ]}
          />
          <SegmentedControl
            label={t('profile.theme')}
            value={theme}
            onChange={(v) => {
              setTheme(v)
              setThemePreference(v)
              save.mutate({ theme: v })
            }}
            options={[
              { value: 'system', label: t('profile.themeSystem') },
              { value: 'light', label: t('profile.themeLight') },
              { value: 'dark', label: t('profile.themeDark') },
            ]}
          />
        </div>
      </Section>

      <Section title={t('profile.install')}>
        <div id="install" className="p-4">
          <InstallHelp />
        </div>
      </Section>

      <Section title={t('about.title')}>
        <AboutApp />
      </Section>

      <Section title={t('profile.joinAnother')} description={t('profile.joinAnotherHint')}>
        <div className="p-4">
          <RedeemInvitationForm onJoined={() => toast.show(t('app.saved'))} />
        </div>
      </Section>

      <Section title={t('profile.session')}>
        <div className="flex items-center justify-between gap-3 p-4">
          <span className="text-sm text-muted">
            {membership.restaurant_name} · {t(`roles.${membership.role}`)}
          </span>
          <Button
            variant="danger"
            icon={<LogOut className="size-[1.125rem]" />}
            onClick={() => (unsent > 0 ? setConfirmSignOut(true) : void signOut())}
          >
            {t('auth.signOut')}
          </Button>
        </div>
      </Section>
      <ConfirmDialog
        open={confirmSignOut}
        title={t('auth.signOut')}
        body={t('offline.signOutPending', { count: unsent })}
        confirmLabel={t('offline.signOutAnyway')}
        destructive
        onConfirm={() => void signOut()}
        onClose={() => setConfirmSignOut(false)}
      />
    </div>
  )
}
