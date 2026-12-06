import { useDeferredValue, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Search, Trash2 } from 'lucide-react'
import {
  Alert,
  Button,
  Field,
  Input,
  QuantityInput,
  SegmentedControl,
  Select,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { useCatalogMaps, useCatalog, useProducts } from '@/features/inventory/hooks'
import { StatusBadge } from '@/features/inventory/StatusVisuals'
import { formatQuantity, parseQuantityInput } from '@/features/inventory/stock'
import type { ProductWithStock } from '@/features/inventory/types'
import { useAuth } from '@/features/auth/AuthProvider'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from '@/features/suppliers/api'
import { useProfileNames } from '@/features/team/useProfileNames'
import { addRequirement, cancelRequirement, updateRequirement, type Requirement } from './api'
import { useInvalidatePurchasing, usePurchasingError } from './hooks'

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Anyone can propose a product for the next order (search → pick → optional qty). */
export function AddRequirementSheet({
  open,
  onClose,
  initialProduct,
}: {
  open: boolean
  onClose: () => void
  initialProduct?: ProductWithStock | null
}) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('purchasing.addTitle')}
      closeLabel={t('app.close')}
    >
      {open && <AddForm onDone={onClose} initialProduct={initialProduct ?? null} />}
    </Sheet>
  )
}

function AddForm({
  onDone,
  initialProduct,
}: {
  onDone: () => void
  initialProduct: ProductWithStock | null
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const products = useProducts()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const invalidate = useInvalidatePurchasing()
  const errorMessage = usePurchasingError()
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [picked, setPicked] = useState<ProductWithStock | null>(initialProduct)
  const [raw, setRaw] = useState('')
  const [note, setNote] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const matches = useMemo(() => {
    const q = fold(deferred.trim())
    const all = products.data ?? []
    return (q ? all.filter((p) => fold(p.name).includes(q)) : all).slice(0, 30)
  }, [products.data, deferred])

  const unit = picked ? maps.units.get(picked.purchase_unit_id ?? picked.base_unit_id) : undefined

  const save = useMutation({
    mutationFn: () => {
      const qty = raw.trim() ? parseQuantityInput(raw, true) : null
      return addRequirement({
        productId: picked!.id,
        quantity: qty,
        unitId: unit?.id ?? null,
        note: note.trim() || null,
        priority: urgent ? 'urgent' : 'normal',
      })
    },
    onSuccess: (res) => {
      invalidate()
      if (!res.ok) return setError(t('purchasing.alreadyOrdered', { name: picked!.name }))
      toast.show(
        res.existing
          ? t('purchasing.alreadyInList', { name: picked!.name })
          : t('purchasing.added', { name: picked!.name }),
      )
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  if (!picked) {
    return (
      <div className="flex flex-col gap-3">
        <label className="relative block">
          <span className="sr-only">{t('purchasing.addSearch')}</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('purchasing.addSearch')}
            className="h-12 w-full rounded-lg border border-border-strong bg-surface pr-4 pl-11 text-base focus:border-primary focus:ring-4 focus:ring-primary/15 focus:outline-none"
          />
        </label>
        <ul className="-mx-5 max-h-[50dvh] divide-y divide-border overflow-y-auto">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setPicked(p)}
                className="flex min-h-14 w-full items-center gap-3 px-5 text-left hover:bg-surface-2"
              >
                <span className="flex-1 truncate font-medium">{p.name}</span>
                <StatusBadge status={p.status} />
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li className="px-5 py-4 text-sm text-muted">{t('inventory.noResults')}</li>
          )}
        </ul>
      </div>
    )
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (raw.trim() && parseQuantityInput(raw, true) === null)
          return setError(t('inventory.movement.invalidQuantity'))
        save.mutate()
      }}
    >
      <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-4 py-3">
        <span className="min-w-0 truncate font-semibold">{picked.name}</span>
        {!initialProduct && (
          <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>
            {t('app.back')}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <QuantityInput
          value={raw}
          onChange={setRaw}
          unitLabel={unit?.symbol ?? ''}
          decreaseLabel={t('inventory.movement.decrease')}
          increaseLabel={t('inventory.movement.increase')}
          aria-label={t('purchasing.addQuantity')}
          placeholder="—"
        />
        <p className="text-sm text-muted">
          {t('purchasing.addQuantityHint')}
          {picked.tracking_mode === 'exact' && picked.status !== 'unknown'
            ? ` ${t('purchasing.requirement.suggested', { qty: formatQuantity(picked.quantity, maps.units.get(picked.base_unit_id), i18n.language) })}`
            : ''}
        </p>
      </div>
      <Field label={t('purchasing.addNote')} optionalLabel={t('app.optional')}>
        <Input
          value={note}
          maxLength={300}
          placeholder={t('purchasing.addNotePlaceholder')}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <SegmentedControl
        label={t('purchasing.requirement.priority')}
        value={urgent ? 'urgent' : 'normal'}
        onChange={(v) => setUrgent(v === 'urgent')}
        options={[
          { value: 'normal', label: t('purchasing.requirement.normal') },
          { value: 'urgent', label: t('purchasing.urgent') },
        ]}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('purchasing.add')}
      </Button>
    </form>
  )
}

