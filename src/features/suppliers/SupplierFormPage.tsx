import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { Alert, Button, Field, Input, ListSkeleton, Textarea } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { cn } from '@/lib/cn'
import {
  createSupplier,
  supplierKeys,
  updateSupplier,
  useSuppliers,
  type Supplier,
  type SupplierInput,
} from './api'

export function SupplierFormPage() {
  const { id } = useParams()
  const { can } = useRestaurant()
  const suppliers = useSuppliers()
  if (!can('suppliers.manage')) return <ForbiddenPage />
  if (id && suppliers.isLoading) return <ListSkeleton />
  const existing = id ? (suppliers.data?.find((s) => s.id === id) ?? null) : null
  if (id && !existing) return <Alert tone="danger" title="—" />
  return <SupplierForm key={id ?? 'new'} supplier={existing} />
}

const PHONE = /^[+0-9 ()./-]{3,30}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const URL_RE = /^https?:\/\/\S+$/i
const clean = (s: string) => s.trim() || null

function SupplierForm({ supplier }: { supplier: Supplier | null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const [v, setV] = useState({
    name: supplier?.name ?? '',
    contact_name: supplier?.contact_name ?? '',
    phone: supplier?.phone ?? '',
    whatsapp: supplier?.whatsapp ?? '',
    email: supplier?.email ?? '',
    website: supplier?.website ?? '',
    app_url: supplier?.app_url ?? '',
    delivery_notes: supplier?.delivery_notes ?? '',
    min_order_note: supplier?.min_order_note ?? '',
    notes: supplier?.notes ?? '',
  })
  const [days, setDays] = useState<number[]>(supplier?.delivery_days ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const set =
    (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setV((cur) => ({ ...cur, [k]: e.target.value }))

  const save = useMutation({
    mutationFn: async (input: SupplierInput) => {
      if (supplier) {
        await updateSupplier(supplier.id, input)
        return supplier.id
      }
      return createSupplier(rid, input)
    },
    onSuccess: (sid) => {
      toast.show(t('suppliers.saved'))
      void queryClient.invalidateQueries({ queryKey: supplierKeys.all(rid) })
      navigate(`/suppliers/${sid}`, { replace: true })
    },
    onError: (e: { code?: string }) =>
      e.code === '23505'
        ? setErrors({ name: t('suppliers.form.duplicate') })
        : setFormError(t('inventory.saveError')),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const next: Record<string, string> = {}
    if (!v.name.trim()) next.name = t('suppliers.form.nameRequired')
    if (clean(v.phone) && !PHONE.test(v.phone.trim())) next.phone = t('suppliers.form.invalidPhone')
    if (clean(v.whatsapp) && !PHONE.test(v.whatsapp.trim()))
      next.whatsapp = t('suppliers.form.invalidPhone')
    if (clean(v.email) && !EMAIL.test(v.email.trim())) next.email = t('suppliers.form.invalidEmail')
    if (clean(v.website) && !URL_RE.test(v.website.trim()))
      next.website = t('suppliers.form.invalidUrl')
    if (clean(v.app_url) && !URL_RE.test(v.app_url.trim()))
      next.app_url = t('suppliers.form.invalidUrl')
    setErrors(next)
    if (Object.keys(next).length) return setFormError(t('suppliers.form.invalid'))
    save.mutate({
      name: v.name.trim().replace(/\s+/g, ' '),
      contact_name: clean(v.contact_name),
      phone: clean(v.phone),
      whatsapp: clean(v.whatsapp),
      email: clean(v.email),
      website: clean(v.website),
      app_url: clean(v.app_url),
      delivery_days: days.toSorted((a, b) => a - b),
      delivery_notes: clean(v.delivery_notes),
      min_order_note: clean(v.min_order_note),
      notes: clean(v.notes),
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to={supplier ? `/suppliers/${supplier.id}` : '/suppliers'}
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold tracking-[-0.02em]">
          {supplier ? t('suppliers.edit') : t('suppliers.new')}
        </h1>
      </header>
      {formError && <Alert tone="danger">{formError}</Alert>}

      <Field label={t('suppliers.form.name')} error={errors.name}>
        <Input
          value={v.name}
          maxLength={80}
          autoFocus={!supplier}
          placeholder={t('suppliers.form.namePlaceholder')}
          onChange={set('name')}
        />
      </Field>
      <Field label={t('suppliers.form.contactName')} optionalLabel={t('app.optional')}>
        <Input value={v.contact_name} maxLength={80} onChange={set('contact_name')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('suppliers.form.phone')} error={errors.phone}>
          <Input
            type="tel"
            inputMode="tel"
            value={v.phone}
            maxLength={30}
            onChange={set('phone')}
          />
        </Field>
        <Field label={t('suppliers.form.whatsapp')} error={errors.whatsapp}>
          <Input
            type="tel"
            inputMode="tel"
            value={v.whatsapp}
            maxLength={30}
            placeholder="+34 …"
            onChange={set('whatsapp')}
          />
        </Field>
      </div>
      <p className="-mt-3 text-sm text-muted">{t('suppliers.phoneHint')}</p>
      <Field
        label={t('suppliers.form.email')}
        error={errors.email}
        optionalLabel={t('app.optional')}
      >
        <Input
          type="email"
          inputMode="email"
          autoCapitalize="none"
          value={v.email}
          maxLength={254}
          onChange={set('email')}
        />
      </Field>
      <Field
        label={t('suppliers.form.appUrl')}
        error={errors.app_url}
        hint={t('suppliers.form.urlHint')}
      >
        <Input
          type="url"
          inputMode="url"
          autoCapitalize="none"
          value={v.app_url}
          maxLength={300}
          placeholder="https://"
          onChange={set('app_url')}
        />
      </Field>
      <Field
        label={t('suppliers.form.website')}
        error={errors.website}
        optionalLabel={t('app.optional')}
      >
        <Input
          type="url"
          inputMode="url"
          autoCapitalize="none"
          value={v.website}
          maxLength={300}
          placeholder="https://"
          onChange={set('website')}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('suppliers.form.deliveryDays')}</legend>
        <div className="grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => {
            const on = days.includes(d)
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => setDays((cur) => (on ? cur.filter((x) => x !== d) : [...cur, d]))}
                className={cn(
                  'flex h-12 items-center justify-center rounded-md border text-sm font-semibold capitalize',
                  on
                    ? 'border-primary bg-primary-soft text-primary-soft-fg ring-1 ring-primary'
                    : 'border-border-strong bg-surface text-fg',
                )}
              >
                {t(`weekdays.d${d as 1 | 2 | 3 | 4 | 5 | 6 | 7}`)}
              </button>
            )
          })}
        </div>
      </fieldset>
      <Field label={t('suppliers.form.deliveryNotes')} optionalLabel={t('app.optional')}>
        <Input
          value={v.delivery_notes}
          maxLength={300}
          placeholder={t('suppliers.form.deliveryNotesPlaceholder')}
          onChange={set('delivery_notes')}
        />
      </Field>
      <Field label={t('suppliers.form.minOrder')} optionalLabel={t('app.optional')}>
        <Input
          value={v.min_order_note}
          maxLength={200}
          placeholder={t('suppliers.form.minOrderPlaceholder')}
          onChange={set('min_order_note')}
        />
      </Field>
      <Field label={t('suppliers.form.notes')} optionalLabel={t('app.optional')}>
        <Textarea value={v.notes} maxLength={1000} onChange={set('notes')} />
      </Field>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-20 -mx-4 bg-gradient-to-t from-bg via-bg to-bg/0 px-4 pt-4 pb-1 sm:-mx-6 sm:px-6 lg:bottom-0 lg:-mx-10 lg:px-10">
        <Button type="submit" size="lg" block loading={save.isPending}>
          {t('suppliers.form.save')}
        </Button>
      </div>
    </form>
  )
}
