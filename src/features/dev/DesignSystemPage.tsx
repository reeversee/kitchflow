import { useState, type ReactNode } from 'react'
import {
  Bell,
  Boxes,
  CalendarClock,
  ClipboardCheck,
  Inbox,
  ShoppingCart,
  SprayCan,
  Thermometer,
  Trash2,
  Wheat,
} from 'lucide-react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  IconButton,
  Input,
  Isotype,
  ListRow,
  ListSkeleton,
  ModuleIcon,
  ProgressBar,
  ProgressRing,
  QuantityInput,
  SearchInput,
  SegmentedControl,
  Select,
  Switch,
  Wordmark,
  type ModuleTone,
  type Tone,
} from '@/components/ui'
import { readThemePreference, setThemePreference, type ThemePreference } from '@/lib/theme'

/*
 * Internal design-system reference (Soft Flow). Only routed in development builds
 * (`import.meta.env.DEV`), never shipped: labels are developer-facing English on purpose,
 * no restaurant data, no network calls.
 */

const COLORS = [
  'bg',
  'surface',
  'surface-2',
  'sunken',
  'raised',
  'border',
  'border-strong',
  'fg',
  'muted',
  'subtle',
  'primary',
  'primary-hover',
  'primary-soft',
  'primary-soft-fg',
  'brand-accent',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-soft',
  'info',
  'info-soft',
] as const

// Tailwind's inline theme does not emit --color-* at runtime: read the source --kf-* variables.
const KF_NAME: Partial<Record<(typeof COLORS)[number], string>> = {
  fg: 'text',
  muted: 'text-muted',
  subtle: 'text-subtle',
}

const TONES: ModuleTone[] = [
  'pink',
  'blue',
  'peach',
  'green',
  'teal',
  'coral',
  'lavender',
  'terracotta',
  'amber',
  'neutral',
]
const TONE_ICONS = [
  Boxes,
  ShoppingCart,
  ClipboardCheck,
  ClipboardCheck,
  SprayCan,
  CalendarClock,
  Thermometer,
  Trash2,
  Wheat,
  Inbox,
]

