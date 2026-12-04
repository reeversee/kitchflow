import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  Boxes,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Settings,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react'
import { EmptyState, Section, Skeleton } from '@/components/ui'
import { isStandalone } from '@/components/system/InstallHelp'
import { useProducts } from '@/features/inventory/hooks'
import { LevelGauge, StatusBadge } from '@/features/inventory/StatusVisuals'
import { STATUS_PRIORITY } from '@/features/inventory/stock'
import { IncidentsSummary } from '@/features/incidents/IncidentsSummary'
import { TodayTasks } from '@/features/operations/TodayTasks'
import { TodayShift } from '@/features/schedules/TodayShift'
import { useOrders, useRequirements } from '@/features/purchasing/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { formatLongDate, hourInZone } from '@/lib/format'

function greetingKey(hour: number) {
  if (hour < 13) return 'dashboard.greetingMorning' as const
  if (hour < 20) return 'dashboard.greetingAfternoon' as const
  return 'dashboard.greetingEvening' as const
}

function StepRow({
  to,
  icon,
  title,
  body,
}: {
  to: string
  icon: React.ReactNode
  title: string
  body: string
}) {
  return (
    <Link
      to={to}
      className="flex min-h-16 items-center gap-3.5 px-4 py-3 transition-colors hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-fg [&>svg]:size-[1.125rem]">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-fg">{title}</span>
        <span className="text-sm text-muted">{body}</span>
      </span>
      <ChevronRight className="size-5 text-subtle" aria-hidden />
    </Link>
  )
}

/** Stock attention block: real counts only; every number is a link to the filtered list. */
function StockAttention() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const products = useProducts()

  if (products.isLoading) return <Skeleton className="h-36 w-full rounded-lg" />
  const all = products.data ?? []
  if (products.isError) return null

  if (all.length === 0) {
    return (
      <Section title={t('dashboard.attentionTitle')}>
        <EmptyState
          icon={<Sparkles />}
          title={t('dashboard.nothingYetTitle')}
          body={t('dashboard.nothingYetBody')}
          action={
            can('inventory.manageProducts') && (
              <Link
                to="/inventory/new"
                className="inline-flex h-11 items-center rounded-md bg-primary px-4 font-semibold text-primary-fg"
              >
                {t('inventory.newProduct')}
              </Link>
            )
          }
        />
      </Section>
    )
  }

  const out = all.filter((p) => p.status === 'out')
  const low = all.filter((p) => p.status === 'low')
  const unknown = all.filter((p) => p.status === 'unknown')
  const urgent = [...out, ...low]
    .toSorted((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status])
    .slice(0, 6)
  const tiles = [
    { status: 'out' as const, label: t('dashboard.stockOut'), count: out.length },
    { status: 'low' as const, label: t('dashboard.stockLow'), count: low.length },
    { status: 'unknown' as const, label: t('dashboard.stockUnknown'), count: unknown.length },
  ]

  return (
    <Section
      title={t('dashboard.attentionTitle')}
      actions={
        <Link
          to="/inventory/review"
          className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent"
        >
          <ClipboardCheck className="size-4" aria-hidden />
          {t('dashboard.reviewStock')}
        </Link>
      }
    >
      <div className="grid grid-cols-3 divide-x divide-border">
        {tiles.map((tile) => (
          <Link
            key={tile.status}
            to={`/inventory?status=${tile.status}`}
            className="flex min-h-20 flex-col justify-center gap-1 px-3 py-3 transition-colors hover:bg-surface-2"
          >
            <span className="flex items-center gap-1.5 text-2xl font-bold tracking-[-0.02em] tabular-nums">
              {tile.count}
              <LevelGauge status={tile.status} />
            </span>
            <span className="text-xs leading-tight font-medium text-muted">{tile.label}</span>
          </Link>
        ))}
      </div>
      {urgent.length === 0 ? (
        <div className="flex items-center gap-3 px-4 py-3.5">
          <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
          <div className="flex flex-col">
            <span className="font-semibold">{t('dashboard.stockAllGood')}</span>
            <span className="text-sm text-muted">{t('dashboard.stockAllGoodBody')}</span>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {urgent.map((p) => (
            <li key={p.id}>
              <Link
                to={`/inventory/p/${p.id}`}
                className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                <StatusBadge status={p.status} />
              </Link>
            </li>
          ))}
          {out.length + low.length > urgent.length && (
            <li>
              <Link
                to="/inventory?status=out"
                className="flex min-h-12 items-center justify-center text-sm font-semibold text-accent"
              >
                {t('dashboard.seeAll')}
              </Link>
            </li>
          )}
        </ul>
      )}
    </Section>
  )
}

