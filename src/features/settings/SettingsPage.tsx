import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { MODULES } from '@/app/modules'
import { Button, Field, Input, PageHeader, Section, Select, Switch } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { TIMEZONES } from '@/features/restaurant/timezones'
import type { ModuleKey } from '@/features/restaurant/types'
import type { Locale } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'

export function SettingsPage() {
  const membership = useActiveMembership()
  const { can } = useRestaurant()
  if (!can('restaurant.configure')) return <ForbiddenPage />
  // Remount the form when the restaurant changes so its draft state starts from fresh values.
  return <SettingsForm key={membership.restaurant_id} />
}

function SettingsForm() {
  const { t } = useTranslation()
  const membership = useActiveMembership()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(membership.restaurant_name)
  const [timezone, setTimezone] = useState(membership.timezone)
  const [locale, setLocale] = useState<Locale>(membership.default_locale)
  const [modules, setModules] = useState<ModuleKey[]>(membership.enabled_modules)

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('update_restaurant', {
        p_restaurant_id: membership.restaurant_id,
        p_name: name.trim(),
        p_timezone: timezone,
        p_default_locale: locale,
        p_enabled_modules: modules,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.show(t('settings.saved'))
      void queryClient.invalidateQueries({ queryKey: ['my-context'] })
    },
    onError: () => toast.show(t('auth.errors.unknown'), { tone: 'error' }),
  })

  const timezones = TIMEZONES.includes(timezone as (typeof TIMEZONES)[number])
    ? TIMEZONES
    : [timezone, ...TIMEZONES]
  const toggleable = MODULES.filter((m) => m.key !== 'home')
  const nameValid = name.trim().length >= 2 && name.trim().length <= 80

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        if (nameValid) save.mutate()
      }}
    >
      <PageHeader
        title={t('settings.title')}
        actions={
          <Button type="submit" loading={save.isPending} disabled={!nameValid}>
            {save.isPending ? t('app.saving') : t('app.save')}
          </Button>
        }
      />
      <Section title={t('settings.restaurant')}>
        <div className="flex flex-col gap-4 p-4">
          <Field label={t('setup.nameLabel')} error={nameValid ? undefined : t('app.required')}>
            <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('settings.timezone')}>
              <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('settings.defaultLocale')}>
              <Select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
                <option value="es">{t('locales.es')}</option>
                <option value="it">{t('locales.it')}</option>
              </Select>
            </Field>
          </div>
        </div>
      </Section>
      <Section title={t('settings.modules')} description={t('settings.modulesHint')}>
        {toggleable.map((m) => {
          const key = m.key as ModuleKey
          return (
            <div key={key} className="px-4">
              <Switch
                label={t(`nav.${key}`)}
                {...(m.status === 'planned' ? { description: t('app.comingSoon') } : {})}
                checked={modules.includes(key)}
                onChange={(on) =>
                  setModules((cur) => (on ? [...cur, key] : cur.filter((k) => k !== key)))
                }
              />
            </div>
          )
        })}
      </Section>
    </form>
  )
}
