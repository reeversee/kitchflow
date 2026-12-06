import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChefHat, Plus, Repeat } from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  QuantityInput,
  SegmentedControl,
  Select,
  Sheet,
  type Tone,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useCatalog, useCatalogMaps } from '@/features/inventory/hooks'
import { formatQuantity, parseQuantityInput } from '@/features/inventory/stock'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { listMembers } from '@/features/team/api'
import { useProfileNames } from '@/features/team/useProfileNames'
import { sig, type OutboxOp } from '@/features/offline/logic'
import { useOffline, useQueued } from '@/features/offline/OfflineProvider'
import {
  NotCachedOffline,
  notCachedOffline,
  SyncMark,
  syncStateOf,
  type SyncState,
} from '@/features/offline/SyncStatus'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import {
  addDays,
  createPrep,
  opsKeys,
  setPrepProgress,
  useEnsureToday,
  usePrepTasks,
  useLocalToday,
  useRefreshToday,
  useZones,
  type PrepStatus,
  type PrepTask,
  type Priority,
  type Shift,
} from './api'

const STATUS_TONE: Record<PrepStatus, Tone> = {
  pending: 'neutral',
  in_progress: 'info',
  done: 'success',
  blocked: 'danger',
  cancelled: 'neutral',
}
const STATUS_ORDER: Record<PrepStatus, number> = {
  blocked: 0,
  in_progress: 1,
  pending: 2,
  done: 3,
  cancelled: 4,
}

type ShownTask = PrepTask & { sync?: SyncState }

/** Progress recorded on this device but not yet on the server is shown, marked as pending. */
function overlay(task: PrepTask, op: OutboxOp<'prep_progress'> | undefined): ShownTask {
  const state = syncStateOf(op)
  if (!op || !state) return task
  if (state !== 'pending') return { ...task, sync: state }
  const p = op.payload
  return {
    ...task,
    status: p.status,
    quantity_done: p.quantityDone ?? task.quantity_done,
    block_reason: p.blockReason,
    sync: state,
  }
}

