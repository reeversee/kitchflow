import { Isotype } from '@/components/ui'

/** Matches the HTML boot screen in index.html so there is no flash between them. */
export function FullPageLoader({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-bg"
      role="status"
      aria-live="polite"
    >
      <Isotype className="size-12 animate-pulse" title="" />
      <span className="sr-only">{label}</span>
    </div>
  )
}
