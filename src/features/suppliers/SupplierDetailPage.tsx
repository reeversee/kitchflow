import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Archive, ArrowLeft, Pencil, Star, Truck } from 'lucide-react'
import { Badge, Button, ConfirmDialog, IconButton, ListSkeleton, Section } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { StatePage } from '@/components/system/StatePage'
import { useProducts } from '@/features/inventory/hooks'
import { formatDeliveryDays } from '@/features/purchasing/format'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { supplierKeys, updateSupplier, useSupplierLinks, useSuppliers } from './api'
import { ContactActions } from './ContactActions'

export function SupplierDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { can } = useRestaurant()
  const { restaurant_id: rid } = useActiveMembership()
  const suppliers = useSuppliers()
  const links = useSupplierLinks()
  const products = useProducts()
  const [archiving, setArchiving] = useState(false)

  const archive = useMutation({
    mutationFn: () => updateSupplier(id, { archived_at: new Date().toISOString() }),
    onSuccess: () => {
      toast.show(t('suppliers.archived'))
      void queryClient.invalidateQueries({ queryKey: supplierKeys.all(rid) })
      navigate('/suppliers', { replace: true })
    },
    onError: () => toast.show(t('inventory.saveError'), { tone: 'error' }),
  })

  if (suppliers.isLoading) return <ListSkeleton />
  const s = suppliers.data?.find((x) => x.id === id)
  if (!s || s.archived_at)
    return <StatePage icon={<Truck />} title={t('suppliers.notFound')} body="" />

  const productNames = new Map((products.data ?? []).map((p) => [p.id, p.name]))
  const supplied = (links.data ?? [])
    .filter((l) => l.supplier_id === s.id && productNames.has(l.product_id))
    .map((l) => ({
      id: l.product_id,
      name: productNames.get(l.product_id)!,
      primary: l.is_primary,
    }))
    .toSorted(
      (a, b) =>
        Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name, i18n.language),
    )

  const info: [string, string | null][] = [
    [t('suppliers.form.contactName'), s.contact_name],
    [t('suppliers.form.phone'), s.phone],
    [t('suppliers.form.email'), s.email],
    [
      t('suppliers.form.deliveryDays'),
      s.delivery_days.length ? formatDeliveryDays(s.delivery_days, t) : null,
    ],
    [t('suppliers.form.deliveryNotes'), s.delivery_notes],
    [t('suppliers.form.minOrder'), s.min_order_note],
    [t('suppliers.form.notes'), s.notes],
  ]

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header className="flex flex-col gap-3">
        <div className="-mx-2 flex items-center justify-between">
          <Link
            to="/suppliers"
            aria-label={t('app.back')}
            className="inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
          >
            <ArrowLeft className="size-5" aria-hidden />
          </Link>
          {can('suppliers.manage') && (
            <IconButton
              label={t('suppliers.edit')}
              icon={<Pencil className="size-5" />}
              onClick={() => navigate(`/suppliers/${s.id}/edit`)}
            />
          )}
        </div>
        <h1 className="text-3xl font-bold tracking-[-0.025em] text-balance lg:text-4xl">
          {s.name}
        </h1>
      </header>

      <ContactActions supplier={s} />

      <Section title={t('suppliers.contact')}>
        <dl className="divide-y divide-border">
          {info
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-3 text-[0.9375rem]">
                <dt className="shrink-0 text-muted">{k}</dt>
                <dd className="text-right whitespace-pre-line">{v}</dd>
              </div>
            ))}
        </dl>
      </Section>

      <Section title={t('suppliers.products')}>
        {supplied.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">{t('suppliers.noProducts')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {supplied.map((p) => (
              <li key={p.id}>
                <Link
                  to={`/inventory/p/${p.id}`}
                  className="flex min-h-12 items-center gap-2 px-4 py-2 hover:bg-surface-2"
                >
                  <span className="flex-1 truncate">{p.name}</span>
                  {p.primary && (
                    <Badge tone="primary">
                      <Star className="size-3 fill-current" aria-hidden />
                      {t('suppliers.primary')}
                    </Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {can('suppliers.manage') && (
        <Button
          variant="danger"
          icon={<Archive className="size-[1.125rem]" />}
          onClick={() => setArchiving(true)}
        >
          {t('suppliers.archive')}
        </Button>
      )}
      <ConfirmDialog
        open={archiving}
        title={t('suppliers.archiveConfirmTitle', { name: s.name })}
        body={t('suppliers.archiveConfirmBody')}
        confirmLabel={t('suppliers.archive')}
        destructive
        loading={archive.isPending}
        onConfirm={() => archive.mutate()}
        onClose={() => setArchiving(false)}
      />
    </div>
  )
}
