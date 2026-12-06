import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 pb-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-[-0.025em] text-balance text-fg lg:text-4xl">
          {title}
        </h1>
        {description && <p className="text-[0.9375rem] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  )
}
