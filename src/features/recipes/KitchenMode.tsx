import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Sun, X } from 'lucide-react'
import { IconButton } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { Step } from './api'

export interface KitchenLine {
  key: string
  amount: string
  name: string
  note: string | null
  subrecipeId: string | null
}

/**
 * Full-screen prep view: big type, ingredients and steps to tick off, and the screen kept on
 * (Screen Wake Lock, re-acquired when the tab comes back; silently absent where unsupported).
 */
export function KitchenMode({
  title,
  servings,
  lines,
  steps,
  onClose,
}: {
  title: string
  servings: string
  lines: KitchenLine[]
  steps: Step[]
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [got, setGot] = useState<ReadonlySet<string>>(new Set())
  const [done, setDone] = useState<ReadonlySet<number>>(new Set())
  const [awake, setAwake] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const acquire = async () => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (cancelled) return void lock.release()
        setAwake(true)
        lock.addEventListener('release', () => setAwake(false))
      } catch {
        setAwake(false)
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire()
    }
    void acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release()
    }
  }, [])

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    window.scrollTo(0, 0)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="region"
      aria-label={t('recipes.actions.cook')}
      className="fixed inset-0 z-50 overflow-y-auto bg-bg pt-safe pb-safe"
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 pb-10">
        <header className="sticky top-0 z-10 -mx-4 flex items-center gap-2 border-b border-border bg-bg/95 px-4 py-2 backdrop-blur-md">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold tracking-[-0.02em] text-pretty">{title}</h1>
            <p className="text-sm text-muted">
              {servings}
              {awake && (
                <span className="ml-2 inline-flex items-center gap-1">
                  <Sun className="size-3.5" aria-hidden />
                  {t('recipes.cook.awake')}
                </span>
              )}
            </p>
          </div>
          <IconButton
            ref={closeRef}
            label={t('recipes.cook.exit')}
            icon={<X className="size-6" aria-hidden />}
            onClick={onClose}
          />
        </header>

        {lines.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="cook-ingredients">
            <h2
              id="cook-ingredients"
              className="flex items-baseline justify-between text-lg font-bold"
            >
              {t('recipes.sections.ingredients')}
              <span className="text-sm font-normal text-muted tabular-nums">
                {t('recipes.cook.ingredientsDone', { done: got.size, total: lines.length })}
              </span>
            </h2>
            <ul className="flex flex-col gap-2">
              {lines.map((l) => {
                const checked = got.has(l.key)
                return (
                  <li key={l.key}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => setGot((s) => toggle(s, l.key))}
                      className={cn(
                        'flex min-h-14 w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-lg',
                        checked
                          ? 'border-border bg-surface-2 text-muted'
                          : 'border-border-strong bg-surface',
                      )}
                    >
                      <CheckBox checked={checked} />
                      <span className="min-w-24 shrink-0 font-bold tabular-nums">
                        {l.amount || '—'}
                      </span>
                      <span className={cn('min-w-0 flex-1', checked && 'line-through')}>
                        {l.name}
                        {l.note && <span className="text-base text-muted"> · {l.note}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {steps.length > 0 && (
          <section className="flex flex-col gap-2" aria-labelledby="cook-steps">
            <h2 id="cook-steps" className="text-lg font-bold">
              {t('recipes.sections.steps')}
            </h2>
            <ol className="flex flex-col gap-3">
              {steps.map((s) => {
                const checked = done.has(s.position)
                return (
                  <li key={s.position}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={`${t('recipes.fields.step', { n: s.position })}: ${s.body}`}
                      onClick={() => setDone((d) => toggle(d, s.position))}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg border px-4 py-4 text-left text-xl leading-snug',
                        checked
                          ? 'border-border bg-surface-2 text-muted'
                          : 'border-border-strong bg-surface',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-full text-base font-bold tabular-nums',
                          checked ? 'bg-success text-white' : 'bg-fg text-bg',
                        )}
                        aria-hidden
                      >
                        {checked ? <Check className="size-5" /> : s.position}
                      </span>
                      <span className="min-w-0 flex-1 text-pretty whitespace-pre-line">
                        {s.body}
                        {s.minutes !== null && (
                          <span className="block text-base font-semibold text-muted">
                            {t('recipes.minutes', { count: s.minutes })}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        )}
      </div>
    </div>
  )
}

function toggle<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-md border-2',
        checked ? 'border-success bg-success text-white' : 'border-border-strong',
      )}
    >
      {checked && <Check className="size-5" />}
    </span>
  )
}
