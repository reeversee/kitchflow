import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, MessageSquareWarning, UserRound } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  ListSkeleton,
  SegmentedControl,
  Select,
  Sheet,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/features/auth/AuthProvider'
import { useEquipment } from '@/features/haccp/api'
import { useZones } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { listMembers } from '@/features/team/api'
import { useProfileNames } from '@/features/team/useProfileNames'
import { formatDateTime, formatRelative } from '@/lib/format'
import { rpcErrorCode } from '@/lib/errors'
import {
  PRIORITIES,
  commentIncident,
  incidentKeys,
  setIncidentStatus,
  triageIncident,
  useIncident,
  type Incident,
  type IncidentEvent,
  type IncidentPriority,
  type IncidentStatus,
} from './api'
import { PRIORITY_TONE, STATUS_TONE } from './IncidentsPage'

function useIncidentError() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(e)
    switch (code) {
      case 'resolution_required':
      case 'incident_closed':
      case 'invalid_assignee':
      case 'operation_conflict':
      case 'forbidden':
        return t(`incidents.errors.${code}`)
      default:
        return t('inventory.saveError')
    }
  }
}

export function IncidentDetailPage() {
  const { id = '' } = useParams()
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const { session } = useAuth()
  const me = session?.user.id
  const query = useIncident(id)
  const zones = useZones()
  const equipment = useEquipment()
  const inc = query.data?.incident
  const events = query.data?.events ?? []
  const names = useProfileNames([
    inc?.created_by,
    inc?.assigned_to,
    ...events.flatMap((e) => [e.actor_id, e.kind === 'assigned' ? e.to_value : null]),
  ])
  const [sheet, setSheet] = useState<null | 'resolve' | 'close' | 'triage'>(null)

  if (query.isLoading) return <ListSkeleton rows={5} />
  if (query.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (!inc)
    return (
      <EmptyState
        icon={<MessageSquareWarning />}
        title={t('states.notFoundTitle')}
        action={
          <Link to="/incidents" className="font-semibold text-accent">
            {t('app.back')}
          </Link>
        }
      />
    )

  const name = (uid: string | null | undefined) =>
    (uid && names.data?.get(uid)) || t('incidents.someone')
  const lead = can('incidents.manage')
  const assignee = inc.assigned_to !== null && inc.assigned_to === me
  const working =
    inc.status === 'open' || inc.status === 'in_review' || inc.status === 'in_progress'
  const zone = zones.data?.find((z) => z.id === inc.zone_id)
  const eq = equipment.data?.find((e) => e.id === inc.equipment_id)

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-start gap-2">
        <Link
          to="/incidents"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="flex min-w-0 flex-col gap-2 pt-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em] text-pretty">{inc.title}</h1>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={STATUS_TONE[inc.status]}>{t(`incidents.status.${inc.status}`)}</Badge>
            <Badge tone={PRIORITY_TONE[inc.priority]}>
              {t(`incidents.priorities.${inc.priority}`)}
            </Badge>
            <Badge>{t(`incidents.categories.${inc.category}`)}</Badge>
          </div>
        </div>
      </header>

      <dl className="flex flex-col gap-1 text-sm">
        <div className="text-muted">
          <dt className="sr-only">{t('incidents.fields.title')}</dt>
          <dd>
            {t('incidents.reportedBy', {
              name: name(inc.created_by),
              when: formatDateTime(inc.created_at, timezone),
            })}
          </dd>
        </div>
        {(zone || eq) && (
          <div className="text-muted">
            <dt className="sr-only">{t('incidents.fields.zone')}</dt>
            <dd>{[zone?.name, eq?.name].filter(Boolean).join(' · ')}</dd>
          </div>
        )}
        <div className="flex items-center gap-1.5 font-medium">
          <dt className="sr-only">{t('incidents.assignee')}</dt>
          <UserRound className="size-4 text-muted" aria-hidden />
          <dd>
            {inc.assigned_to
              ? t('incidents.assignedTo', { name: name(inc.assigned_to) })
              : t('incidents.unassigned')}
          </dd>
        </div>
      </dl>

      {inc.description && <p className="text-pretty whitespace-pre-line">{inc.description}</p>}
      {inc.resolution && (inc.status === 'resolved' || inc.status === 'closed') && (
        <Alert tone="success" title={t('incidents.resolution')}>
          <span className="whitespace-pre-line">{inc.resolution}</span>
        </Alert>
      )}

      <StatusActions
        incident={inc}
        lead={lead}
        assignee={assignee}
        working={working}
        onResolve={() => setSheet('resolve')}
        onClose={() => setSheet('close')}
        onTriage={() => setSheet('triage')}
      />

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold">{t('incidents.timeline')}</h2>
        <ol className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          {events.map((ev) => (
            <EventRow key={ev.id} event={ev} name={name} />
          ))}
        </ol>
        {inc.status !== 'closed' && <CommentBox incidentId={inc.id} />}
      </section>

      <ResolutionSheet
        incident={inc}
        mode={sheet === 'resolve' || sheet === 'close' ? sheet : null}
        onDone={() => setSheet(null)}
      />
      {lead && (
        <TriageSheet incident={inc} open={sheet === 'triage'} onDone={() => setSheet(null)} />
      )}
    </div>
  )
}

