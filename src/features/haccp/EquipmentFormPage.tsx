import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Plus, X } from 'lucide-react'
import {
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  Select,
  Switch,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useZones } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import {
  archiveEquipment,
  EQUIPMENT_TYPES,
  haccpKeys,
  saveEquipment,
  useEquipment,
  type Equipment,
  type EquipmentType,
} from './api'
import { TemperatureInput } from './RecordSheet'
import { parseTemperature } from './slots'

export function EquipmentFormPage() {
  const { id } = useParams()
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const equipment = useEquipment()
  if (!can('haccp.configure'))
    return <EmptyState title={t('states.forbiddenTitle')} body={t('states.forbiddenBody')} />
  if (id && equipment.isLoading) return <ListSkeleton rows={5} />
  const existing = id ? equipment.data?.find((e) => e.id === id) : undefined
  return <EquipmentForm key={existing?.id ?? 'new'} existing={existing} />
}

const toText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

function EquipmentForm({ existing }: { existing: Equipment | undefined }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const zones = useZones()
  const id = useRef(existing?.id ?? crypto.randomUUID())
  const [name, setName] = useState(existing?.name ?? '')
  const [type, setType] = useState<EquipmentType>(existing?.type ?? 'fridge')
  const [zoneId, setZoneId] = useState(existing?.zone_id ?? '')
  const [minRaw, setMinRaw] = useState(toText(existing?.min_temp ?? null))
  const [maxRaw, setMaxRaw] = useState(toText(existing?.max_temp ?? null))
  const [times, setTimes] = useState<string[]>(
    existing?.check_times.map((x) => x.slice(0, 5)) ?? [],
  )
  const [newTime, setNewTime] = useState('')
  const [active, setActive] = useState(existing?.active ?? true)
  const [error, setError] = useState<string | null>(null)
  const [archiving, setArchiving] = useState(false)
  const back = existing ? `/haccp/equipment/${existing.id}` : '/haccp'

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: haccpKeys.all(rid) })
    toast.show(t('app.saved'))
  }

  const save = useMutation({
    mutationFn: (draft: Parameters<typeof saveEquipment>[3]) =>
      saveEquipment(rid, id.current, !existing, draft),
    onSuccess: (savedId) => {
      done()
      navigate(`/haccp/equipment/${savedId}`, { replace: true })
    },
    onError: (e: { code?: string; message?: string }) => {
      if (!navigator.onLine) return setError(t('inventory.offlineNotSaved'))
      if (e.code === '23505') return setError(t('haccp.errors.duplicate'))
      if (e.message?.includes('haccp_equipment_limits')) return setError(t('haccp.errors.limits'))
      setError(t('inventory.saveError'))
    },
  })

  const archive = useMutation({
    mutationFn: () => archiveEquipment(id.current),
    onSuccess: () => {
      done()
      navigate('/haccp', { replace: true })
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })

  const addTime = () => {
    if (!/^\d{2}:\d{2}$/.test(newTime)) return
    setTimes((cur) => [...new Set([...cur, newTime])].toSorted())
    setNewTime('')
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const min = minRaw.trim() && minRaw.trim() !== '-' ? parseTemperature(minRaw) : null
    const max = maxRaw.trim() && maxRaw.trim() !== '-' ? parseTemperature(maxRaw) : null
    const minBad = minRaw.trim() !== '' && minRaw.trim() !== '-' && min === null
    const maxBad = maxRaw.trim() !== '' && maxRaw.trim() !== '-' && max === null
    if (!name.trim()) return setError(t('templateForm.nameRequired'))
    if (minBad || maxBad) return setError(t('haccp.errors.invalid_value'))
    if ((min === null && max === null) || (min !== null && max !== null && min > max))
      return setError(t('haccp.errors.limits'))
    save.mutate({
      name: name.trim(),
      type,
      zone_id: zoneId || null,
      min_temp: min,
      max_temp: max,
      check_times: times,
      active,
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
          {existing ? t('haccp.editEquipment') : t('haccp.newEquipment')}
        </h1>
      </header>

      <Field label={t('haccp.name')}>
        <Input
          value={name}
          maxLength={60}
          autoFocus={!existing}
          placeholder={t('haccp.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('haccp.type')}>
          <Select value={type} onChange={(e) => setType(e.target.value as EquipmentType)}>
            {EQUIPMENT_TYPES.map((k) => (
              <option key={k} value={k}>
                {t(`haccp.types.${k}`)}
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
        <legend className="mb-1 text-sm font-semibold">{t('haccp.range')}</legend>
        <p className="text-sm text-muted">{t('haccp.limitsHint')}</p>
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <Field label={t('haccp.minTemp')}>
            <TemperatureInput value={minRaw} onChange={setMinRaw} signLabel={t('haccp.sign')} />
          </Field>
          <Field label={t('haccp.maxTemp')}>
            <TemperatureInput value={maxRaw} onChange={setMaxRaw} signLabel={t('haccp.sign')} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">{t('haccp.checkTimes')}</legend>
        <p className="text-sm text-muted">{t('haccp.checkTimesHint')}</p>
        {times.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {times.map((time) => (
              <li key={time}>
                <button
                  type="button"
                  onClick={() => setTimes((cur) => cur.filter((x) => x !== time))}
                  aria-label={t('haccp.removeTime', { time })}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border-strong bg-surface pr-3 pl-4 font-semibold tabular-nums"
                >
                  {time}
                  <X className="size-4 text-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <label className="flex-1">
            <span className="sr-only">{t('haccp.addTime')}</span>
            <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
          </label>
          <Button
            variant="secondary"
            size="lg"
            icon={<Plus className="size-[1.125rem]" />}
            disabled={!newTime}
            onClick={addTime}
          >
            {t('haccp.addTime')}
          </Button>
        </div>
      </fieldset>

      <div className="rounded-lg border border-border bg-surface px-4">
        <Switch
          label={t('haccp.active')}
          description={t('haccp.activeHint')}
          checked={active}
          onChange={setActive}
        />
      </div>

      <Alert tone="info">{t('haccp.disclaimer')}</Alert>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
      {existing && (
        <Button variant="danger" onClick={() => setArchiving(true)}>
          {t('haccp.archive')}
        </Button>
      )}
      <ConfirmDialog
        open={archiving}
        title={t('haccp.archiveConfirm', { name: existing?.name ?? '' })}
        body={t('haccp.archiveBody')}
        confirmLabel={t('haccp.archive')}
        destructive
        loading={archive.isPending}
        onConfirm={() => archive.mutate()}
        onClose={() => setArchiving(false)}
      />
    </form>
  )
}