const TYPE = [
  ['4xl', 'text-4xl font-bold tracking-[-0.025em]', 'Page title · desktop'],
  ['3xl', 'text-3xl font-bold tracking-[-0.025em]', 'Page title · phone'],
  ['2xl', 'text-2xl font-semibold', 'Section title'],
  ['xl', 'text-xl font-semibold', 'Sheet title'],
  ['lg', 'text-lg font-semibold', 'Component title'],
  ['base', 'text-base', 'Body text, inputs (≥ 16 px)'],
  ['sm', 'text-sm text-muted', 'Secondary text'],
  ['xs', 'text-xs text-muted', 'Meta, captions'],
  ['2xs', 'text-2xs font-semibold', 'Badges, labels'],
] as const

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="px-1 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export function DesignSystemPage() {
  const [theme, setTheme] = useState<ThemePreference>(readThemePreference)
  const [segment, setSegment] = useState<'a' | 'b' | 'c'>('a')
  const [chip, setChip] = useState(0)
  const [on, setOn] = useState(true)
  const [qty, setQty] = useState('2,5')
  const [query, setQuery] = useState('')

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-10 px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-16 sm:px-6">
      <header className="flex flex-col gap-4">
        <Wordmark />
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">Soft Flow</h1>
        <p className="text-muted">
          Internal reference of KitchFlow tokens and components. Development builds only.
        </p>
        <SegmentedControl
          label="Theme"
          value={theme}
          onChange={(v) => {
            setTheme(v)
            setThemePreference(v)
          }}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </header>

      <Block title="Brand">
        <Card className="flex flex-wrap items-center gap-6 p-5">
          <Isotype className="size-14" />
          <Isotype className="size-10" />
          <Wordmark />
          <img
            src="/assets/brand/logo-horizontal-light.svg"
            alt=""
            className="h-9 rounded-md bg-white p-1"
          />
          <img
            src="/assets/brand/logo-horizontal-dark.svg"
            alt=""
            className="h-9 rounded-md bg-[#141416] p-1"
          />
          <img
            src="/assets/brand/logo-horizontal-mono.svg"
            alt=""
            className="h-9 rounded-md bg-white p-1"
          />
        </Card>
      </Block>

      <Block title="Colour tokens">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {COLORS.map((c) => (
            <li key={c} className="flex items-center gap-3 rounded-lg bg-surface p-2 shadow-xs">
              <span
                className="size-10 shrink-0 rounded-md ring-1 ring-border ring-inset"
                style={{ background: `var(--kf-${KF_NAME[c] ?? c})` }}
              />
              <code className="truncate text-xs">{c}</code>
            </li>
          ))}
        </ul>
      </Block>

      <Block title="Module tints (identity, never state)">
        <div className="flex flex-wrap gap-3">
          {TONES.map((tone, i) => (
            <div key={tone} className="flex w-20 flex-col items-center gap-1.5">
              <ModuleIcon icon={TONE_ICONS[i]!} tone={tone} size="lg" />
              <code className="text-2xs text-muted">{tone}</code>
            </div>
          ))}
        </div>
      </Block>

      <Block title="Typography · Inter">
        <Card className="flex flex-col divide-y divide-border">
          {TYPE.map(([name, cls, use]) => (
            <div key={name} className="flex items-baseline justify-between gap-4 px-4 py-3">
              <span className={cls}>Mise en place</span>
              <span className="shrink-0 text-right text-xs text-muted">
                <code>{name}</code> · {use}
              </span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4 px-4 py-3">
            <span className="text-2xl font-semibold tabular-nums">12,50 kg · 4 °C</span>
            <span className="text-xs text-muted">tabular-nums</span>
          </div>
        </Card>
      </Block>

      <Block title="Buttons">
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="soft">Soft</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button loading>Loading</Button>
          <Button disabled>Disabled</Button>
          <IconButton label="Notifications" icon={<Bell className="size-5" />} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </div>
      </Block>

      <Block title="Form controls">
        <Card className="flex flex-col gap-4 p-4">
          <SearchInput label="Search" value={query} onChange={setQuery} placeholder="Search" />
          <Field label="Text field" hint="Inputs are 16 px so iOS never zooms.">
            <Input placeholder="e.g. Nata para cocinar" />
          </Field>
          <Field label="Select">
            <Select defaultValue="kg">
              <option value="kg">Kilogram (kg)</option>
              <option value="l">Litre (l)</option>
            </Select>
          </Field>
          <QuantityInput
            value={qty}
            onChange={setQty}
            unitLabel="kg"
            aria-label="Quantity"
            decreaseLabel="Less"
            increaseLabel="More"
          />
          <Switch
            label="Switch"
            description="States are never told by colour alone."
            checked={on}
            onChange={setOn}
          />
          <SegmentedControl
            label="Segmented control"
            value={segment}
            onChange={setSegment}
            options={[
              { value: 'a', label: 'Today' },
              { value: 'b', label: 'Week' },
              { value: 'c', label: 'Month' },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {['All', 'Low stock', 'Out of stock', 'Unchecked'].map((label, i) => (
              <Chip key={label} selected={chip === i} onClick={() => setChip(i)}>
                {label}
              </Chip>
            ))}
          </div>
        </Card>
      </Block>

      <Block title="Status">
        <div className="flex flex-wrap gap-2">
          {(['neutral', 'primary', 'success', 'warning', 'danger', 'info'] as Tone[]).map((t) => (
            <Badge key={t} tone={t}>
              {t}
            </Badge>
          ))}
        </div>
        <Alert tone="info">Info: neutral guidance.</Alert>
        <Alert tone="success">Success: saved on the server.</Alert>
        <Alert tone="warning">Warning: pending, check soon.</Alert>
        <Alert tone="danger">Danger: out of range, act now.</Alert>
      </Block>

      <Block title="Progress">
        <Card className="flex items-center gap-5 p-4">
          <ProgressRing value={3} max={5} label="3 of 5 done" size={60}>
            <span className="text-sm font-semibold tabular-nums">60%</span>
          </ProgressRing>
          <div className="flex flex-1 flex-col gap-3">
            <ProgressBar value={1} max={4} label="1 of 4" />
            <ProgressBar value={4} max={4} label="4 of 4" tone="success" />
            <ProgressBar value={2} max={4} label="2 of 4 late" tone="danger" />
          </div>
        </Card>
      </Block>

      <Block title="Lists">
        <ul className="divide-y divide-border overflow-hidden rounded-xl bg-surface shadow-xs">
          <li>
            <ListRow
              to="/dev/design"
              leading={<ModuleIcon icon={Boxes} tone="pink" />}
              title="Inventario"
              detail="2 low · 1 out"
              detailTone="danger"
            />
          </li>
          <li>
            <ListRow
              to="/dev/design"
              leading={<ModuleIcon icon={ClipboardCheck} tone="green" />}
              title="Checklists"
              detail="Pending: 1"
            />
          </li>
          <li>
            <ListRow
              leading={<ModuleIcon icon={Thermometer} tone="lavender" />}
              title="Static row"
              detail="No navigation, no chevron"
            />
          </li>
        </ul>
      </Block>

      <Block title="Empty and loading">
        <Card>
          <EmptyState
            icon={<Inbox />}
            title="Nothing here yet"
            body="Say what will appear and how to add it."
          />
        </Card>
        <ListSkeleton rows={2} />
      </Block>
    </main>
  )
}
