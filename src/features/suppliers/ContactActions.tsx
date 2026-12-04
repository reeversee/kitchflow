import { useTranslation } from 'react-i18next'
import { AppWindow, Globe, Mail, MessageCircle, Phone } from 'lucide-react'
import { cn } from '@/lib/cn'
import { telLink, whatsappNumber } from '@/features/purchasing/format'
import type { Supplier } from './api'

const btn =
  'flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-surface px-2 text-xs font-semibold text-fg shadow-xs active:bg-sunken'

/** Big, thumb-sized contact shortcuts. Only real channels are shown. */
export function ContactActions({
  supplier,
  className,
}: {
  supplier: Supplier
  className?: string
}) {
  const { t } = useTranslation()
  const wa = whatsappNumber(supplier.whatsapp ?? supplier.phone)
  const items = [
    supplier.phone && { href: telLink(supplier.phone), icon: Phone, label: t('suppliers.call') },
    wa && {
      href: `https://wa.me/${wa}`,
      icon: MessageCircle,
      label: t('suppliers.whatsapp'),
      external: true,
    },
    supplier.email && { href: `mailto:${supplier.email}`, icon: Mail, label: t('suppliers.email') },
    supplier.app_url && {
      href: supplier.app_url,
      icon: AppWindow,
      label: t('suppliers.app'),
      external: true,
    },
    supplier.website && {
      href: supplier.website,
      icon: Globe,
      label: t('suppliers.web'),
      external: true,
    },
  ].filter(Boolean) as { href: string; icon: typeof Phone; label: string; external?: boolean }[]
  if (items.length === 0) return null
  return (
    <div className={cn('grid grid-cols-3 gap-2', className)}>
      {items.map(({ href, icon: Icon, label, external }) => (
        <a
          key={label}
          href={href}
          className={btn}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          <Icon className="size-5 text-accent" aria-hidden />
          <span className="text-center leading-tight">{label}</span>
        </a>
      ))}
    </div>
  )
}
