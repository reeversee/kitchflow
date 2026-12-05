import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Spinner } from './Spinner'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
type Size = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  block?: boolean
}

const variants: Record<Variant, string> = {
  primary:
    'bg-primary text-primary-fg shadow-xs hover:bg-primary-hover active:bg-primary-active disabled:bg-primary/45',
  secondary:
    'bg-surface text-fg border border-border-strong shadow-xs hover:bg-surface-2 active:bg-sunken disabled:text-subtle',
  ghost: 'text-fg hover:bg-surface-2 active:bg-sunken disabled:text-subtle',
  soft: 'bg-primary-soft text-primary-soft-fg hover:brightness-[0.97] active:brightness-95 disabled:opacity-50',
  danger:
    'bg-surface text-danger border border-border-strong hover:bg-danger-soft active:brightness-95 disabled:opacity-50',
}

// Touch-first: md and lg meet the 44–48px target; sm is for dense desktop toolbars only.
const sizes: Record<Size, string> = {
  // 44 px on touch screens (house rule); compact only with a mouse on wide screens.
  sm: 'h-11 lg:h-9 px-3 text-sm gap-1.5 rounded-md',
  md: 'h-11 px-4 text-[0.9375rem] gap-2 rounded-md',
  lg: 'h-12 px-5 text-base gap-2 rounded-lg',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    icon,
    block,
    className,
    children,
    disabled,
    type,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap select-none',
        'transition-[background-color,color,box-shadow,filter] duration-150 disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  )
})
