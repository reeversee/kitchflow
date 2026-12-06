import { useId } from 'react'
import { cn } from '@/lib/cn'

interface Option<T extends string> {
  value: T
  label: string
}

interface SegmentedControlProps<T extends string> {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  className?: string
  hideLabel?: boolean
}

/** Radio group styled as a segmented control. Arrow keys work natively. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  hideLabel,
}: SegmentedControlProps<T>) {
  const name = useId()
  return (
    <fieldset className={cn('flex flex-col gap-1.5', className)}>
      <legend className={cn('mb-1.5 text-sm font-medium text-fg', hideLabel && 'sr-only')}>
        {label}
      </legend>
      <div className="flex rounded-[0.875rem] bg-surface-2 p-1">
        {options.map((opt) => (
          <label
            key={opt.value}
            className={cn(
              'relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[0.625rem] px-2 text-center text-sm leading-tight font-medium text-balance transition-[background-color,color,box-shadow] duration-200',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring',
              // Selected: raised surface with an edge (visible in dark too) and heavier text, so
              // the state never rests on a subtle background shade alone.
              value === opt.value
                ? 'bg-raised font-semibold text-fg shadow-sm ring-1 ring-border'
                : 'text-muted hover:text-fg',
            )}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={value === opt.value}
              onChange={() => onChange(opt.value)}
              className="sr-only"
            />
            {opt.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
