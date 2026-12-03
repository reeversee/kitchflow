import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Field, Input } from '@/components/ui'
import { acceptInvitation } from '@/features/auth/api'
import { formatCode, normalizeCodeInput } from '@/features/auth/schemas'
import { toAuthErrorCode } from '@/lib/errors'
import { useRestaurant } from './RestaurantProvider'

/** Signed-in user joins another restaurant with a code (server: accept_invitation RPC). */
export function RedeemInvitationForm({ onJoined }: { onJoined?: () => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { setActive } = useRestaurant()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = normalizeCodeInput(code)
    if (clean.length !== 10) return setError(t('auth.errors.invalid'))
    setBusy(true)
    setError(null)
    try {
      const res = await acceptInvitation(clean)
      if (!res.ok) {
        setError(t(`auth.errors.${toAuthErrorCode(res.error)}`))
      } else {
        setActive(res.restaurant_id)
        await queryClient.invalidateQueries({ queryKey: ['my-context'] })
        setCode('')
        onJoined?.()
      }
    } catch (err) {
      setError(t(`auth.errors.${toAuthErrorCode(err)}`))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label={t('auth.join.codeLabel')}>
        <Input
          value={code}
          onChange={(e) => setCode(formatCode(e.target.value, 5))}
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXXX-XXXXX"
          className="text-center font-mono text-lg tracking-[0.18em] uppercase"
        />
      </Field>
      <Button type="submit" loading={busy} block>
        {t('setup.redeem')}
      </Button>
    </form>
  )
}
