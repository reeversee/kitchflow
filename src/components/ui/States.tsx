import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export function EmptyState({
  icon,
  title,
  body,
  action,
  className,
  titleAs: Title = 'p',
}: {
  titleAs?: 'p' | 'h1' | 'h2'
  icon?: ReactNode
  title: string
  body?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-6 py-10 text-center', className)}>
      {icon && (
        <div className="mb-1 flex size-14 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-fg [&>svg]:size-7">
          {icon}
        </div>
      )}
      <div className="flex max-w-sm flex-col gap-1">
        <Title className="text-base font-semibold text-balance text-fg">{title}</Title>
        {body && <p className="text-sm text-pretty text-muted">{body}</p>}
      </div>
      {action}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-sunken', className)} aria-hidden />
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs"
      aria-busy="true"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="size-10 rounded-[0.75rem]" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  )
}
