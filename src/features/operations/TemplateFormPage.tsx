import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react'
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  ListSkeleton,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { listMembers } from '@/features/team/api'
import { cn } from '@/lib/cn'
import {
  archiveTemplate,
  opsKeys,
  saveTemplate,
  useRefreshToday,
  useTemplates,
  useZones,
  type ChecklistKind,
  type ChecklistTemplate,
  type Frequency,
  type ResponseType,
  type TemplateDraft,
} from './api'

const KINDS: ChecklistKind[] = [
  'opening',
  'closing',
  'shift_change',
  'service_prep',
  'inventory',
  'food_safety',
  'custom',
  'cleaning',
]
const RESPONSES: ResponseType[] = ['check', 'number', 'pass_fail', 'text']

export function TemplateFormPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { can } = useRestaurant()
  const templates = useTemplates()
  if (!can('purchasing.confirmOrder')) return <ForbiddenPage />
  if (id && templates.isLoading) return <ListSkeleton rows={4} />
  const existing = id ? (templates.data?.find((x) => x.id === id) ?? null) : null
  if (id && !existing) return <Alert tone="danger" title="—" />
  return (
    <TemplateForm
      key={id ?? 'new'}
      template={existing}
      defaultKind={params.get('kind') === 'cleaning' ? 'cleaning' : 'opening'}
    />
  )
}

type DraftItem = TemplateDraft['items'][number] & { key: string }

