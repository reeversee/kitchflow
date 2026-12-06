import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl bg-surface shadow-xs', className)} {...rest} />
}

/** A titled group of rows (settings-style). Rows separate with hairlines, not nested cards. */
export function Section({
  title,
  description,
  children,
  className,
  actions,
}: {
  title?: string
  description?: string
  children: React.ReactNode
  className?: string
  actions?: React.ReactNode
}) {
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      {(title || actions) && (
        <div className="flex items-end justify-between gap-3 px-1">
          <div className="flex flex-col gap-0.5">
            {title && <h2 className="text-base font-semibold text-fg">{title}</h2>}
            {description && <p className="text-sm text-pretty text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <Card className="divide-y divide-border overflow-hidden">{children}</Card>
    </section>
  )
}
