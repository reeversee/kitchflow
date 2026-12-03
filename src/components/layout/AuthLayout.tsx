import type { ReactNode } from 'react'
import { Wordmark } from '@/components/ui'

/** Calm single-column frame for sign-in, join and recovery. No marketing hero. */
export function AuthLayout({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg pt-safe pb-safe">
      <header className="flex h-16 items-center px-5 sm:px-8">
        <Wordmark />
      </header>
      <main className="flex flex-1 items-start justify-center px-5 pt-4 pb-10 sm:items-center sm:pt-0">
        <div className="w-full max-w-sm">{children}</div>
      </main>
      {footer && <footer className="px-5 pb-6 text-center text-sm text-muted">{footer}</footer>}
    </div>
  )
}
