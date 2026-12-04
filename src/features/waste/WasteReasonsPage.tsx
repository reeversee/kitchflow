import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Pencil, Plus } from 'lucide-react'
import {
  Alert,
  Button,
  Field,
  IconButton,
  Input,
  ListSkeleton,
  Section,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { saveReason, useWasteReasons, wasteKeys, type WasteReason } from './api'

/** Leads rename, add and archive reasons. Records keep pointing at archived ones. */
export function WasteReasonsPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const { restaurant_id: rid } = useActiveMembership()
  const reasons = useWasteReasons()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<{ id: string | null; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const failed = (e: { code?: string }) =>
    e.code === '23505' ? t('waste.reasons.duplicate') : t('inventory.saveError')
  const refresh = () => void queryClient.invalidateQueries({ queryKey: wasteKeys.reasons(rid) })

  const save = useMutation({
    mutationFn: (d: { id: string | null; name: string }) => {
      const rows = reasons.data ?? []
      return saveReason(
        rid,
        d.id,
        d.id
          ? { name: d.name.trim() }
          : {
              name: d.name.trim(),
              sort_order: Math.max(0, ...rows.map((r) => r.sort_order)) + 10,
            },
      )
    },
    onSuccess: () => {
      toast.show(t('waste.reasons.saved'))
      setDraft(null)
      refresh()
    },
    onError: (e: { code?: string }) => setError(failed(e)),
  })
  const archive = useMutation({
    mutationFn: ({ r, archived }: { r: WasteReason; archived: boolean }) =>
      saveReason(rid, r.id, { archived_at: archived ? new Date().toISOString() : null }),
    onSuccess: refresh,
    onError: (e: { code?: string }) => toast.show(failed(e), { tone: 'error' }),
  })

  if (!can('waste.manage')) return <ForbiddenPage />
  const active = (reasons.data ?? []).filter((r) => !r.archived_at)
  const archived = (reasons.data ?? []).filter((r) => r.archived_at)
  const openNew = () => {
    setError(null)
    setDraft({ id: null, name: '' })
  }

  return (
    <div className="flex flex-col gap-5 pb-8">
      <header className="flex items-center gap-2">
        <Link
          to="/waste"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="flex-1 text-xl font-bold tracking-[-0.02em]">{t('waste.reasons.title')}</h1>
      </header>

      {reasons.isLoading ? (
        <ListSkeleton />
      ) : reasons.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : (
        <>
          <Section>
            {active.map((r) => (
              <div key={r.id} className="flex min-h-14 items-center gap-2 py-1 pr-2 pl-4">
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                <IconButton
                  label={`${t('waste.reasons.rename')}: ${r.name}`}
                  icon={<Pencil className="size-[1.125rem]" />}
                  onClick={() => {
                    setError(null)
                    setDraft({ id: r.id, name: r.name })
                  }}
                />
                {/* "Otros" stays: lot withdrawals without a matching reason are filed there. */}
                {r.code !== 'other' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => archive.mutate({ r, archived: true })}
                  >
                    {t('waste.reasons.archive')}
                  </Button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={openNew}
              className="flex min-h-14 w-full items-center gap-3 px-4 font-semibold text-accent hover:bg-surface-2"
            >
              <Plus className="size-5" aria-hidden />
              {t('waste.reasons.new')}
            </button>
          </Section>
          {archived.length > 0 && (
            <Section title={t('waste.reasons.archived')}>
              {archived.map((r) => (
                <div key={r.id} className="flex min-h-14 items-center gap-2 py-1 pr-2 pl-4">
                  <span className="flex-1 truncate text-muted">{r.name}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => archive.mutate({ r, archived: false })}
                  >
                    {t('waste.reasons.restore')}
                  </Button>
                </div>
              ))}
            </Section>
          )}
        </>
      )}

      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? t('waste.reasons.rename') : t('waste.reasons.new')}
        closeLabel={t('app.close')}
        footer={
          <Button
            loading={save.isPending}
            disabled={!draft?.name.trim()}
            onClick={() => draft && save.mutate(draft)}
          >
            {t('app.save')}
          </Button>
        }
      >
        {draft && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (draft.name.trim()) save.mutate(draft)
            }}
          >
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label={t('waste.reasons.name')}>
              <Input
                value={draft.name}
                maxLength={60}
                autoFocus
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
          </form>
        )}
      </Sheet>
    </div>
  )
}
