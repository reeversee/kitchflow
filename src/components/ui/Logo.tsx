import { cn } from '@/lib/cn'

/** KitchFlow isotype: K monogram whose lower leg is a flow curve. */
export function Isotype({
  className,
  title = 'KitchFlow',
}: {
  className?: string
  title?: string
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn('shrink-0', className)}
      // Without a title it is decoration next to the written name: hidden from screen readers.
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      <rect width="64" height="64" rx="16" fill="var(--kf-brand)" />
      <g fill="none" stroke="#fff" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15.5v33" />
        <path d="M43 15.5 27 32" />
        <path d="M27 32c9 0 10.5 16.5 19.5 16.5" />
      </g>
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Isotype className="size-8" title="" />
      <span className="text-lg font-bold tracking-[-0.03em] text-fg">
        Kitch<span className="text-accent">Flow</span>
      </span>
    </span>
  )
}