export function MiseEnPlacePage() {
  const { t, i18n } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const ensure = useEnsureToday()
  const [day, setDay] = useState<'today' | 'tomorrow'>('today')
  const today = useLocalToday(timezone)
  const date = day === 'today' ? today : addDays(today, 1)
  const prep = usePrepTasks(date)
  const { restaurant_id: rid } = useActiveMembership()
  const queued = useQueued('prep_progress', rid)
  const shown = useMemo(
    () => prep.data?.map((x) => overlay(x, queued.get(`prep:${x.id}`))),
    [prep.data, queued],
  )
  const zones = useZones()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = shown?.find((x) => x.id === openId) ?? null
  const [creating, setCreating] = useState(false)
  const lead = can('purchasing.confirmOrder')
  const names = useProfileNames((shown ?? []).map((x) => x.assigned_to))

  const groups = useMemo(() => {
    const zoneOrder = new Map((zones.data ?? []).map((z) => [z.id, z]))
    const by = new Map<string, ShownTask[]>()
    for (const task of shown ?? []) {
      if (task.status === 'cancelled') continue
      const k = task.zone_id ?? ''
      by.set(k, [...(by.get(k) ?? []), task])
    }
    return [...by.entries()]
      .map(([k, items]) => ({
        key: k,
        name: zoneOrder.get(k)?.name ?? t('operations.noZone'),
        order: zoneOrder.get(k)?.sort_order ?? Number.MAX_SAFE_INTEGER,
        items: items.toSorted(
          (a, b) =>
            STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
            Number(b.priority === 'high') - Number(a.priority === 'high'),
        ),
      }))
      .toSorted((a, b) => a.order - b.order)
  }, [shown, zones.data, t])

  const qty = (n: number | null, unitId: string | null) =>
    formatQuantity(n, unitId ? maps.units.get(unitId) : undefined, i18n.language)

  return (
    <div className="flex flex-col gap-4 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">{t('prep.title')}</h1>
        {lead && (
          <Button
            variant="soft"
            className="shrink-0 rounded-full max-sm:w-12 max-sm:px-0"
            icon={<Plus className="size-[1.125rem]" />}
            onClick={() => setCreating(true)}
          >
            {/* Icon-only on phones so the title keeps one line; the name stays for screen readers. */}
            <span className="sr-only sm:not-sr-only">{t('prep.new')}</span>
          </Button>
        )}
      </header>
      <SegmentedControl
        label={t('prep.forDate')}
        hideLabel
        value={day}
        onChange={setDay}
        options={[
          { value: 'today', label: t('operations.today') },
          { value: 'tomorrow', label: t('operations.tomorrow') },
        ]}
      />

      {ensure.isLoading || prep.isLoading ? (
        <ListSkeleton rows={4} />
      ) : notCachedOffline(prep) ? (
        <NotCachedOffline />
      ) : prep.isError || (ensure.isError && !shown) ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<ChefHat />}
          title={t('prep.empty')}
          body={lead ? t('prep.emptyBody') : t('prep.emptyCook')}
        />
      ) : (
        groups.map((g) => (
          <section key={g.key || 'none'} className="flex flex-col gap-1.5">
            <h2 className="px-1 text-sm font-semibold">{g.name}</h2>
            <ul className="divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs">
              {g.items.map((task) => {
                const pct = task.quantity_target
                  ? Math.min(1, task.quantity_done / task.quantity_target)
                  : task.status === 'done'
                    ? 1
                    : 0
                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(task.id)}
                      className="flex min-h-16 w-full flex-col gap-1.5 px-4 py-3 text-left hover:bg-surface-2"
                    >
                      <span className="flex w-full items-center justify-between gap-3">
                        <span
                          className={cn(
                            'flex min-w-0 items-center gap-2 font-semibold',
                            task.status === 'done' && 'text-muted line-through decoration-1',
                          )}
                        >
                          <span className="truncate">{task.name}</span>
                          {task.priority === 'high' && task.status !== 'done' && (
                            <Badge tone="danger">{t('prep.priorities.high')}</Badge>
                          )}
                          {task.template_id && (
                            <Repeat
                              className="size-3.5 shrink-0 text-subtle"
                              aria-label={t('prep.recurring')}
                            />
                          )}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <SyncMark state={task.sync} />
                          <Badge tone={STATUS_TONE[task.status]}>
                            {t(`prep.status.${task.status}`)}
                          </Badge>
                        </span>
                      </span>
                      <span className="flex w-full items-center justify-between gap-3 text-sm text-muted">
                        <span className="truncate">
                          {[
                            task.shift ? t(`prep.shifts.${task.shift}`) : null,
                            task.assigned_to ? names.data?.get(task.assigned_to) : null,
                            task.status === 'blocked' ? task.block_reason : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {task.quantity_target !== null && (
                          <span className="shrink-0 tabular-nums">
                            {t('prep.progress', {
                              done: qty(task.quantity_done, null),
                              target: qty(task.quantity_target, task.unit_id),
                            })}
                          </span>
                        )}
                      </span>
                      {task.quantity_target !== null && task.status !== 'done' && (
                        <span
                          className="h-1.5 w-full overflow-hidden rounded-full bg-border"
                          aria-hidden
                        >
                          <span
                            className="block h-full rounded-full bg-primary"
                            style={{ width: `${pct * 100}%` }}
                          />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
      <PrepSheet task={open} onClose={() => setOpenId(null)} />
      {lead && <NewPrepSheet open={creating} date={date} onClose={() => setCreating(false)} />}
    </div>
  )
}

function usePrepError() {
  const { t } = useTranslation()
  return (e: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(e)
    if (
      code === 'block_reason_required' ||
      code === 'task_cancelled' ||
      code === 'invalid_assignee' ||
      code === 'stale_version'
    )
      return t(`operations.errors.${code}`)
    if (code === 'invalid_quantity') return t('inventory.movement.invalidQuantity')
    return t('inventory.saveError')
  }
}

function PrepSheet({ task, onClose }: { task: ShownTask | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={task !== null}
      onClose={onClose}
      title={task?.name ?? ''}
      closeLabel={t('app.close')}
    >
      {task && <PrepForm key={task.id} task={task} onDone={onClose} />}
    </Sheet>
  )
}

function PrepForm({ task, onDone }: { task: ShownTask; onDone: () => void }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const { can } = useRestaurant()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const errorMessage = usePrepError()
  const offline = useOffline()
  const unit = task.unit_id ? maps.units.get(task.unit_id) : undefined
  const [raw, setRaw] = useState(
    task.quantity_done ? String(task.quantity_done).replace('.', ',') : '',
  )
  const [blocking, setBlocking] = useState(task.status === 'blocked')
  const [reason, setReason] = useState(task.block_reason ?? '')
  const [error, setError] = useState<string | null>(null)
  // Reference for a change made without connection: the task as the server had it when the
  // person opened the form (a refresh in the background must not move it).
  const [server] = useState(
    () =>
      queryClient
        .getQueryData<PrepTask[]>(opsKeys.prep(rid, task.task_date))
        ?.find((x) => x.id === task.id) ?? task,
  )

  const save = useMutation({
    mutationFn: async (status: PrepStatus) => {
      const q = raw.trim() ? parseQuantityInput(raw, true) : null
      if (raw.trim() && q === null)
        throw Object.assign(new Error('invalid_quantity'), { message: 'invalid_quantity' })
      const quantity = q ?? server.quantity_done
      const blockReason = status === 'blocked' ? reason.trim() || null : null
      const done = await offline.write(
        {
          restaurantId: rid,
          kind: 'prep_progress',
          entity: `prep:${task.id}`,
          label: task.name,
          detail:
            task.quantity_target !== null ? formatQuantity(quantity, unit, i18n.language) : null,
          link: '/mise-en-place',
          payload: {
            taskId: task.id,
            status,
            quantityDone: quantity,
            blockReason,
            expectedRevision: server.revision,
          },
          sig: sig(status, quantity, blockReason),
          baseSig: sig(server.status, server.quantity_done, server.block_reason),
          keys: [['ops', rid, 'prep']],
        },
        // Exactly the same request online and queued (one operation id = one content).
        (operationId) =>
          setPrepProgress({
            operationId,
            taskId: task.id,
            status,
            quantityDone: quantity,
            blockReason,
            expectedRevision: server.revision,
          }),
      )
      return done.queued
    },
    onSuccess: (queued) => {
      if (queued) {
        toast.show(t('offline.queued'), { tone: 'info' })
      } else {
        void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'prep'] })
        toast.show(t('app.saved'))
      }
      onDone()
    },
    onError: (e) => {
      if (rpcErrorCode(e) === 'stale_version') {
        // Someone else changed it while the form was open: show the current state instead.
        void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'prep'] })
        toast.show(errorMessage(e), { tone: 'error' })
        onDone()
        return
      }
      setError(errorMessage(e))
    },
  })

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        {[
          task.quantity_target !== null
            ? `${t('prep.quantity')}: ${formatQuantity(task.quantity_target, unit, i18n.language)}`
            : null,
          task.shift ? t(`prep.shifts.${task.shift}`) : null,
          task.notes,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {task.quantity_target !== null && (
        <QuantityInput
          value={raw}
          onChange={setRaw}
          unitLabel={unit?.symbol ?? ''}
          decreaseLabel={t('inventory.movement.decrease')}
          increaseLabel={t('inventory.movement.increase')}
          aria-label={t('prep.quantityMade')}
          placeholder="0"
        />
      )}
      {blocking && (
        <Field label={t('prep.blockReason')}>
          <Input
            value={reason}
            maxLength={300}
            autoFocus
            placeholder={t('prep.blockReasonPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid grid-cols-2 gap-2">
        {task.status !== 'in_progress' && task.status !== 'done' && (
          <Button
            variant="secondary"
            size="lg"
            loading={save.isPending}
            onClick={() => save.mutate('in_progress')}
          >
            {task.status === 'blocked' ? t('prep.resume') : t('prep.start')}
          </Button>
        )}
        {task.status === 'in_progress' && (
          <Button
            variant="secondary"
            size="lg"
            loading={save.isPending}
            onClick={() => save.mutate('in_progress')}
          >
            {t('app.save')}
          </Button>
        )}
        <Button
          size="lg"
          loading={save.isPending}
          onClick={() => save.mutate(task.status === 'done' ? 'in_progress' : 'done')}
        >
          {task.status === 'done' ? t('inventory.undo') : t('prep.markDone')}
        </Button>
        {blocking ? (
          <Button
            variant="danger"
            className="col-span-2"
            loading={save.isPending}
            onClick={() => save.mutate('blocked')}
          >
            {t('prep.block')}
          </Button>
        ) : (
          task.status !== 'done' && (
            <Button variant="ghost" className="col-span-2" onClick={() => setBlocking(true)}>
              {t('prep.block')}
            </Button>
          )
        )}
        {can('purchasing.confirmOrder') && task.status !== 'cancelled' && (
          <Button
            variant="ghost"
            className="col-span-2 text-danger"
            onClick={() => save.mutate('cancelled')}
          >
            {t('prep.cancel')}
          </Button>
        )}
      </div>
    </div>
  )
}

function NewPrepSheet({
  open,
  date,
  onClose,
}: {
  open: boolean
  date: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Sheet open={open} onClose={onClose} title={t('prep.new')} closeLabel={t('app.close')}>
      {open && <NewPrepForm date={date} onDone={onClose} />}
    </Sheet>
  )
}

function NewPrepForm({ date, onDone }: { date: string; onDone: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const zones = useZones()
  const catalog = useCatalog()
  const refreshToday = useRefreshToday()
  const errorMessage = usePrepError()
  const members = useQuery({ queryKey: ['members', rid], queryFn: () => listMembers(rid) })
  const units = (catalog.data?.units ?? []).filter((u) => !u.archived_at)
  const [name, setName] = useState('')
  const [raw, setRaw] = useState('')
  const [unitId, setUnitId] = useState(units.find((u) => u.code === 'l')?.id ?? '')
  const [zoneId, setZoneId] = useState('')
  const [shift, setShift] = useState<Shift | ''>('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [assignee, setAssignee] = useState('')
  const [weekdays, setWeekdays] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: () =>
      createPrep({
        restaurantId: rid,
        date,
        name: name.trim(),
        quantity: raw.trim() ? parseQuantityInput(raw, true) : null,
        unitId: raw.trim() ? unitId || null : null,
        zoneId: zoneId || null,
        shift: shift || null,
        priority,
        assignedTo: assignee || null,
        notes: null,
        weekdays,
      }),
    onSuccess: (kind) => {
      toast.show(t('prep.created'))
      if (kind === 'template') refreshToday.mutate()
      void queryClient.invalidateQueries({ queryKey: opsKeys.prep(rid, date) })
      onDone()
    },
    onError: (e) => {
      if (rpcErrorCode(e) === 'stale_version') {
        // Someone else changed it while the form was open: show the current state instead.
        void queryClient.invalidateQueries({ queryKey: ['ops', rid, 'prep'] })
        toast.show(errorMessage(e), { tone: 'error' })
        onDone()
        return
      }
      setError(errorMessage(e))
    },
  })

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (!name.trim()) return setError(t('templateForm.nameRequired'))
        if (raw.trim() && parseQuantityInput(raw, true) === null)
          return setError(t('inventory.movement.invalidQuantity'))
        save.mutate()
      }}
    >
      <Field label={t('prep.name')}>
        <Input
          value={name}
          maxLength={80}
          autoFocus
          placeholder={t('prep.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label={t('prep.quantity')} optionalLabel={t('app.optional')}>
          <Input
            inputMode="decimal"
            value={raw}
            placeholder="—"
            onChange={(e) => setRaw(e.target.value)}
          />
        </Field>
        <Field label={t('prep.unit')}>
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} className="w-32">
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.symbol}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('operations.zone')}>
          <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">{t('operations.noZone')}</option>
            {(zones.data ?? [])
              .filter((z) => !z.archived_at)
              .map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('prep.shift')}>
          <Select value={shift} onChange={(e) => setShift(e.target.value as Shift | '')}>
            <option value="">{t('prep.anyShift')}</option>
            {(['morning', 'afternoon', 'evening'] as const).map((s) => (
              <option key={s} value={s}>
                {t(`prep.shifts.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('prep.priority')}>
          <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {(['low', 'normal', 'high'] as const).map((p) => (
              <option key={p} value={p}>
                {t(`prep.priorities.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('operations.assignedTo')}>
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">{t('operations.anyone')}</option>
            {(members.data ?? [])
              .filter((m) => m.status === 'active')
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.display_name}
                </option>
              ))}
          </Select>
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('prep.repeat')}</legend>
        <div className="grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
            const on = weekdays.includes(d)
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setWeekdays((cur) => (on ? cur.filter((x) => x !== d) : [...cur, d]))
                }
                className={cn(
                  'h-11 rounded-md border text-sm font-semibold capitalize',
                  on
                    ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                    : 'border-border-strong bg-surface',
                )}
              >
                {t(`weekdays.d${d as 1 | 2 | 3 | 4 | 5 | 6 | 7}`)}
              </button>
            )
          })}
        </div>
        <p className="text-sm text-muted">{t('prep.repeatHint')}</p>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}
