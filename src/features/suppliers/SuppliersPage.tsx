import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Plus, Truck } from 'lucide-react'
import { Alert, EmptyState, ListSkeleton, PageHeader, Section } from '@/components/ui'
import { formatDeliveryDays } from '@/features/purchasing/format'
import { useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { useSuppliers } from './api'

export function SuppliersPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const suppliers = useSuppliers()
  const active = (suppliers.data ?? []).filter((s) => !s.archived_at)
  const manage = can('suppliers.manage')

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('suppliers.title')}
        actions={
          manage && (
            <Link
              to="/suppliers/new"
              className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-4 font-semibold text-primary-fg shadow-xs"
            >
              <Plus className="size-[1.125rem]" aria-hidden />
              {t('suppliers.new')}
            </Link>
          )
        }
      />
      {suppliers.isLoading ? (
        <ListSkeleton />
      ) : suppliers.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : active.length === 0 ? (
        <EmptyState
          icon={<Truck />}
          title={t('suppliers.empty')}
          body={manage ? t('suppliers.emptyBody') : t('suppliers.emptyCook')}
        />
      ) : (
        <Section>
          {active.map((s) => (
            <Link
              key={s.id}
              to={`/suppliers/${s.id}`}
              className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-2"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{s.name}</span>
                <span className="truncate text-sm text-muted">
                  {s.delivery_days.length
                    ? t('suppliers.deliveries', { days: formatDeliveryDays(s.delivery_days, t) })
                    : t('suppliers.noDeliveryDays')}
                  {s.contact_name ? ` · ${s.contact_name}` : ''}
                </span>
              </span>
              <ChevronRight className="size-5 text-subtle" aria-hidden />
            </Link>
          ))}
        </Section>
      )}
    </div>
  )
}
