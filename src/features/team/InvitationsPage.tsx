import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Plus, Share2, Ticket } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  PageHeader,
  Section,
  SegmentedControl,
  Select,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { formatDateTime } from '@/lib/format'
import { ROLES, type Role } from '@/lib/permissions'
import {
  createInvitation,
  invitationState,
  listInvitations,
  revokeInvitation,
  teamKeys,
  type Invitation,
} from './api'
import { CopyButton } from './CopyButton'

const EXPIRY_OPTIONS = [
  { hours: 24, key: 'invitations.hours24' },
  { hours: 72, key: 'invitations.days3' },
  { hours: 168, key: 'invitations.days7' },
  { hours: 720, key: 'invitations.days30' },
] as const

/** The code travels in the URL fragment, which browsers never send to the server. */
const joinUrl = (code: string) => `${window.location.origin}/join#${code}`

export function InvitationsPage() {
  const { t } = useTranslation()
  const membership = useActiveMembership()
  const { can } = useRestaurant()
  const toast = useToast()
  const queryClient = useQueryClient()
  const rid = membership.restaurant_id

  const [creating, setCreating] = useState(false)
  const [role, setRole] = useState<Role>('cook')
  const [maxUses, setMaxUses] = useState(1)
  const [hours, setHours] = useState(72)
  const [note, setNote] = useState('')
  const [created, setCreated] = useState<{ code: string; expires_at: string } | null>(null)
  const [revoking, setRevoking] = useState<Invitation | null>(null)

  const invitations = useQuery({
    queryKey: teamKeys.invitations(rid),
    queryFn: () => listInvitations(rid),
    enabled: can('team.invite'),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: teamKeys.invitations(rid) })

  const createMutation = useMutation({
    mutationFn: () =>
      createInvitation({ restaurantId: rid, role, maxUses, expiresInHours: hours, note }),
    onSuccess: (inv) => {
      setCreated({ code: inv.code, expires_at: inv.expires_at })
      setNote('')
      void invalidate()
    },
    onError: () => toast.show(t('auth.errors.unknown'), { tone: 'error' }),
  })
  const revokeMutation = useMutation({
    mutationFn: (id: string) => revokeInvitation(id),
    onSuccess: () => {
      setRevoking(null)
      void invalidate()
    },
    onError: () => toast.show(t('auth.errors.unknown'), { tone: 'error' }),
  })

  if (!can('team.invite')) return <ForbiddenPage />

  const shareMessage = (code: string, expires: string) =>
    t('invitations.shareText', {
      restaurant: membership.restaurant_name,
      url: joinUrl(code),
      code,
      date: formatDateTime(expires, membership.timezone),
    })

  const share = async (code: string, expires: string) => {
    const text = shareMessage(code, expires)
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch {
        /* user cancelled or unsupported: fall through to WhatsApp link */
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  const all = invitations.data ?? []
  const activeList = all.filter((i) => invitationState(i) === 'active')
  const inactiveList = all.filter((i) => invitationState(i) !== 'active').slice(0, 20)
  const stateBadge = (inv: Invitation) => {
    const s = invitationState(inv)
    if (s === 'active') return null
    return <Badge tone={s === 'revoked' ? 'danger' : 'neutral'}>{t(`invitations.${s}`)}</Badge>
  }

  const row = (inv: Invitation) => (
    <div key={inv.id} className="flex items-center gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2 font-semibold">
          {t(`roles.${inv.role}`)}
          {inv.note && <span className="truncate font-normal text-muted">· {inv.note}</span>}
        </span>
        <span className="tabular text-sm text-muted">
          {t('invitations.endsWith', { hint: inv.code_hint })} ·{' '}
          {t('invitations.usage', { used: inv.use_count, max: inv.max_uses })} ·{' '}
          {t('invitations.expiresAt', {
            date: formatDateTime(inv.expires_at, membership.timezone),
          })}
        </span>
      </div>
      {stateBadge(inv) ?? (
        <Button variant="ghost" size="sm" className="text-danger" onClick={() => setRevoking(inv)}>
          {t('invitations.revoke')}
        </Button>
      )}
    </div>
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('invitations.title')}
        description={t('invitations.subtitle')}
        actions={
          <Button icon={<Plus className="size-[1.125rem]" />} onClick={() => setCreating(true)}>
            {t('invitations.create')}
          </Button>
        }
      />

      {invitations.isLoading ? (
        <ListSkeleton rows={3} />
      ) : invitations.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : all.length === 0 ? (
        <Section>
          <EmptyState
            icon={<Ticket />}
            title={t('invitations.empty')}
            action={<Button onClick={() => setCreating(true)}>{t('invitations.create')}</Button>}
          />
        </Section>
      ) : (
        <>
          {activeList.length > 0 && (
            <Section title={t('invitations.active')}>{activeList.map(row)}</Section>
          )}
          {inactiveList.length > 0 && (
            <Section title={t('invitations.inactive')}>{inactiveList.map(row)}</Section>
          )}
        </>
      )}

      <Sheet
        open={creating}
        onClose={() => {
          setCreating(false)
          setCreated(null)
        }}
        title={created ? t('invitations.createdTitle') : t('invitations.create')}
        description={created ? t('invitations.createdBody') : undefined}
        closeLabel={t('app.close')}
        footer={
          created ? undefined : (
            <Button onClick={() => createMutation.mutate()} loading={createMutation.isPending}>
              {createMutation.isPending ? t('invitations.generating') : t('invitations.generate')}
            </Button>
          )
        }
      >
        {created ? (
          <div className="flex flex-col gap-4">
            <p className="rounded-lg bg-surface-2 py-4 text-center font-mono text-2xl font-semibold tracking-[0.16em] text-fg select-all">
              {created.code}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <CopyButton text={shareMessage(created.code, created.expires_at)} />
              <Button
                icon={<Share2 className="size-[1.125rem]" />}
                onClick={() => void share(created.code, created.expires_at)}
              >
                {t('app.share')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <SegmentedControl
              label={t('invitations.roleLabel')}
              value={role}
              onChange={setRole}
              options={ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) }))}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('invitations.usesLabel')}>
                <Select value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))}>
                  {[1, 2, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('invitations.expiryLabel')}>
                <Select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {EXPIRY_OPTIONS.map((o) => (
                    <option key={o.hours} value={o.hours}>
                      {t(o.key)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label={t('invitations.noteLabel')} optionalLabel={t('app.optional')}>
              <Input
                value={note}
                maxLength={120}
                placeholder={t('invitations.notePlaceholder')}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={revoking !== null}
        title={t('invitations.revoke')}
        body={t('invitations.revokeConfirm')}
        confirmLabel={t('invitations.revoke')}
        destructive
        loading={revokeMutation.isPending}
        onConfirm={() => revoking && revokeMutation.mutate(revoking.id)}
        onClose={() => setRevoking(null)}
      />
    </div>
  )
}
