import { cn } from '@/lib/cn'

/** KitchFlow isotype ("Soft Flow"): a stem and one unbroken curve — the K drawn as a single flow. */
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
      <rect width="64" height="64" rx="18" fill="var(--kf-brand)" />
      <g
        fill="none"
        stroke="var(--kf-primary-fg)"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21.5 17v30" />
        <path d="M43.5 17C34 24 30 28.5 30 32s4 8 13.5 15" />
      </g>
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Isotype className="size-8" title="" />
      <span className="text-xl font-bold tracking-[-0.035em] text-fg">
        Kitch<span className="text-accent">Flow</span>
      </span>
    </span>
  )
}