/** One tappable line: what is waiting to be ordered and what is waiting to arrive. */
function PurchasingSummary() {
  const { t } = useTranslation()
  const requirements = useRequirements()
  const orders = useOrders()
  if (requirements.isLoading || orders.isLoading || requirements.isError || orders.isError)
    return null
  const toOrder = requirements.data?.length ?? 0
  const toReceive = (orders.data ?? []).filter(
    (o) => o.status === 'placed' || o.status === 'partially_received',
  ).length
  return (
    <Link
      to={toOrder === 0 && toReceive > 0 ? '/purchasing?tab=orders' : '/purchasing'}
      className="-mt-4 flex min-h-16 items-center gap-3.5 rounded-lg border border-border bg-surface px-4 py-3 shadow-xs hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-fg">
        <ShoppingCart className="size-[1.125rem]" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{t('dashboard.shoppingList')}</span>
        <span className="text-sm text-muted">
          {toOrder > 0
            ? t('dashboard.shoppingListCount', { count: toOrder })
            : t('dashboard.nothingToOrder')}
          {toReceive > 0 ? ` · ${t('dashboard.ordersPending', { count: toReceive })}` : ''}
        </span>
      </span>
      <ChevronRight className="size-5 text-subtle" aria-hidden />
    </Link>
  )
}

/** Answers "what needs attention right now?" with real data only — never invented metrics. */
export function DashboardPage() {
  const { t } = useTranslation()
  const membership = useActiveMembership()
  const { context, can, moduleEnabled } = useRestaurant()
  const [now] = useState(() => new Date())
  const name = context?.profile?.display_name?.split(' ')[0] ?? ''
  const inventoryOn = moduleEnabled('inventory')
  const products = useProducts()
  const hasProducts = (products.data?.length ?? 0) > 0

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <p className="text-sm font-medium text-muted first-letter:uppercase">
          <time dateTime={now.toISOString()}>{formatLongDate(now, membership.timezone)}</time>
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-fg">
          {t(greetingKey(hourInZone(now, membership.timezone)), { name })}
        </h1>
      </header>

      {inventoryOn ? (
        <StockAttention />
      ) : (
        <Section title={t('dashboard.attentionTitle')}>
          <EmptyState
            icon={<Sparkles />}
            title={t('dashboard.nothingYetTitle')}
            body={t('dashboard.nothingYetBody')}
          />
        </Section>
      )}

      {moduleEnabled('purchasing') && <PurchasingSummary />}

      {moduleEnabled('schedules') && <TodayShift />}

      <TodayTasks />

      {moduleEnabled('incidents') && <IncidentsSummary />}

      {(can('team.invite') || can('restaurant.configure') || !isStandalone()) && (
        <Section title={t('dashboard.nextSteps')}>
          {inventoryOn && !hasProducts && can('inventory.manageProducts') && (
            <StepRow
              to="/inventory/new"
              icon={<Boxes />}
              title={t('dashboard.stepProducts')}
              body={t('dashboard.stepProductsBody')}
            />
          )}
          {can('team.invite') && (
            <StepRow
              to="/team/invitations"
              icon={<Users />}
              title={t('dashboard.stepInvite')}
              body={t('dashboard.stepInviteBody')}
            />
          )}
          {can('restaurant.configure') && (
            <StepRow
              to="/settings"
              icon={<Settings />}
              title={t('dashboard.stepSettings')}
              body={t('dashboard.stepSettingsBody')}
            />
          )}
          {!isStandalone() && (
            <StepRow
              to="/profile#install"
              icon={<Smartphone />}
              title={t('dashboard.stepInstall')}
              body={t('dashboard.stepInstallBody')}
            />
          )}
        </Section>
      )}
    </div>
  )
}