function TemplateForm({
  template,
  defaultKind,
}: {
  template: ChecklistTemplate | null
  defaultKind: ChecklistKind
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const zones = useZones()
  const refreshToday = useRefreshToday()
  const members = useQuery({ queryKey: ['members', rid], queryFn: () => listMembers(rid) })

  const [name, setName] = useState(template?.name ?? '')
  const [kind, setKind] = useState<ChecklistKind>(template?.kind ?? defaultKind)
  const [description, setDescription] = useState(template?.description ?? '')
  const [zoneId, setZoneId] = useState(template?.zone_id ?? '')
  const [frequency, setFrequency] = useState<Frequency>(template?.frequency ?? 'daily')
  const [weekdays, setWeekdays] = useState<number[]>(template?.weekdays ?? [])
  const [monthDay, setMonthDay] = useState(String(template?.month_day ?? 1))
  const [onceDate, setOnceDate] = useState(template?.once_date ?? '')
  const [dueTime, setDueTime] = useState(template?.due_time?.slice(0, 5) ?? '')
  const [assignee, setAssignee] = useState(template?.assigned_to ?? '')
  const [active, setActive] = useState(template?.active ?? true)
  const [items, setItems] = useState<DraftItem[]>(
    template?.items.map((i) => ({ ...i, key: i.id })) ?? [
      {
        key: crypto.randomUUID(),
        text: '',
        description: null,
        response_type: 'check',
        unit_label: null,
        required: true,
      },
    ],
  )
  const [error, setError] = useState<string | null>(null)
  // Client-generated id: a retried "create" updates the same template (no duplicates).
  const templateId = useRef(template?.id ?? crypto.randomUUID())
  const [archiving, setArchiving] = useState(false)
  const cleaning = kind === 'cleaning'
  const back = cleaning ? '/checklists/templates?kind=cleaning' : '/checklists/templates'

  const patchItem = (key: string, patch: Partial<DraftItem>) =>
    setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  const move = (index: number, delta: number) =>
    setItems((cur) => {
      const next = [...cur]
      const [it] = next.splice(index, 1)
      next.splice(index + delta, 0, it!)
      return next
    })

  const save = useMutation({
    mutationFn: (draft: TemplateDraft) => saveTemplate(rid, templateId.current, draft),
    onSuccess: () => {
      toast.show(t('templateForm.saved'))
      void queryClient.invalidateQueries({ queryKey: opsKeys.templates(rid) })
      refreshToday.mutate()
      navigate(back, { replace: true })
    },
    onError: (e: { message?: string }) =>
      setError(
        e.message === 'invalid_assignee'
          ? t('operations.errors.invalid_assignee')
          : e.message === 'need_required_item'
            ? t('templateForm.needRequired')
            : t('inventory.saveError'),
      ),
  })
  const archive = useMutation({
    mutationFn: () => archiveTemplate(template!.id),
    onSuccess: () => {
      toast.show(t('templateForm.archived'))
      void queryClient.invalidateQueries({ queryKey: opsKeys.templates(rid) })
      navigate(back, { replace: true })
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const cleanItems = items.filter((i) => i.text.trim())
    if (!name.trim()) return setError(t('templateForm.nameRequired'))
    if (cleanItems.length === 0) return setError(t('templateForm.needItems'))
    if (frequency === 'weekly' && weekdays.length === 0) return setError(t('templateForm.needDays'))
    const md = Number(monthDay)
    save.mutate({
      name: name.trim(),
      description: description.trim() || null,
      kind,
      zone_id: zoneId || null,
      frequency,
      weekdays: frequency === 'weekly' ? weekdays.toSorted((a, b) => a - b) : [],
      month_day: frequency === 'monthly' && md >= 1 && md <= 31 ? md : null,
      once_date: frequency === 'once' ? onceDate || null : null,
      due_time: dueTime || null,
      assigned_to: assignee || null,
      active,
      items: cleanItems.map(({ key, ...i }) => ({
        ...i,
        id: key,
        text: i.text.trim(),
        description: i.description?.trim() || null,
      })),
    })
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to={back}
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">
          {template ? t('templateForm.titleEdit') : t('templateForm.titleNew')}
        </h1>
      </header>
      {template && <Alert tone="info">{t('templateForm.historyHint')}</Alert>}

      <Field label={t('templateForm.name')}>
        <Input
          value={name}
          maxLength={80}
          autoFocus={!template}
          placeholder={
            cleaning ? t('templateForm.namePlaceholderCleaning') : t('templateForm.namePlaceholder')
          }
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('templateForm.kind')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as ChecklistKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`operations.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('operations.zone')}>
          <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">{t('operations.noZone')}</option>
            {(zones.data ?? [])
              .filter((z) => !z.archived_at || z.id === zoneId)
              .map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
          </Select>
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-semibold">{t('templateForm.schedule')}</legend>
        <SegmentedControl
          label={t('templateForm.schedule')}
          hideLabel
          value={frequency}
          onChange={setFrequency}
          options={(['daily', 'weekly', 'monthly', 'once'] as const).map((f) => ({
            value: f,
            label: t(`operations.frequency.${f}`),
          }))}
        />
        {frequency === 'weekly' && (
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
                    'h-12 rounded-md border text-sm font-semibold capitalize',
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
        )}
        {frequency === 'monthly' && (
          <Field label={t('operations.monthDay')} hint={t('operations.monthDayHint')}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
              value={monthDay}
              onChange={(e) => setMonthDay(e.target.value)}
            />
          </Field>
        )}
        {frequency === 'once' && (
          <Field label={t('operations.onceDate')}>
            <Input type="date" value={onceDate} onChange={(e) => setOnceDate(e.target.value)} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('operations.dueTime')} optionalLabel={t('app.optional')}>
            <Input type="time" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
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
      </fieldset>

      <Field label={t('templateForm.description')} optionalLabel={t('app.optional')}>
        <Textarea
          value={description}
          maxLength={500}
          placeholder={cleaning ? t('templateForm.descriptionPlaceholderCleaning') : undefined}
          onChange={(e) => setDescription(e.target.value)}
          className="min-h-16"
        />
      </Field>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('templateForm.items')}</h2>
        <ol className="flex flex-col gap-2">
          {items.map((it, index) => (
            <li key={it.key} className="flex flex-col gap-2 rounded-xl bg-surface p-3 shadow-xs">
              <div className="flex items-center gap-1">
                <span className="w-6 shrink-0 text-center text-sm font-semibold text-muted tabular-nums">
                  {index + 1}
                </span>
                <label className="flex-1">
                  <span className="sr-only">{`${t('templateForm.items')} ${index + 1}`}</span>
                  <Input
                    value={it.text}
                    maxLength={200}
                    placeholder={t('templateForm.itemPlaceholder')}
                    onChange={(e) => patchItem(it.key, { text: e.target.value })}
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-7">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">{t('templateForm.responseType')}</span>
                  <Select
                    value={it.response_type}
                    onChange={(e) =>
                      patchItem(it.key, { response_type: e.target.value as ResponseType })
                    }
                  >
                    {RESPONSES.map((r) => (
                      <option key={r} value={r}>
                        {t(`operations.responseTypes.${r}`)}
                      </option>
                    ))}
                  </Select>
                </label>
                {it.response_type === 'number' && (
                  <label className="w-20">
                    <span className="sr-only">{t('templateForm.unitLabel')}</span>
                    <Input
                      value={it.unit_label ?? ''}
                      maxLength={12}
                      placeholder={t('templateForm.unitLabelPlaceholder')}
                      onChange={(e) => patchItem(it.key, { unit_label: e.target.value || null })}
                    />
                  </label>
                )}
              </div>
              <div className="flex items-center justify-between pl-7">
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--kf-primary)]"
                    checked={it.required}
                    onChange={(e) => patchItem(it.key, { required: e.target.checked })}
                  />
                  {t('templateForm.required')}
                </label>
                <div className="flex items-center">
                  <IconButton
                    label={t('templateForm.moveUp')}
                    icon={<ArrowUp className="size-[1.125rem]" />}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  />
                  <IconButton
                    label={t('templateForm.moveDown')}
                    icon={<ArrowDown className="size-[1.125rem]" />}
                    disabled={index === items.length - 1}
                    onClick={() => move(index, 1)}
                  />
                  <IconButton
                    label={t('templateForm.removeItem')}
                    icon={<Trash2 className="size-[1.125rem]" />}
                    onClick={() => setItems((cur) => cur.filter((x) => x.key !== it.key))}
                    className="hover:text-danger"
                  />
                </div>
              </div>
            </li>
          ))}
        </ol>
        <Button
          variant="secondary"
          icon={<Plus className="size-[1.125rem]" />}
          onClick={() =>
            setItems((cur) => [
              ...cur,
              {
                key: crypto.randomUUID(),
                text: '',
                description: null,
                response_type: 'check',
                unit_label: null,
                required: true,
              },
            ])
          }
        >
          {t('templateForm.addItem')}
        </Button>
      </section>

      <div className="rounded-xl bg-surface px-4 shadow-xs">
        <Switch
          label={active ? t('templateForm.active') : t('templateForm.paused')}
          checked={active}
          onChange={setActive}
        />
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('templateForm.save')}
      </Button>
      {template && (
        <Button variant="danger" onClick={() => setArchiving(true)}>
          {t('templateForm.archive')}
        </Button>
      )}
      <ConfirmDialog
        open={archiving}
        title={t('templateForm.archive')}
        body={t('templateForm.historyHint')}
        confirmLabel={t('templateForm.archive')}
        destructive
        loading={archive.isPending}
        onConfirm={() => archive.mutate()}
        onClose={() => setArchiving(false)}
      />
    </form>
  )
}
