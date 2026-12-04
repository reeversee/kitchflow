import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import { Button, Field, Input } from '@/components/ui'
import { fold } from '@/lib/text'

interface PickerProduct {
  id: string
  name: string
}

/** Search-as-you-type product choice for forms (accent-insensitive, at most 8 matches). */
export function ProductPicker({
  products,
  value,
  onChange,
  label,
}: {
  products: readonly PickerProduct[]
  value: string
  onChange: (id: string) => void
  label: string
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const selected = products.find((p) => p.id === value)
  const needle = fold(search.trim())
  const matches = needle ? products.filter((p) => fold(p.name).includes(needle)).slice(0, 8) : []

  if (selected)
    return (
      <div className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-2">
        <span className="min-w-0">
          <span className="block text-sm text-muted">{label}</span>
          <span className="block font-semibold">{selected.name}</span>
        </span>
        <Button
          variant="ghost"
          onClick={() => {
            onChange('')
            setSearch('')
          }}
        >
          {t('expiry.fields.change')}
        </Button>
      </div>
    )

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        {/* The input is Field's direct child so the label is wired to it (name and focus). */}
        <Field label={label}>
          <Input
            type="search"
            value={search}
            autoComplete="off"
            enterKeyHint="search"
            placeholder={t('expiry.fields.productSearch')}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-11"
          />
        </Field>
        <span className="pointer-events-none absolute bottom-0 left-3.5 flex h-12 items-center text-muted">
          <Search className="size-5" aria-hidden />
        </span>
      </div>
      {search.trim() && (
        <ul className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
          {matches.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted">{t('expiry.fields.noProducts')}</li>
          ) : (
            matches.map((p) => (
              <li key={p.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    onChange(p.id)
                    setSearch('')
                  }}
                  className="flex min-h-12 w-full items-center px-4 text-left font-medium hover:bg-surface-2"
                >
                  {p.name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
