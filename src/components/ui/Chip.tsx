import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check } from 'lucide-react'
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
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm whitespace-nowrap transition-colors duration-150',
        // Selected: brand tint + check mark + heavier label (never colour alone).
        selected
          ? 'bg-primary-soft font-semibold text-primary-soft-fg'
          : 'bg-surface font-medium text-fg shadow-xs hover:bg-surface-2',
        className,
      )}
      {...rest}
    >
      {selected ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : icon}
      {children}
      {count !== undefined && (
        <span className={cn('tabular-nums', selected ? 'text-primary-soft-fg' : 'text-muted')}>
          {count}
        </span>
      )}
    </button>
  )
}
