import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowRightLeft } from 'lucide-react'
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
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchBalances, inventoryKeys, newOperationId, recordMovement } from './api'
import { useCatalog, useCatalogMaps, useStockErrorMessage } from './hooks'
import { formatQuantity, parseQuantityInput, roundQty } from './stock'
import type { ProductWithStock } from './types'

type SheetType = 'count' | 'in' | 'out' | 'waste' | 'transfer'

interface StockSheetProps {
  product: ProductWithStock | null
  onClose: () => void
  onSaved?: () => void
  initialType?: SheetType
}

/** Records an exact-mode movement. Rendered only while a product is selected. */
export function StockSheet({ product, onClose, onSaved, initialType = 'count' }: StockSheetProps) {
  const { t } = useTranslation()
  return (
    <Sheet
      open={product !== null}
      onClose={onClose}
      title={product?.name ?? t('inventory.movement.title')}
      closeLabel={t('app.close')}
    >
      {product && (
        <StockForm
          key={product.id}
          product={product}
          onDone={() => {
            onSaved?.()
            onClose()
          }}
          initialType={initialType}
        />
      )}
    </Sheet>
  )
}

function StockForm({
  product,
  onDone,
  initialType,
}: {
  product: ProductWithStock
  onDone: () => void
  initialType: SheetType
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useStockErrorMessage()
  const catalog = useCatalog()
  const maps = useCatalogMaps(catalog.data)
  const unit = maps.units.get(product.base_unit_id)
  const activeLocations = useMemo(
    () => (catalog.data?.locations ?? []).filter((l) => !l.archived_at),
    [catalog.data],
  )

  const balances = useQuery({
    queryKey: inventoryKeys.balances(product.id),
    queryFn: () => fetchBalances(product.id),
  })

  const [type, setType] = useState<SheetType>(initialType)
  const [locationId, setLocationId] = useState(
    product.default_location_id ?? activeLocations[0]?.id ?? '',
  )
  const [toLocationId, setToLocationId] = useState('')
  const [raw, setRaw] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Same id across retries of this submission: a request that reached the server but whose
  // response got lost is never applied twice.
  const attempt = useRef<{ key: string; id: string } | null>(null)

  const effectiveLocation = locationId || activeLocations[0]?.id || ''
  const here = balances.data?.find((b) => b.location_id === effectiveLocation)?.quantity ?? 0
  const qty = parseQuantityInput(raw, unit?.allows_decimals ?? true)
  const after =
    qty === null
      ? null
      : type === 'count'
        ? qty
        : type === 'in'
          ? roundQty(here + qty)
          : roundQty(here - qty)

  // A retry of the SAME data reuses its id (a lost response is never applied twice); any change
  // to the data is a new operation (the server refuses an id reused for different data).
  const operationIdFor = (payload: Record<string, unknown>) => {
    const key = JSON.stringify(payload)
    if (attempt.current?.key !== key) attempt.current = { key, id: newOperationId() }
    return attempt.current.id
  }

  const save = useMutation({
    mutationFn: () =>
      recordMovement({
        productId: product.id,
        type,
        quantity: qty ?? 0,
        locationId: effectiveLocation,
        toLocationId: type === 'transfer' ? toLocationId : null,
        reason: reason.trim() || null,
        operationId: operationIdFor({ type, qty, effectiveLocation, toLocationId, reason }),
      }),
    onSuccess: () => {
      toast.show(t('inventory.movement.saved'))
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.products(rid) })
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.balances(product.id) })
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.movements(product.id) })
      onDone()
    },
    onError: (e) => setError(errorMessage(e)),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (qty === null || (type !== 'count' && qty === 0))
      return setError(t('inventory.movement.invalidQuantity'))
    if (after !== null && after < 0) return setError(t('inventory.movement.insufficient'))
    if (type === 'transfer' && (!toLocationId || toLocationId === effectiveLocation)) return
    save.mutate()
  }

  const fmt = (n: number) => formatQuantity(n, unit, i18n.language)
  const typeOptions = (['count', 'in', 'out', 'waste'] as const).map((v) => ({
    value: v,
    label: t(`inventory.movement.types.${v}`),
  }))

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {type === 'transfer' ? (
        <div className="flex items-center justify-between rounded-lg bg-surface-2 px-4 py-3">
          <span className="flex items-center gap-2 font-semibold">
            <ArrowRightLeft className="size-[1.125rem] text-accent" aria-hidden />
            {t('inventory.movement.types.transfer')}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setType('count')}>
            {t('app.cancel')}
          </Button>
        </div>
      ) : (
        <SegmentedControl
          label={t('inventory.movement.title')}
          hideLabel
          value={type}
          onChange={(v) => setType(v)}
          options={typeOptions}
        />
      )}

      <p className="-mt-2 text-sm text-muted">{t(`inventory.movement.hints.${type}`)}</p>

      {activeLocations.length > 1 && (
        <div className={type === 'transfer' ? 'grid grid-cols-2 gap-3' : ''}>
          <Field label={t('inventory.movement.location')}>
            <Select value={effectiveLocation} onChange={(e) => setLocationId(e.target.value)}>
              {activeLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          {type === 'transfer' && (
            <Field label={t('inventory.movement.toLocation')}>
              <Select
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
                required
              >
                <option value="" disabled>
                  —
                </option>
                {activeLocations
                  .filter((l) => l.id !== effectiveLocation)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <QuantityInput
          value={raw}
          onChange={(v) => {
            setRaw(v)
            setError(null)
          }}
          unitLabel={unit?.symbol ?? ''}
          decreaseLabel={t('inventory.movement.decrease')}
          increaseLabel={t('inventory.movement.increase')}
          aria-label={t('inventory.movement.quantity')}
          aria-invalid={error ? true : undefined}
          autoFocus
          placeholder="0"
        />
        <div className="flex justify-between text-sm tabular-nums">
          <span className="text-muted">{t('inventory.movement.current', { qty: fmt(here) })}</span>
          {after !== null && type !== 'transfer' && (
            <span className={after < 0 ? 'font-semibold text-danger' : 'font-semibold text-fg'}>
              {t('inventory.movement.after', { qty: fmt(after) })}
            </span>
          )}
        </div>
      </div>

      {type === 'waste' && (
        <Field label={t('inventory.movement.reason')} optionalLabel={t('app.optional')}>
          <Input
            value={reason}
            maxLength={300}
            placeholder={t('inventory.movement.reasonPlaceholder')}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}

      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-col gap-2">
        <Button type="submit" size="lg" block loading={save.isPending}>
          {t('inventory.movement.save')}
        </Button>
        {type !== 'transfer' && activeLocations.length > 1 && (
          <Button
            variant="ghost"
            icon={<ArrowRightLeft className="size-[1.125rem]" />}
            onClick={() => setType('transfer')}
          >
            {t('inventory.movement.types.transfer')}
          </Button>
        )}
      </div>
    </form>
  )
}
