import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean
  count?: number
  icon?: ReactNode
}

/** Filter toggle. aria-pressed conveys state to assistive tech; colour is not the only cue. */
export function Chip({ selected, count, icon, className, children, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors duration-150',
        selected
          ? 'border-fg bg-fg text-bg'
          : 'border-border-strong bg-surface text-fg hover:bg-surface-2',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className={cn('tabular-nums', selected ? 'text-bg/70' : 'text-muted')}>{count}</span>
      )}
    </button>
  )
}