/** Leads review a need (quantity, unit, supplier, priority, note) or remove it. */
export function RequirementSheet({
  requirement,
  onClose,
}: {
  requirement: Requirement | null
  onClose: () => void
}) {
  const { t } = useTranslation()
  const products = useProducts()
  const product = products.data?.find((p) => p.id === requirement?.product_id)
  return (
    <Sheet
      open={requirement !== null}
      onClose={onClose}
      title={product?.name ?? t('purchasing.requirement.title')}
      closeLabel={t('app.close')}
    >
      {requirement && product && (
        <RequirementForm
          key={requirement.id}
          requirement={requirement}
          product={product}
          onDone={onClose}
        />
      )}
    </Sheet>
  )
}

function RequirementForm({
  requirement,
  product,
  onDone,
}: {
  requirement: Requirement
  product: ProductWithStock
  onDone: () => void
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const { session } = useAuth()
  const { can } = useRestaurant()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const suppliers = useSuppliers()
  const invalidate = useInvalidatePurchasing()
  const errorMessage = usePurchasingError()
  const names = useProfileNames([requirement.requested_by])
  const lead = can('purchasing.confirmOrder')
  const unitOptions = [product.purchase_unit_id, product.base_unit_id]
    .filter((x, i, arr): x is string => Boolean(x) && arr.indexOf(x) === i)
    .map((id) => maps.units.get(id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u))

  const [raw, setRaw] = useState(
    requirement.quantity !== null ? String(requirement.quantity).replace('.', ',') : '',
  )
  const [unitId, setUnitId] = useState(requirement.unit_id ?? unitOptions[0]?.id ?? '')
  const [supplierId, setSupplierId] = useState(requirement.supplier_id ?? '')
  const [urgent, setUrgent] = useState(requirement.priority === 'urgent')
  const [note, setNote] = useState(requirement.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const unit = maps.units.get(unitId)

  const save = useMutation({
    mutationFn: () =>
      updateRequirement({
        id: requirement.id,
        quantity: raw.trim() ? parseQuantityInput(raw, true) : null,
        unitId: unitId || null,
        supplierId: supplierId || null,
        priority: urgent ? 'urgent' : 'normal',
        note: note.trim() || null,
      }),
    onSuccess: () => {
      invalidate()
      toast.show(t('app.saved'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: () => cancelRequirement(requirement.id),
    onSuccess: () => {
      invalidate()
      toast.show(t('purchasing.requirement.removed'))
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })
  const canRemove =
    lead || (requirement.requested_by === session?.user.id && requirement.status === 'pending')

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        if (raw.trim() && parseQuantityInput(raw, true) === null)
          return setError(t('inventory.movement.invalidQuantity'))
        save.mutate()
      }}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <StatusBadge status={product.status} />
        {product.tracking_mode === 'exact' && product.status !== 'unknown' && (
          <span>
            {t('purchasing.requirement.suggested', {
              qty: formatQuantity(
                product.quantity,
                maps.units.get(product.base_unit_id),
                i18n.language,
              ),
            })}
          </span>
        )}
        <span>
          {requirement.source === 'auto'
            ? t('purchasing.requirement.autoHint')
            : t('purchasing.requirement.requestedBy', {
                name: names.data?.get(requirement.requested_by ?? '') ?? '…',
              })}
        </span>
      </div>

      {lead ? (
        <>
          <div className="flex flex-col gap-3">
            <QuantityInput
              value={raw}
              onChange={setRaw}
              unitLabel={unit?.symbol ?? ''}
              decreaseLabel={t('inventory.movement.decrease')}
              increaseLabel={t('inventory.movement.increase')}
              aria-label={t('purchasing.requirement.quantity')}
              autoFocus={requirement.quantity === null}
              placeholder="—"
            />
            {unitOptions.length > 1 && (
              <SegmentedControl
                label={t('purchasing.requirement.unit')}
                hideLabel
                value={unitId}
                onChange={setUnitId}
                options={unitOptions.map((u) => ({ value: u.id, label: u.name }))}
              />
            )}
          </div>
          <Field label={t('purchasing.requirement.supplier')}>
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{t('purchasing.noSupplier')}</option>
              {(suppliers.data ?? [])
                .filter((s) => !s.archived_at || s.id === requirement.supplier_id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <SegmentedControl
            label={t('purchasing.requirement.priority')}
            value={urgent ? 'urgent' : 'normal'}
            onChange={(v) => setUrgent(v === 'urgent')}
            options={[
              { value: 'normal', label: t('purchasing.requirement.normal') },
              { value: 'urgent', label: t('purchasing.urgent') },
            ]}
          />
          <Field label={t('purchasing.requirement.note')} optionalLabel={t('app.optional')}>
            <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </>
      ) : (
        requirement.note && (
          <p className="rounded-md bg-surface-2 px-4 py-3 text-[0.9375rem]">{requirement.note}</p>
        )
      )}

      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-col gap-2">
        {lead && (
          <Button type="submit" size="lg" block loading={save.isPending}>
            {t('purchasing.requirement.save')}
          </Button>
        )}
        {canRemove && (
          <Button
            variant="danger"
            block
            icon={<Trash2 className="size-[1.125rem]" />}
            loading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {t('purchasing.requirement.remove')}
          </Button>
        )}
      </div>
    </form>
  )
}
