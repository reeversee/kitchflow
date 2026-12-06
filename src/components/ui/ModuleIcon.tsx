import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Module identity tints. They identify a module; they never mean a state (ok, late, danger). */
export type ModuleTone =
  | 'pink'
  | 'blue'
  | 'peach'
  | 'green'
  | 'teal'
  | 'coral'
  | 'lavender'
  | 'terracotta'
  | 'amber'
  | 'neutral'

const tones: Record<ModuleTone, string> = {
  pink: 'bg-tone-pink text-tone-pink-fg',
  blue: 'bg-tone-blue text-tone-blue-fg',
  peach: 'bg-tone-peach text-tone-peach-fg',
  green: 'bg-tone-green text-tone-green-fg',
  teal: 'bg-tone-teal text-tone-teal-fg',
  coral: 'bg-tone-coral text-tone-coral-fg',
  lavender: 'bg-tone-lavender text-tone-lavender-fg',
  terracotta: 'bg-tone-terracotta text-tone-terracotta-fg',
  amber: 'bg-tone-amber text-tone-amber-fg',
  neutral: 'bg-surface-2 text-muted',
}

const sizes = {
  xs: 'size-7 rounded-[0.5rem] [&_svg]:size-4',
  sm: 'size-8 rounded-[0.625rem] [&_svg]:size-[1.125rem]',
  md: 'size-10 rounded-[0.75rem] [&_svg]:size-5',
  lg: 'size-12 rounded-[0.875rem] [&_svg]:size-6',
  xl: 'size-14 rounded-2xl [&_svg]:size-7',
} as const

/** A module's icon on its soft tint: the recurring identifier in lists, headers and navigation. */
export function ModuleIcon({
  icon: Icon,
  tone,
  size = 'md',
  className,
}: {
  icon: LucideIcon
  tone: ModuleTone
  size?: keyof typeof sizes
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        tones[tone],
        sizes[size],
        className,
      )}
      aria-hidden
    >
      <Icon strokeWidth={2} />
    </span>
  )
}
