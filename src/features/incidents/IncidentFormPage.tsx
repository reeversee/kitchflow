import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useEquipment } from '@/features/haccp/api'
import { useZones } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import {
  CATEGORIES,
  PRIORITIES,
  createIncident,
  incidentKeys,
  type IncidentCategory,
  type IncidentPriority,
} from './api'

/** "Comunicar incidencia": anyone, in a few taps. Optional context can be pre-filled by link. */
export function IncidentFormPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { restaurant_id: rid } = useActiveMembership()
  const { moduleEnabled } = useRestaurant()
  const zones = useZones()
  const equipment = useEquipment()
  const preCategory = CATEGORIES.find((c) => c === params.get('category'))
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<IncidentCategory>(preCategory ?? 'breakdown')
  const [priority, setPriority] = useState<IncidentPriority>('normal')
  const [zoneId, setZoneId] = useState('')
  const [equipmentId, setEquipmentId] = useState(params.get('equipment') ?? '')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Fixed for this form: a retry after a lost response cannot create a second incident.
  const id = useRef(crypto.randomUUID())

  const send = useMutation({
    mutationFn: () =>
      createIncident({
        restaurantId: rid,
        id: id.current,
        title: title.trim(),
        category,
        priority,
        description: description.trim() || null,
        zoneId: zoneId || null,
        equipmentId: equipmentId || null,
      }),
    onSuccess: (newId) => {
      void queryClient.invalidateQueries({ queryKey: incidentKeys.all(rid) })
      toast.show(t('incidents.sent'))
      navigate(`/incidents/${newId}`, { replace: true })
    },
    onError: (e) => {
      if (!navigator.onLine) return setError(t('inventory.offlineNotSaved'))
      const code = rpcErrorCode(e)
      if (code === 'invalid_title') return setError(t('incidents.errors.invalid_title'))
      // This id was already used: the first send arrived (its answer was lost). Show that incident.
      if (code === 'operation_conflict') {
        void queryClient.invalidateQueries({ queryKey: incidentKeys.all(rid) })
        return navigate(`/incidents/${id.current}`, { replace: true })
      }
      setError(t('inventory.saveError'))
    },
  })

  const activeEquipment = (equipment.data ?? []).filter(
    (e) => !e.archived_at || e.id === equipmentId,
  )

  return (
    <form
      noValidate
      className="flex flex-col gap-5 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (title.trim().length < 3) return setError(t('incidents.errors.invalid_title'))
        send.mutate()
      }}
    >
      <header className="flex items-center gap-2">
        <Link
          to="/incidents"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">{t('incidents.new')}</h1>
      </header>

      <Field label={t('incidents.fields.title')}>
        <Input
          value={title}
          maxLength={100}
          autoFocus
          placeholder={t('incidents.fields.titlePlaceholder')}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('incidents.fields.category')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                'min-h-12 rounded-md border px-3 text-left text-sm font-semibold',
                category === c
                  ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                  : 'border-border-strong bg-surface',
              )}
            >
              {t(`incidents.categories.${c}`)}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('incidents.fields.priority')}</legend>
        <div className="grid grid-cols-4 gap-1.5">
          {PRIORITIES.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={priority === p}
              onClick={() => setPriority(p)}
              className={cn(
                'h-12 rounded-md border text-sm font-semibold',
                priority === p
                  ? p === 'urgent'
                    ? 'border-2 border-danger bg-danger-soft text-danger'
                    : 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                  : 'border-border-strong bg-surface',
              )}
            >
              {t(`incidents.priorities.${p}`)}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        <Field label={t('incidents.fields.zone')} optionalLabel={t('app.optional')}>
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
        {moduleEnabled('haccp') && activeEquipment.length > 0 && (
          <Field label={t('incidents.fields.equipment')} optionalLabel={t('app.optional')}>
            <Select value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
              <option value="">—</option>
              {activeEquipment.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <Field label={t('incidents.fields.description')} optionalLabel={t('app.optional')}>
        <Textarea
          value={description}
          maxLength={1000}
          placeholder={t('incidents.fields.descriptionPlaceholder')}
          onChange={(e) => setDescription(e.target.value)}
          className="min-h-24"
        />
      </Field>

      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={send.isPending}>
        {t('incidents.send')}
      </Button>
    </form>
  )
}
