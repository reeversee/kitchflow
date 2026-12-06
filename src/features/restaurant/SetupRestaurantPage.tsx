import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, Field, Input, Select } from '@/components/ui'
import { supabase } from '@/lib/supabase'
import { TIMEZONES } from './timezones'
import { useRestaurant } from './RestaurantProvider'

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  timezone: z.enum(TIMEZONES),
  locale: z.enum(['es', 'it']),
})
type Values = z.infer<typeof schema>

/** Only platform admins reach this screen; the RPC enforces it again server-side. */
export function SetupRestaurantPage() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { setActive } = useRestaurant()
  const [error, setError] = useState(false)
  const { register, handleSubmit, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { timezone: 'Atlantic/Canary', locale: i18n.language === 'it' ? 'it' : 'es' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setError(false)
    const { data, error: rpcError } = await supabase.rpc('create_restaurant', {
      p_name: values.name,
      p_timezone: values.timezone,
      p_default_locale: values.locale,
    })
    if (rpcError) return setError(true)
    setActive(data as string)
    await queryClient.invalidateQueries({ queryKey: ['my-context'] })
  })

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">{t('setup.title')}</h1>
          <p className="text-[0.9375rem] text-muted">{t('setup.body')}</p>
        </div>
        {error && <Alert tone="danger">{t('auth.errors.unknown')}</Alert>}
        <Field
          label={t('setup.nameLabel')}
          error={formState.errors.name ? t('app.required') : undefined}
        >
          <Input autoComplete="organization" {...register('name')} />
        </Field>
        <Field label={t('setup.timezoneLabel')}>
          <Select {...register('timezone')}>
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz.replace('_', ' ')}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('setup.localeLabel')}>
          <Select {...register('locale')}>
            <option value="es">{t('locales.es')}</option>
            <option value="it">{t('locales.it')}</option>
          </Select>
        </Field>
        <Button type="submit" size="lg" block loading={formState.isSubmitting}>
          {formState.isSubmitting ? t('setup.creating') : t('setup.create')}
        </Button>
      </form>
    </AuthLayout>
  )
}
