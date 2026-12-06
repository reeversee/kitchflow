import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Store } from 'lucide-react'
import { z } from 'zod'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, Button, Field, Input, PasswordInput, SegmentedControl } from '@/components/ui'
import { toAuthErrorCode } from '@/lib/errors'
import { changeLocale, type Locale } from '@/lib/i18n'
import type { Role } from '@/lib/permissions'
import { previewInvitation, signIn, signUpWithInvitation } from './api'
import { codeSchema, displayNameSchema, emailSchema, formatCode, passwordSchema } from './schemas'

const codeForm = z.object({ code: codeSchema(10) })
const accountForm = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
})
type AccountValues = z.infer<typeof accountForm>

/** The invite link carries the code in the URL fragment (#CODE): fragments never reach server logs. */
function codeFromHash(): string {
  return typeof window !== 'undefined'
    ? formatCode(decodeURIComponent(window.location.hash.slice(1)), 5)
    : ''
}

export function JoinPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<{ code: string; restaurant: string; role: Role } | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [locale, setLocale] = useState<Locale>(i18n.language === 'it' ? 'it' : 'es')
  const errorText = (code: string) => t(`auth.errors.${toAuthErrorCode(code)}`)

  const codeStep = useForm<z.input<typeof codeForm>, unknown, z.output<typeof codeForm>>({
    resolver: zodResolver(codeForm),
    defaultValues: { code: codeFromHash() },
  })
  const accountStep = useForm<AccountValues>({ resolver: zodResolver(accountForm) })

  const onCheck = codeStep.handleSubmit(async ({ code }) => {
    setError(null)
    try {
      const res = await previewInvitation(code)
      if (!res.ok) return setError(errorText(res.error))
      setInvite({ code, restaurant: res.restaurant_name, role: res.role })
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : 'unknown'))
    }
  })

  const onCreate = accountStep.handleSubmit(async (values) => {
    if (!invite) return
    setError(null)
    try {
      const res = await signUpWithInvitation({ ...values, code: invite.code, locale })
      if (!res.ok) return setError(errorText(res.error))
      await signIn(values.email, values.password)
      changeLocale(locale)
      navigate('/', { replace: true })
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : 'unknown'))
    }
  })

  const fieldError = (key: string | undefined) => (key ? errorText(key) : undefined)

  return (
    <AuthLayout footer={t('auth.join.haveAccount')}>
      <div className="flex flex-col gap-5">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
          {t('auth.join.title')}
        </h1>
        {error && <Alert tone="danger">{error}</Alert>}

        {!invite ? (
          <form onSubmit={onCheck} noValidate className="flex flex-col gap-5">
            <Field
              label={t('auth.join.codeLabel')}
              hint={t('auth.join.codeHint')}
              error={fieldError(codeStep.formState.errors.code?.message)}
            >
              <Input
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                className="text-center font-mono text-lg tracking-[0.18em] uppercase"
                placeholder="XXXXX-XXXXX"
                {...codeStep.register('code', {
                  onChange: (e) => codeStep.setValue('code', formatCode(e.target.value, 5)),
                })}
              />
            </Field>
            <Button type="submit" size="lg" block loading={codeStep.formState.isSubmitting}>
              {codeStep.formState.isSubmitting ? t('auth.join.checking') : t('auth.join.check')}
            </Button>
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-accent hover:underline"
            >
              {t('auth.signIn')}
            </Link>
          </form>
        ) : (
          <form onSubmit={onCreate} noValidate className="flex flex-col gap-5">
            <div className="flex items-center gap-3 rounded-xl bg-surface px-4 py-3.5 shadow-xs">
              <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary-soft-fg">
                <Store className="size-5" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="text-xs text-muted">{t('auth.join.invitedTo')}</span>
                <span className="truncate font-semibold">{invite.restaurant}</span>
                <span className="text-sm text-muted">
                  {t('auth.join.asRole', { role: t(`roles.${invite.role}`) })}
                </span>
              </div>
            </div>
            <Field
              label={t('auth.join.nameLabel')}
              hint={t('auth.join.nameHint')}
              error={fieldError(accountStep.formState.errors.displayName?.message)}
            >
              <Input autoComplete="name" {...accountStep.register('displayName')} />
            </Field>
            <Field
              label={t('auth.email')}
              error={fieldError(accountStep.formState.errors.email?.message)}
            >
              <Input
                type="email"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                {...accountStep.register('email')}
              />
            </Field>
            <Field
              label={t('auth.password')}
              hint={t('auth.passwordHint')}
              error={fieldError(accountStep.formState.errors.password?.message)}
            >
              <PasswordInput
                autoComplete="new-password"
                showLabel={t('auth.showPassword')}
                hideLabel={t('auth.hidePassword')}
                {...accountStep.register('password')}
              />
            </Field>
            <SegmentedControl
              label={t('auth.join.languageLabel')}
              value={locale}
              onChange={(v) => {
                setLocale(v)
                changeLocale(v)
              }}
              options={[
                { value: 'es', label: t('locales.es') },
                { value: 'it', label: t('locales.it') },
              ]}
            />
            <Button type="submit" size="lg" block loading={accountStep.formState.isSubmitting}>
              {accountStep.formState.isSubmitting ? t('auth.join.creating') : t('auth.join.create')}
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
