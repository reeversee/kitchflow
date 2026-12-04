import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/cn'
import type { Allergen, AllergenStatus } from './api'

/** Selected answers get the status colour AND a strong border: unmistakable in light and dark. */
const CHOICE_SELECTED: Record<AllergenStatus, string> = {
  contains: 'border-danger bg-danger-soft text-danger',
  may_contain: 'border-warning bg-warning-soft text-warning',
  free: 'border-success bg-success-soft text-success',
  pending: 'border-fg bg-surface-2 text-fg',
}

export function AllergenChoice({
  allergen,
  value,
  onChange,
  hint,
}: {
  allergen: Allergen
  value: AllergenStatus
  onChange: (value: AllergenStatus) => void
  /** Extra line under the name (e.g. what the ingredients suggest). */
  hint?: string
}) {
  const { t } = useTranslation()
  const options: { value: AllergenStatus; label: string }[] = [
    { value: 'contains', label: t('allergens.status.contains') },
    { value: 'may_contain', label: t('allergens.short.may_contain') },
    { value: 'free', label: t('allergens.status.free') },
    { value: 'pending', label: t('allergens.status.pending') },
  ]
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-semibold">{t(`allergens.names.${allergen}`)}</legend>
      {hint && <p className="-mt-1 text-sm text-muted">{hint}</p>}
      <div className="grid grid-cols-4 gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-h-12 rounded-md border-2 px-1 text-sm leading-tight font-semibold text-balance',
              value === o.value
                ? CHOICE_SELECTED[o.value]
                : 'border-border bg-surface text-muted hover:text-fg',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
