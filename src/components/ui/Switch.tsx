import { useId } from 'react'
import { cn } from '@/lib/cn'

interface SwitchProps {
  label: string
  description?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

export function Switch({ label, description, checked, onChange, disabled }: SwitchProps) {
  const id = useId()
  const labelId = `${id}-label`
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="flex flex-col">
        <span id={labelId} className="text-[0.9375rem] font-medium text-fg">
          {label}
        </span>
        {description && <span className="text-sm text-muted">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        // 44 × 56 touch area around the 28 × 48 track.
        className="-mr-1 inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span
          className={cn(
            'relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200',
            checked ? 'bg-primary' : 'bg-border-strong',
          )}
        >
          <span
            className={cn(
              'inline-block size-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[var(--ease-out-expo)]',
              checked ? 'translate-x-6' : 'translate-x-1',
            )}
          />
        </span>
      </button>
    </div>
  )
}
