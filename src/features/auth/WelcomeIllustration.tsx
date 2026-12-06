import { Boxes, ClipboardCheck, ShoppingCart, Thermometer } from 'lucide-react'
import { ModuleIcon, type ModuleTone } from '@/components/ui/ModuleIcon'

// The kitchen's day as one line: stock → orders → tasks → temperatures. Positions in % of the
// 360 × 200 frame, on the curve below. Drawn with tokens, so it follows light and dark.
const STOPS: { icon: typeof Boxes; tone: ModuleTone; x: number; y: number }[] = [
  { icon: Boxes, tone: 'pink', x: 12, y: 66 },
  { icon: ShoppingCart, tone: 'blue', x: 38, y: 37 },
  { icon: ClipboardCheck, tone: 'green', x: 63, y: 58 },
  { icon: Thermometer, tone: 'lavender', x: 88, y: 28 },
]

const FLOW = 'M-8 150C40 150 86 70 137 74s96 52 142 40 66-60 95-66'

/** Decorative: the text next to it says the same thing. */
export function WelcomeIllustration() {
  return (
    <div className="relative aspect-[9/5] w-full" aria-hidden>
      <svg viewBox="0 0 360 200" className="absolute inset-0 size-full overflow-visible">
        <path
          d={FLOW}
          fill="none"
          stroke="var(--kf-primary-soft)"
          strokeWidth="22"
          strokeLinecap="round"
        />
        <path
          d={FLOW}
          fill="none"
          stroke="var(--kf-brand-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="0.5 9"
        />
      </svg>
      {STOPS.map(({ icon, tone, x, y }) => (
        <div
          key={tone}
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-[1.125rem] bg-surface p-1.5 shadow-md"
          style={{ left: `${x}%`, top: `${y}%` }}
        >
          <ModuleIcon icon={icon} tone={tone} size="lg" />
        </div>
      ))}
    </div>
  )
}
