import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

/**
 * One row of a grouped list (inside `Section`): leading tile, title, optional detail line,
 * optional trailing content, chevron when it navigates. ≥ 56 px tall.
 */
export function ListRow({
  to,
  onClick,
  leading,
  title,
  detail,
  detailTone = 'muted',
  trailing,
  className,
}: {
  to?: string
  onClick?: () => void
  leading?: ReactNode
  title: ReactNode
  detail?: ReactNode
  detailTone?: 'muted' | 'danger' | 'warning' | 'success'
  trailing?: ReactNode
  className?: string
}) {
  const body = (
    <>
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-2.5">
        <span className="truncate text-base font-medium text-fg">{title}</span>
        {detail && (
          <span
            className={cn(
              'text-sm',
              detailTone === 'muted' && 'text-muted',
              detailTone === 'danger' && 'font-medium text-danger',
              detailTone === 'warning' && 'font-medium text-warning',
              detailTone === 'success' && 'font-medium text-success',
            )}
          >
            {detail}
          </span>
        )}
      </span>
      {trailing}
      {(to || onClick) && <ChevronRight className="size-5 shrink-0 text-subtle" aria-hidden />}
    </>
  )
  const cls = cn(
    'flex min-h-14 w-full items-center gap-3.5 px-4 text-left',
    (to || onClick) &&
      'transition-colors duration-150 hover:bg-surface-2 focus-visible:-outline-offset-2 active:bg-sunken',
    className,
  )
  if (to)
    return (
      <Link to={to} className={cls}>
        {body}
      </Link>
    )
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls}>
        {body}
      </button>
    )
  return <div className={cls}>{body}</div>
}
