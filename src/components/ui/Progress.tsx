import { cn } from '@/lib/cn'

type ProgressTone = 'primary' | 'success' | 'warning' | 'danger'

const fills: Record<ProgressTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
}
const strokes: Record<ProgressTone, string> = {
  primary: 'stroke-primary',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
}

const ratio = (value: number, max: number) => (max <= 0 ? 0 : Math.min(1, Math.max(0, value / max)))

/**
 * Thin rounded track. The number it stands for is always written next to it by the caller
 * (the bar is a picture of a count, never the only place the count lives).
 */
export function ProgressBar({
  value,
  max,
  label,
  tone = 'primary',
  className,
}: {
  value: number
  max: number
  /** Accessible name, e.g. "Apertura de cocina". */
  label: string
  tone?: ProgressTone
  className?: string
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn('h-1.5 overflow-hidden rounded-full bg-border', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-200 ease-out', fills[tone])}
        style={{ width: `${ratio(value, max) * 100}%` }}
      />
    </div>
  )
}

/** Circular progress for one headline count (the day's tasks). Text sits inside. */
export function ProgressRing({
  value,
  max,
  label,
  size = 64,
  tone = 'primary',
  children,
  className,
}: {
  value: number
  max: number
  label: string
  size?: number
  tone?: ProgressTone
  children?: React.ReactNode
  className?: string
}) {
  const stroke = Math.max(5, Math.round(size / 11))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-border"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - ratio(value, max))}
          className={cn('transition-[stroke-dashoffset] duration-300 ease-out', strokes[tone])}
        />
      </svg>
      {children && (
        <div className="absolute inset-0 flex items-center justify-center">{children}</div>
      )}
    </div>
  )
}
