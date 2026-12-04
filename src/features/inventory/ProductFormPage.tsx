import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import {
  Alert,
  Button,
  Field,
  Input,
  ListSkeleton,
  SegmentedControl,
  Select,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import {
  primaryMap,
  setPrimarySupplier,
  supplierKeys,
  useSupplierLinks,
  useSuppliers,
  type Supplier,
} from '@/features/suppliers/api'
import { createProduct, fetchProduct, inventoryKeys, updateProduct, type ProductInput } from './api'
import { useCatalog } from './hooks'
import { parseQuantityInput } from './stock'
import type { Catalog, ProductWithStock, TrackingMode } from './types'

export function ProductFormPage() {
  const { id } = useParams()
  const { can } = useRestaurant()
  const catalog = useCatalog()
  const suppliers = useSuppliers()
  const links = useSupplierLinks()
  const product = useQuery({
    queryKey: ['inventory', 'product', id],
    queryFn: () => fetchProduct(id!),
    enabled: Boolean(id),
  })
  if (!can('inventory.manageProducts')) return <ForbiddenPage />
  if (catalog.isLoading || suppliers.isLoading || links.isLoading || (id && product.isLoading))
    return <ListSkeleton rows={5} />
  if (!catalog.data || (id && !product.data)) return <Alert tone="danger" title="—" />
  return (
    <ProductForm
      key={id ?? 'new'}
      catalog={catalog.data}
      product={product.data ?? null}
      suppliers={(suppliers.data ?? []).filter((s) => !s.archived_at)}
      primarySupplierId={id ? (primaryMap(links.data).get(id) ?? null) : null}
    />
  )
}

const numText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

function ProductForm({
  catalog,
  product,
  suppliers,
  primarySupplierId,
}: {
  catalog: Catalog
  product: ProductWithStock | null
  suppliers: Supplier[]
  primarySupplierId: string | null
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()

  const units = catalog.units.filter((u) => !u.archived_at || u.id === product?.base_unit_id)
  const categories = catalog.categories.filter(
    (c) => !c.archived_at || c.id === product?.category_id,
  )
  const locations = catalog.locations.filter(
    (l) => !l.archived_at || l.id === product?.default_location_id,
  )
  const defaultUnit = units.find((u) => u.code === 'kg') ?? units[0]

  const [name, setName] = useState(product?.name ?? '')
  const [mode, setMode] = useState<TrackingMode>(product?.tracking_mode ?? 'quick')
  const [categoryId, setCategoryId] = useState(product?.category_id ?? '')
  const [unitId, setUnitId] = useState(product?.base_unit_id ?? defaultUnit?.id ?? '')
  const [locationId, setLocationId] = useState(product?.default_location_id ?? '')
  const [supplierId, setSupplierId] = useState(primarySupplierId ?? '')
  const created = useRef<string | null>(null)
  const [min, setMin] = useState(numText(product?.min_stock ?? null))
  const [target, setTarget] = useState(numText(product?.target_stock ?? null))
  const [purchaseUnitId, setPurchaseUnitId] = useState(product?.purchase_unit_id ?? '')
  const [purchaseFactor, setPurchaseFactor] = useState(numText(product?.purchase_factor ?? null))
  const [description, setDescription] = useState(product?.description ?? '')
  const [notes, setNotes] = useState(product?.notes ?? '')
  const [showMore, setShowMore] = useState(
    Boolean(product?.purchase_unit_id || product?.description || product?.notes),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)

  const unitLocked = Boolean(product && (product.last_reviewed_at || product.status !== 'unknown'))
  const unit = units.find((u) => u.id === unitId)
  const purchaseUnit = units.find((u) => u.id === purchaseUnitId)

  const save = useMutation({
    mutationFn: async (input: ProductInput) => {
      // If a previous attempt already created the product (and only the supplier step failed), a
      // retry updates that product instead of creating a duplicate.
      const existingId = product?.id ?? created.current
      const productId = existingId ?? (created.current = await createProduct(rid, input))
      if (existingId) await updateProduct(existingId, input)
      if ((supplierId || null) !== primarySupplierId)
        await setPrimarySupplier(productId, supplierId || null)
      return productId
    },
    onSuccess: (productId) => {
      toast.show(product ? t('inventory.form.saved') : t('inventory.form.created'))
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.products(rid) })
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'product', productId] })
      void queryClient.invalidateQueries({ queryKey: supplierKeys.links(rid) })
      navigate(`/inventory/p/${productId}`, { replace: true })
    },
    onError: (e: { code?: string; message?: string }) => {
      if (e.code === '23505') setErrors({ name: t('inventory.form.duplicate') })
      else if (e.message === 'unit_locked') setFormError(t('inventory.form.unitLocked'))
      else
        setFormError(navigator.onLine ? t('inventory.saveError') : t('inventory.offlineNotSaved'))
    },
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const next: Record<string, string> = {}
    const parseOpt = (raw: string, key: string) => {
      if (!raw.trim()) return null
      const n = parseQuantityInput(raw, true)
      if (n === null) next[key] = t('inventory.form.invalidNumber')
      return n
    }
    const trimmed = name.trim().replace(/\s+/g, ' ')
    if (!trimmed) next.name = t('inventory.form.nameRequired')
    // Thresholds are kept even in quick mode so switching modes never silently loses them.
    const minN = parseOpt(min, 'min')
    const targetN = parseOpt(target, 'target')
    if (minN !== null && targetN !== null && targetN < minN)
      next.target = t('inventory.form.targetBelowMin')
    const factorN = purchaseUnitId ? parseOpt(purchaseFactor, 'purchaseFactor') : null
    if (purchaseUnitId && (factorN === null || factorN <= 0))
      next.purchaseFactor = t('inventory.form.invalidNumber')
    setErrors(next)
    if (Object.keys(next).length > 0) return

    save.mutate({
      name: trimmed,
      tracking_mode: mode,
      category_id: categoryId || null,
      base_unit_id: unitId,
      default_location_id: locationId || null,
      min_stock: minN,
      target_stock: targetN,
      purchase_unit_id: purchaseUnitId || null,
      purchase_factor: purchaseUnitId ? factorN : null,
      description: description.trim() || null,
      notes: notes.trim() || null,
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to={product ? `/inventory/p/${product.id}` : '/inventory'}
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">
          {product ? t('inventory.form.titleEdit') : t('inventory.form.titleNew')}
        </h1>
      </header>

      {formError && <Alert tone="danger">{formError}</Alert>}

      <Field label={t('inventory.form.name')} error={errors.name}>
        <Input
          value={name}
          maxLength={80}
          autoFocus={!product}
          autoCapitalize="sentences"
          placeholder={t('inventory.form.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <SegmentedControl
          label={t('inventory.form.mode')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'quick', label: t('inventory.modes.quick') },
            { value: 'exact', label: t('inventory.modes.exact') },
          ]}
        />
        <p className="text-sm text-muted">
          {mode === 'quick' ? t('inventory.modes.quickHint') : t('inventory.modes.exactHint')}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('inventory.form.category')}>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">{t('inventory.form.none')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('inventory.form.unit')}>
          <Select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            // Stock is stored in the base unit: once recorded, the unit is locked (server enforces it).
            disabled={unitLocked}
            title={unitLocked ? t('inventory.form.unitLocked') : undefined}
          >
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.symbol})
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label={t('inventory.form.location')}>
        <Select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">{t('inventory.form.none')}</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>

      {suppliers.length > 0 && (
        <Field label={t('inventory.form.supplier')} hint={t('inventory.form.supplierHint')}>
          <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{t('inventory.form.none')}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {mode === 'exact' && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">{t('inventory.form.thresholds')}</legend>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`${t('inventory.form.min')} (${unit?.symbol ?? ''})`} error={errors.min}>
              <Input
                inputMode="decimal"
                value={min}
                onChange={(e) => setMin(e.target.value)}
                placeholder="0"
              />
            </Field>
            <Field
              label={`${t('inventory.form.target')} (${unit?.symbol ?? ''})`}
              error={errors.target}
            >
              <Input
                inputMode="decimal"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="0"
              />
            </Field>
          </div>
          <p className="text-sm text-muted">{t('inventory.form.minHint')}</p>
        </fieldset>
      )}

      <div className="flex flex-col gap-4">
        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
          className="-mx-1 flex min-h-11 items-center justify-between rounded-md px-1 text-sm font-semibold text-fg"
        >
          {t('inventory.form.moreSection')}
          <ChevronDown
            className={`size-5 text-muted transition-transform ${showMore ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
        {showMore && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('inventory.form.purchaseUnit')}>
                <Select value={purchaseUnitId} onChange={(e) => setPurchaseUnitId(e.target.value)}>
                  <option value="">{t('inventory.form.none')}</option>
                  {units
                    .filter((u) => u.id !== unitId)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </Select>
              </Field>
              {purchaseUnit && (
                <Field
                  label={t('inventory.form.purchaseFactor', {
                    unit: purchaseUnit.name.toLowerCase(),
                    base: unit?.symbol ?? '',
                  })}
                  error={errors.purchaseFactor}
                >
                  <Input
                    inputMode="decimal"
                    value={purchaseFactor}
                    onChange={(e) => setPurchaseFactor(e.target.value)}
                    placeholder="6"
                  />
                </Field>
              )}
            </div>
            <p className="-mt-2 text-sm text-muted">{t('inventory.form.purchaseHint')}</p>
            <Field label={t('inventory.form.description')} optionalLabel={t('app.optional')}>
              <Textarea
                value={description}
                maxLength={500}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            <Field label={t('inventory.form.notes')} optionalLabel={t('app.optional')}>
              <Textarea value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        )}
      </div>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-20 -mx-4 bg-gradient-to-t from-bg via-bg to-bg/0 px-4 pt-4 pb-1 sm:-mx-6 sm:px-6 lg:bottom-0 lg:-mx-10 lg:px-10">
        <Button type="submit" size="lg" block loading={save.isPending}>
          {t('inventory.form.save')}
        </Button>
      </div>
    </form>
  )
}