function EventRow({
  event: ev,
  name,
}: {
  event: IncidentEvent
  name: (uid: string | null | undefined) => string
}) {
  const { t } = useTranslation()
  const status = (s: string | null) => (s ? t(`incidents.status.${s as IncidentStatus}`) : '')
  const priority = (p: string | null) =>
    p ? t(`incidents.priorities.${p as IncidentPriority}`) : ''
  const who = name(ev.actor_id)
  const line =
    ev.kind === 'created'
      ? t('incidents.events.created', { name: who })
      : ev.kind === 'comment'
        ? who
        : ev.kind === 'status'
          ? t('incidents.events.status', {
              name: who,
              from: status(ev.from_value),
              to: status(ev.to_value),
            })
          : ev.kind === 'assigned'
            ? ev.to_value
              ? t('incidents.events.assigned', { name: who, to: name(ev.to_value) })
              : t('incidents.events.unassigned', { name: who })
            : t('incidents.events.priority', {
                name: who,
                from: priority(ev.from_value),
                to: priority(ev.to_value),
              })
  return (
    <li className="flex flex-col gap-0.5">
      <span className="text-sm">
        <span className={ev.kind === 'comment' ? 'font-semibold' : 'text-muted'}>{line}</span>
        <span className="text-subtle"> · {formatRelative(ev.created_at)}</span>
      </span>
      {ev.body && <p className="text-pretty whitespace-pre-line">{ev.body}</p>}
    </li>
  )
}

function useInvalidate(incidentId: string) {
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  return () => {
    void queryClient.invalidateQueries({ queryKey: incidentKeys.all(rid) })
    void queryClient.invalidateQueries({ queryKey: incidentKeys.detail(rid, incidentId) })
  }
}

function StatusActions({
  incident: inc,
  lead,
  assignee,
  working,
  onResolve,
  onClose,
  onTriage,
}: {
  incident: Incident
  lead: boolean
  assignee: boolean
  working: boolean
  onResolve: () => void
  onClose: () => void
  onTriage: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const invalidate = useInvalidate(inc.id)
  const errorMessage = useIncidentError()
  const move = useMutation({
    mutationFn: (status: IncidentStatus) =>
      setIncidentStatus(inc.id, crypto.randomUUID(), status, null),
    onSuccess: () => {
      invalidate()
      toast.show(t('app.saved'))
    },
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
  })

  const buttons: { key: string; label: string; onClick: () => void; primary?: boolean }[] = []
  if (working && (lead || assignee)) {
    if (inc.status !== 'in_progress')
      buttons.push({
        key: 'start',
        label: t('incidents.actions.start'),
        onClick: () => move.mutate('in_progress'),
      })
    buttons.push({
      key: 'resolve',
      label: t('incidents.actions.resolve'),
      onClick: onResolve,
      primary: true,
    })
  }
  if (lead && inc.status === 'open')
    buttons.push({
      key: 'review',
      label: t('incidents.actions.review'),
      onClick: () => move.mutate('in_review'),
    })
  if (lead && inc.status === 'resolved')
    buttons.push({
      key: 'close',
      label: t('incidents.actions.close'),
      onClick: onClose,
      primary: true,
    })
  if (lead && (inc.status === 'resolved' || inc.status === 'closed'))
    buttons.push({
      key: 'reopen',
      label: t('incidents.actions.reopen'),
      onClick: () => move.mutate('open'),
    })
  if (lead && inc.status !== 'closed')
    // Full width (long label): kept last so the pairs above stay aligned.
    buttons.push({ key: 'triage', label: t('incidents.actions.triage'), onClick: onTriage })

  if (buttons.length === 0) return null
  const pairs = buttons.filter((b) => b.key !== 'triage')
  return (
    <div className="grid grid-cols-2 gap-2">
      {buttons.map((b) => (
        <Button
          key={b.key}
          variant={b.primary ? 'primary' : 'secondary'}
          size="lg"
          loading={move.isPending && !b.primary}
          className={
            b.key === 'triage' || (pairs.length % 2 === 1 && b === pairs.at(-1))
              ? 'col-span-2'
              : undefined
          }
          onClick={b.onClick}
        >
          {b.label}
        </Button>
      ))}
    </div>
  )
}

function ResolutionSheet({
  incident: inc,
  mode,
  onDone,
}: {
  incident: Incident
  mode: 'resolve' | 'close' | null
  onDone: () => void
}) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={mode !== null}
      onClose={onDone}
      title={mode === 'close' ? t('incidents.actions.close') : t('incidents.actions.resolve')}
      closeLabel={t('app.close')}
    >
      {mode && <ResolutionForm key={mode} incident={inc} mode={mode} onDone={onDone} />}
    </Sheet>
  )
}

