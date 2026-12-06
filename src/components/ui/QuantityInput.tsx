import { forwardRef, type InputHTMLAttributes } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/cn'

interface QuantityInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'value'
> {
  value: string
  onChange: (value: string) => void
  unitLabel: string
  decreaseLabel: string
  increaseLabel: string
  step?: number
}

function bump(raw: string, delta: number): string {
  const n = Number(raw.replace(',', '.'))
  const base = Number.isFinite(n) ? n : 0
  const next = Math.max(0, Math.round((base + delta) * 1000) / 1000)
  return String(next).replace('.', ',')
}

/** Large stepper + numeric keypad input. Value is kept as typed text; parsing happens on save. */
export const QuantityInput = forwardRef<HTMLInputElement, QuantityInputProps>(
  function QuantityInput(
    { value, onChange, unitLabel, decreaseLabel, increaseLabel, step = 1, className, ...rest },
    ref,
  ) {
    const btn =
      'flex size-14 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg transition-[scale,background-color] duration-150 hover:bg-sunken active:scale-95 disabled:opacity-40'
    return (
      <div className={cn('flex items-center gap-2', className)}>
        <button
          type="button"
          className={btn}
          aria-label={decreaseLabel}
          onClick={() => onChange(bump(value, -step))}
        >
          <Minus className="size-6" aria-hidden />
        </button>
        <div className="relative flex-1">
          <input
            ref={ref}
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="h-14 w-full rounded-lg border border-border-strong bg-surface pr-16 pl-4 text-center text-2xl font-semibold text-fg tabular-nums focus:border-primary focus:ring-4 focus:ring-primary/15 focus:outline-none aria-[invalid=true]:border-danger"
            {...rest}
          />
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-base font-medium text-muted">
            {unitLabel}
          </span>
        </div>
        <button
          type="button"
          className={btn}
          aria-label={increaseLabel}
          onClick={() => onChange(bump(value, step))}
        >
          <Plus className="size-6" aria-hidden />
        </button>
      </div>
    )
  },
)
