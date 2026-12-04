import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { inventoryKeys } from '@/features/inventory/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { rpcErrorCode } from '@/lib/errors'
import { purchasingKeys } from './api'

const KNOWN = [
  'over_receipt',
  'quantity_required',
  'supplier_mismatch',
  'requirement_not_open',
  'order_closed',
  'unit_not_convertible',
  'location_required',
] as const

export function usePurchasingError() {
  const { t } = useTranslation()
  return (error: unknown) => {
    if (!navigator.onLine) return t('inventory.offlineNotSaved')
    const code = rpcErrorCode(error)
    if ((KNOWN as readonly string[]).includes(code))
      return t(`purchasing.errors.${code as (typeof KNOWN)[number]}`)
    if (code === 'invalid_quantity') return t('inventory.movement.invalidQuantity')
    if (code === 'operation_conflict') return t('inventory.conflict')
    if (code === 'product_archived') return t('inventory.detail.notFound')
    if (code === 'forbidden') return t('team.errors.forbidden')
    return t('inventory.saveError')
  }
}

/** Purchasing writes affect needs, orders and stock: refresh all three. */
export function useInvalidatePurchasing() {
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  return () => {
    void queryClient.invalidateQueries({ queryKey: purchasingKeys.requirements(rid) })
    void queryClient.invalidateQueries({ queryKey: purchasingKeys.orders(rid) })
    void queryClient.invalidateQueries({ queryKey: ['purchasing', 'order'] })
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.products(rid) })
  }
}
