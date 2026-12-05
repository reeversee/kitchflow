import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { KeyRound, Plus, UserMinus, Users } from 'lucide-react'
import { Avatar } from '@/components/layout/Avatar'
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  ListSkeleton,
  PageHeader,
  Section,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import { formatTime } from '@/lib/format'
import { ROLES, type Role } from '@/lib/permissions'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import {
  changeRole,
  createResetCode,
  listMembers,
  removeMember,
  teamKeys,
  type Member,
} from './api'
import { CopyButton } from './CopyButton'

export function TeamPage() {
  const { t } = useTranslation()
  const membership = useActiveMembership()
  const { context, can } = useRestaurant()
  const toast = useToast()
  const queryClient = useQueryClient()
  const rid = membership.restaurant_id
  const [removing, setRemoving] = useState<Member | null>(null)
  const [resetFor, setResetFor] = useState<{
    member: Member
    code: string
    expires: string
  } | null>(null)

  const members = useQuery({
    queryKey: teamKeys.members(rid),
    queryFn: () => listMembers(rid),
    enabled: can('team.view'),
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: teamKeys.members(rid) })

  const errorMessage = (e: unknown) => {
    const code = rpcErrorCode(e)
    return code in
      {
        cannot_change_own_role: 1,
        cannot_remove_self: 1,
        cannot_reset_self: 1,
        reset_requires_operator: 1,
        forbidden: 1,
      }
      ? t(`team.errors.${code as 'forbidden'}`)
      : t('auth.errors.unknown')
  }

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => changeRole(id, role),
    onSuccess: () => {
      toast.show(t('team.roleChanged'))
      void invalidate()
    },
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
  })
  const removeMutation = useMutation({
    mutationFn: (id: string) => removeMember(id),
    onSuccess: () => {
      toast.show(t('team.memberRemoved'))
      setRemoving(null)
      void invalidate()
    },
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
  })
  const resetMutation = useMutation({
    mutationFn: (m: Member) =>
      createResetCode(m.membership_id).then((r) => ({
        member: m,
        code: r.code,
        expires: r.expires_at,
      })),
    onSuccess: setResetFor,
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
  })

  if (!can('team.view')) return <ForbiddenPage />

  const me = context?.user_id
  const active = (members.data ?? []).filter((m) => m.status === 'active')
  const removed = (members.data ?? []).filter((m) => m.status === 'removed')
  const canReset = (m: Member) =>
    m.user_id !== me &&
    (can('team.resetAnyPassword') || (can('team.resetCookPassword') && m.role === 'cook'))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('team.title')}
        description={t('team.subtitle', { restaurant: membership.restaurant_name })}
        actions={
          can('team.invite') && (
            <Link
              to="/team/invitations"
              className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-4 font-semibold text-primary-fg shadow-xs hover:bg-primary-hover"
            >
              <Plus className="size-[1.125rem]" aria-hidden />
              {t('team.invite')}
            </Link>
          )
        }
      />

      {members.isLoading ? (
        <ListSkeleton />
      ) : members.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')}>
          <Button variant="ghost" size="sm" onClick={() => void members.refetch()}>
            {t('app.retry')}
          </Button>
        </Alert>
      ) : (
        <>
          <Section>
            {active.length === 0 && <EmptyState icon={<Users />} title={t('team.empty')} />}
            {active.map((m) => (
              <div key={m.membership_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Avatar name={m.display_name} />
                {/* Below ~9rem for the name, the controls drop to their own line: names never clip. */}
                <div className="flex min-w-0 flex-[1_1_9rem] flex-col">
                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                    <span className="truncate">{m.display_name}</span>
                    {m.user_id === me && <Badge tone="primary">{t('team.you')}</Badge>}
                  </span>
                  {m.email && <span className="truncate text-sm text-muted">{m.email}</span>}
                </div>
                <div className="ml-auto flex items-center gap-1">
                  {can('team.manage') && m.user_id !== me ? (
                    <label className="relative">
                      <span className="sr-only">{t('team.changeRole')}</span>
                      <select
                        value={m.role}
                        disabled={roleMutation.isPending}
                        onChange={(e) =>
                          roleMutation.mutate({ id: m.membership_id, role: e.target.value as Role })
                        }
                        className="h-11 cursor-pointer rounded-md border border-border bg-surface px-3 text-sm font-medium hover:border-border-strong"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {t(`roles.${r}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <Badge>{t(`roles.${m.role}`)}</Badge>
                  )}
                  {canReset(m) && (
                    <IconButton
                      label={t('team.resetCode')}
                      icon={<KeyRound className="size-[1.125rem]" />}
                      onClick={() => resetMutation.mutate(m)}
                      disabled={resetMutation.isPending}
                    />
                  )}
                  {can('team.manage') && m.user_id !== me && (
                    <IconButton
                      label={t('team.remove')}
                      icon={<UserMinus className="size-[1.125rem]" />}
                      onClick={() => setRemoving(m)}
                      className="hover:text-danger"
                    />
                  )}
                </div>
              </div>
            ))}
          </Section>

          {removed.length > 0 && (
            <Section title={t('team.removed')}>
              {removed.map((m) => (
                <div key={m.membership_id} className="flex items-center gap-3 px-4 py-3 opacity-70">
                  <Avatar name={m.display_name} />
                  <span className="flex-1 truncate">{m.display_name}</span>
                  <Badge>{t(`roles.${m.role}`)}</Badge>
                </div>
              ))}
            </Section>
          )}
        </>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={t('team.removeConfirmTitle', { name: removing?.display_name ?? '' })}
        body={t('team.removeConfirmBody')}
        confirmLabel={t('team.remove')}
        destructive
        loading={removeMutation.isPending}
        onConfirm={() => removing && removeMutation.mutate(removing.membership_id)}
        onClose={() => setRemoving(null)}
      />

      <Sheet
        open={resetFor !== null}
        onClose={() => setResetFor(null)}
        title={t('team.resetCodeTitle', { name: resetFor?.member.display_name ?? '' })}
        closeLabel={t('app.close')}
      >
        {resetFor && (
          <div className="flex flex-col gap-4">
            <p className="text-[0.9375rem] text-muted">
              {t('team.resetCodeBody', { time: formatTime(resetFor.expires, membership.timezone) })}
            </p>
            <p className="rounded-lg bg-surface-2 py-4 text-center font-mono text-3xl font-semibold tracking-[0.2em] text-fg select-all">
              {resetFor.code}
            </p>
            <CopyButton text={resetFor.code} />
          </div>
        )}
      </Sheet>
    </div>
  )
}
