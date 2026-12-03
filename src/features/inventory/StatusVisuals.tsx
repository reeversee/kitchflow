import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'
import type { StockStatus } from './types'

const FILLED: Record<StockStatus, number> = { ok: 3, low: 1, out: 0, unknown: 0 }

const TONE: Record<StockStatus, { box: string; bar: string; empty: string }> = {
  ok: {
    box: 'bg-success-soft text-success border-transparent',
    bar: 'bg-success',
    empty: 'bg-success/25',
  },
  low: {
    box: 'bg-warning-soft text-warning border-transparent',
    bar: 'bg-warning',
    empty: 'bg-warning/25',
  },
  out: {
    box: 'bg-danger-soft text-danger border-transparent',
    bar: 'bg-danger',
    empty: 'border border-danger/60',
  },
  unknown: {
    box: 'bg-surface-2 text-muted border-border',
    bar: 'bg-muted',
    empty: 'border border-dashed border-muted/70',
  },
}

/**
 * Three-bar level gauge — KitchFlow's stock signature. Shape (how many bars are filled) carries the
 * state together with the label, so it never relies on colour alone.
 */
export function LevelGauge({ status, className }: { status: StockStatus; className?: string }) {
  const tone = TONE[status]
  return (
    <span aria-hidden className={cn('inline-flex h-3.5 items-end gap-[3px]', className)}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            'w-[5px] rounded-[2px] transition-colors duration-200',
            i === 0 ? 'h-1.5' : i === 1 ? 'h-2.5' : 'h-3.5',
            i < FILLED[status] ? tone.bar : tone.empty,
          )}
        />
      ))}
    </span>
  )
}

export function StatusBadge({ status, className }: { status: StockStatus; className?: string }) {
  const { t } = useTranslation()
  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-2 rounded-full border px-2.5 text-xs font-semibold whitespace-nowrap',
        TONE[status].box,
        className,
      )}
    >
      <LevelGauge status={status} />
      {t(`inventory.status.${status}`)}
    </span>
  )
}

interface StatusPillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  status: StockStatus
}

/** One-tap control for quick-mode products (≥44px tall, fixed width so lists align). */
export const StatusPill = forwardRef<HTMLButtonElement, StatusPillProps>(function StatusPill(
  { status, className, ...rest },
  ref,
) {
  const { t } = useTranslation()
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex h-11 w-[8.75rem] shrink-0 items-center gap-2.5 rounded-full border px-3.5 text-[0.8125rem] font-semibold',
        'transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
        TONE[status].box,
        className,
      )}
      {...rest}
    >
      <LevelGauge status={status} />
      <span className="truncate">{t(`inventory.status.${status}`)}</span>
    </button>
  )
})
