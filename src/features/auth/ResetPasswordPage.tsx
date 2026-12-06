import { useState } from 'react'
import { Link } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, Field, Input, PasswordInput } from '@/components/ui'
import { toAuthErrorCode } from '@/lib/errors'
import { resetPasswordWithCode } from './api'
import { codeSchema, emailSchema, formatCode, passwordSchema } from './schemas'

const schema = z.object({ email: emailSchema, code: codeSchema(8), password: passwordSchema })
type Values = z.input<typeof schema>
type Parsed = z.output<typeof schema>

export function ResetPasswordPage() {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const { register, handleSubmit, setValue, formState } = useForm<Values, unknown, Parsed>({
    resolver: zodResolver(schema),
  })
  const errorText = (code: string | undefined) =>
    code ? t(`auth.errors.${toAuthErrorCode(code)}`) : undefined

  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      const res = await resetPasswordWithCode(values)
      if (!res.ok) return setError(errorText(res.error) ?? null)
      setDone(true)
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : 'unknown') ?? null)
    }
  })

  return (
    <AuthLayout>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
            {t('auth.reset.title')}
          </h1>
          <p className="text-[0.9375rem] text-muted">{t('auth.reset.body')}</p>
        </div>
        {done ? (
          <>
            <Alert tone="success">{t('auth.reset.success')}</Alert>
            <Link
              to="/login"
              className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 font-semibold text-primary-fg hover:bg-primary-hover"
            >
              {t('auth.signIn')}
            </Link>
          </>
        ) : (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label={t('auth.email')} error={errorText(formState.errors.email?.message)}>
              <Input
                type="email"
                autoComplete="username"
                inputMode="email"
                autoCapitalize="none"
                {...register('email')}
              />
            </Field>
            <Field
              label={t('auth.reset.codeLabel')}
              error={errorText(formState.errors.code?.message)}
            >
              <Input
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                className="text-center font-mono text-lg tracking-[0.18em] uppercase"
                {...register('code', {
                  onChange: (e) => setValue('code', formatCode(e.target.value, 4)),
                })}
              />
            </Field>
            <Field
              label={t('auth.newPassword')}
              hint={t('auth.passwordHint')}
              error={errorText(formState.errors.password?.message)}
            >
              <PasswordInput
                autoComplete="new-password"
                showLabel={t('auth.showPassword')}
                hideLabel={t('auth.hidePassword')}
                {...register('password')}
              />
            </Field>
            <Button type="submit" size="lg" block loading={formState.isSubmitting}>
              {formState.isSubmitting ? t('auth.reset.submitting') : t('auth.reset.submit')}
            </Button>
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-muted hover:text-fg hover:underline"
            >
              {t('app.back')}
            </Link>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
