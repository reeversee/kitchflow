import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Wheat } from 'lucide-react'
import { Alert, Button, EmptyState, Field, ListSkeleton, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useProducts } from '@/features/inventory/hooks'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useProfileNames } from '@/features/team/useProfileNames'
import { cn } from '@/lib/cn'
import { rpcErrorCode } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import {
  ALLERGENS,
  allergenKeys,
  setProductAllergens,
  statusOf,
  useAllergenProfiles,
  type Allergen,
  type AllergenProfile,
  type AllergenStatus,
} from './api'
import { StatusBadge } from './AllergensPage'

export function ProductAllergensPage() {
  const { productId = '' } = useParams()
  const { t } = useTranslation()
  const { timezone } = useActiveMembership()
  const { can } = useRestaurant()
  const products = useProducts()
  const profiles = useAllergenProfiles()
  const [editing, setEditing] = useState(false)
  const product = products.data?.find((p) => p.id === productId)
  const profile = profiles.data?.get(productId)
  const names = useProfileNames([profile?.verified_by])

  const back = (
    <Link
      to="/allergens"
      aria-label={t('app.back')}
      className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  )
  if (products.isLoading || profiles.isLoading) return <ListSkeleton rows={6} />
  if (products.isError || profiles.isError)
    return <Alert tone="danger" title={t('states.errorTitle')} />
  if (!product)
    return (
      <div className="flex flex-col gap-4">
        {back}
        <EmptyState icon={<Wheat />} title={t('states.notFoundTitle')} />
      </div>
    )

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        {back}
        <h1 className="min-w-0 text-xl font-bold tracking-[-0.02em] text-pretty">{product.name}</h1>
      </header>

      {profile ? (
        <p className="text-sm text-muted">
          {t('allergens.verifiedBy', {
            name: names.data?.get(profile.verified_by ?? '') ?? '—',
            date: formatDateTime(profile.verified_at, timezone),
          })}
        </p>
      ) : (
        <Alert tone="warning">{t('allergens.neverVerified')}</Alert>
      )}

      {editing ? (
        <EditForm product={product.id} profile={profile} onDone={() => setEditing(false)} />
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
            {ALLERGENS.map((a) => (
              <li key={a} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
                <span>{t(`allergens.names.${a}`)}</span>
                <StatusBadge status={statusOf(profile, a)} />
              </li>
            ))}
          </ul>
          {profile?.notes && (
            <p className="rounded-lg border border-border bg-surface px-4 py-3 text-pretty">
              {profile.notes}
            </p>
          )}
          {can('allergens.verify') ? (
            <Button size="lg" onClick={() => setEditing(true)}>
              {t('allergens.edit')}
            </Button>
          ) : (
            <p className="text-sm text-muted">{t('allergens.readOnly')}</p>
          )}
        </>
      )}
      <p className="text-sm text-muted">{t('allergens.disclaimer')}</p>
    </div>
  )
}

function EditForm({
  product,
  profile,
  onDone,
}: {
  product: string
  profile: AllergenProfile | undefined
  onDone: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const [statuses, setStatuses] = useState(
    () =>
      Object.fromEntries(ALLERGENS.map((a) => [a, statusOf(profile, a)])) as Record<
        Allergen,
        AllergenStatus
      >,
  )
  const [notes, setNotes] = useState(profile?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  // Fixed while editing: a retry after a lost response is recognised by the server.
  const [expectedVersion] = useState(profile?.version ?? null)

  const save = useMutation({
    mutationFn: () =>
      setProductAllergens({
        productId: product,
        statuses,
        notes: notes.trim() || null,
        expectedVersion,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: allergenKeys.all(rid) })
      toast.show(t('app.saved'))
      onDone()
    },
    onError: (e) => {
      if (!navigator.onLine) return setError(t('inventory.offlineNotSaved'))
      if (rpcErrorCode(e) === 'stale_version') {
        // Someone else verified meanwhile: show their answers instead of overwriting them.
        void queryClient.invalidateQueries({ queryKey: allergenKeys.all(rid) })
        toast.show(t('allergens.stale'), { tone: 'error' })
        return onDone()
      }
      setError(t('inventory.saveError'))
    },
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
      {ALLERGENS.map((a) => (
        <AllergenChoice
          key={a}
          allergen={a}
          value={statuses[a]}
          onChange={(value) => setStatuses((s) => ({ ...s, [a]: value }))}
        />
      ))}
      <Field label={t('allergens.notes')} optionalLabel={t('app.optional')}>
        <Textarea value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid grid-cols-2 gap-2">
        <Button size="lg" variant="secondary" onClick={onDone}>
          {t('app.cancel')}
        </Button>
        <Button type="submit" size="lg" loading={save.isPending}>
          {t('allergens.save')}
        </Button>
      </div>
    </form>
  )
}

/** Selected answers get the status colour AND a strong border: unmistakable in light and dark. */
const CHOICE_SELECTED: Record<AllergenStatus, string> = {
  contains: 'border-danger bg-danger-soft text-danger',
  may_contain: 'border-warning bg-warning-soft text-warning',
  free: 'border-success bg-success-soft text-success',
  pending: 'border-fg bg-surface-2 text-fg',
}

function AllergenChoice({
  allergen,
  value,
  onChange,
}: {
  allergen: Allergen
  value: AllergenStatus
  onChange: (value: AllergenStatus) => void
}) {
  const { t } = useTranslation()
  const options: { value: AllergenStatus; label: string }[] = [
    { value: 'contains', label: t('allergens.status.contains') },
    { value: 'may_contain', label: t('allergens.short.may_contain') },
    { value: 'free', label: t('allergens.status.free') },
    { value: 'pending', label: t('allergens.status.pending') },
  ]
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-semibold">{t(`allergens.names.${allergen}`)}</legend>
      <div className="grid grid-cols-4 gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-12 rounded-md border-2 px-1 text-sm leading-tight font-semibold text-balance',
              value === o.value
                ? CHOICE_SELECTED[o.value]
                : 'border-border bg-surface text-muted hover:text-fg',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
