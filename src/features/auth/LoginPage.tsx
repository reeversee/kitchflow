import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, Field, Input, PasswordInput } from '@/components/ui'
import { emailSchema } from './schemas'
import { signIn } from './api'

const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: 'password_invalid' }),
})
type Values = z.infer<typeof schema>

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await signIn(values.email, values.password)
      navigate('/', { replace: true })
    } catch (error) {
      const offline = error instanceof TypeError || !navigator.onLine
      setFormError(offline ? t('auth.errors.network') : t('auth.invalidCredentials'))
    }
  })

  const err = (key: string | undefined) =>
    key ? t(`auth.errors.${key}` as 'auth.errors.unknown') : undefined

  return (
    <AuthLayout footer={t('auth.noAccountHint')}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">{t('auth.signIn')}</h1>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Field label={t('auth.email')} error={err(formState.errors.email?.message)}>
          <Input
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            {...register('email')}
          />
        </Field>
        <Field label={t('auth.password')} error={err(formState.errors.password?.message)}>
          <PasswordInput
            autoComplete="current-password"
            showLabel={t('auth.showPassword')}
            hideLabel={t('auth.hidePassword')}
            {...register('password')}
          />
        </Field>
        <Button type="submit" size="lg" block loading={formState.isSubmitting}>
          {formState.isSubmitting ? t('auth.signingIn') : t('auth.signIn')}
        </Button>
        <div className="flex flex-col items-center gap-1 text-sm">
          <Link
            to="/reset-password"
            className="inline-flex min-h-11 items-center font-medium text-accent hover:underline"
          >
            {t('auth.forgotPassword')}
          </Link>
          <Link
            to="/join"
            className="inline-flex min-h-11 items-center font-medium text-muted hover:text-fg hover:underline"
          >
            {t('auth.haveInvitation')}
          </Link>
        </div>
      </form>
    </AuthLayout>
  )
}