function ResolutionForm({
  incident: inc,
  mode,
  onDone,
}: {
  incident: Incident
  mode: 'resolve' | 'close'
  onDone: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const invalidate = useInvalidate(inc.id)
  const errorMessage = useIncidentError()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const opId = useOperationId()
  const save = useMutation({
    mutationFn: () => {
      const status = mode === 'close' ? 'closed' : 'resolved'
      const text = note.trim() || null
      return setIncidentStatus(inc.id, opId(`${status}|${text}`), status, text)
    },
    onSuccess: () => {
      invalidate()
      toast.show(t('app.saved'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (mode === 'resolve' && !note.trim())
          return setError(t('incidents.errors.resolution_required'))
        save.mutate()
      }}
    >
      {mode === 'close' && inc.resolution && <p className="text-sm text-muted">{inc.resolution}</p>}
      <Field
        label={mode === 'resolve' ? t('incidents.resolution') : t('incidents.note')}
        optionalLabel={mode === 'close' ? t('app.optional') : undefined}
      >
        <Textarea
          value={note}
          maxLength={1000}
          autoFocus
          placeholder={mode === 'resolve' ? t('incidents.resolutionPlaceholder') : undefined}
          onChange={(e) => setNote(e.target.value)}
          className="min-h-24"
        />
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {mode === 'close' ? t('incidents.actions.close') : t('incidents.actions.resolve')}
      </Button>
    </form>
  )
}

function TriageSheet({
  incident: inc,
  open,
  onDone,
}: {
  incident: Incident
  open: boolean
  onDone: () => void
}) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={open}
      onClose={onDone}
      title={t('incidents.triageTitle')}
      description={t('incidents.notifyHint')}
      closeLabel={t('app.close')}
    >
      {open && <TriageForm incident={inc} onDone={onDone} />}
    </Sheet>
  )
}

function TriageForm({ incident: inc, onDone }: { incident: Incident; onDone: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const { restaurant_id: rid } = useActiveMembership()
  const invalidate = useInvalidate(inc.id)
  const errorMessage = useIncidentError()
  const members = useQuery({ queryKey: ['members', rid], queryFn: () => listMembers(rid) })
  const [assignee, setAssignee] = useState(inc.assigned_to ?? '')
  const [priority, setPriority] = useState<IncidentPriority>(inc.priority)
  const [error, setError] = useState<string | null>(null)
  const opId = useOperationId()
  const save = useMutation({
    mutationFn: () =>
      triageIncident(inc.id, opId(`${assignee}|${priority}`), assignee || null, priority),
    onSuccess: () => {
      invalidate()
      toast.show(t('app.saved'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        save.mutate()
      }}
    >
      <Field label={t('incidents.assignee')}>
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">{t('incidents.nobody')}</option>
          {(members.data ?? [])
            .filter((m) => m.status === 'active')
            .map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
        </Select>
      </Field>
      <SegmentedControl
        label={t('incidents.fields.priority')}
        value={priority}
        onChange={setPriority}
        options={PRIORITIES.map((p) => ({ value: p, label: t(`incidents.priorities.${p}`) }))}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}

/**
 * Operation id for a form: reused while the content is the same (a retry after a lost response
 * is applied once) and renewed when the user edits it (the server rejects a reused id with
 * different content as operation_conflict).
 */
function useOperationId() {
  const op = useRef<{ key: string; id: string } | null>(null)
  return (key: string) => {
    if (op.current?.key !== key) op.current = { key, id: crypto.randomUUID() }
    return op.current.id
  }
}

function CommentBox({ incidentId }: { incidentId: string }) {
  const { t } = useTranslation()
  const invalidate = useInvalidate(incidentId)
  const errorMessage = useIncidentError()
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)
  // One id per message: a retried send is stored once; a new message gets a new id.
  const op = useRef<{ body: string; id: string } | null>(null)
  const send = useMutation({
    mutationFn: () => {
      const text = body.trim()
      if (op.current?.body !== text) op.current = { body: text, id: crypto.randomUUID() }
      return commentIncident(incidentId, op.current.id, text)
    },
    onSuccess: () => {
      op.current = null
      setBody('')
      invalidate()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (body.trim()) send.mutate()
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="sr-only">{t('incidents.comment')}</span>
        <Textarea
          value={body}
          maxLength={1000}
          placeholder={t('incidents.commentPlaceholder')}
          onChange={(e) => setBody(e.target.value)}
          className="min-h-16"
        />
      </label>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button
        type="submit"
        variant="secondary"
        className="self-end"
        loading={send.isPending}
        disabled={!body.trim()}
      >
        {t('incidents.addComment')}
      </Button>
    </form>
  )
}
