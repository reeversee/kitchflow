import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ChevronRight, Clock, Plus } from 'lucide-react'
import {
  Alert,
  Button,
  EmptyState,
  Field,
  Input,
  ListSkeleton,
  Section,
  SegmentedControl,
  Sheet,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import {
  saveShiftTemplate,
  scheduleKeys,
  setScheduleVisibility,
  useScheduleVisibility,
  useShiftTemplates,
  type ShiftTemplate,
  type Visibility,
} from './api'
import { useScheduleError } from './display'
import { describeShift } from './logic'
import { draftFrom, draftShape, emptyDraft, ShiftFields, type ShiftDraft } from './ShiftFields'

export function ShiftTemplatesPage() {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useScheduleError()
  const templates = useShiftTemplates()
  const visibility = useScheduleVisibility()
  const [editing, setEditing] = useState<ShiftTemplate | 'new' | null>(null)
  const setVisibility = useMutation({
    mutationFn: (v: Visibility) => setScheduleVisibility(rid, v),
    onSuccess: () => toast.show(t('schedules.settings.saved')),
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: scheduleKeys.settings(rid) }),
  })
  const { can } = useRestaurant()
  if (!can('schedules.manage')) return <ForbiddenPage />
  const active = (templates.data ?? []).filter((x) => !x.archived_at)
  const archived = (templates.data ?? []).filter((x) => x.archived_at)

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-2">
        <Link
          to="/schedules"
          aria-label={t('app.back')}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="text-3xl font-bold tracking-[-0.025em] lg:text-4xl">
          {t('schedules.templates.title')}
        </h1>
      </header>

      {templates.isLoading ? (
        <ListSkeleton rows={3} />
      ) : templates.isError ? (
        <Alert tone="danger" title={t('states.errorTitle')} />
      ) : active.length === 0 ? (
        <EmptyState
          icon={<Clock className="size-6" aria-hidden />}
          title={t('schedules.templates.list')}
          body={t('schedules.templates.empty')}
          action={
            <Button onClick={() => setEditing('new')}>
              <Plus className="size-[1.125rem]" aria-hidden />
              {t('schedules.templates.new')}
            </Button>
          }
        />
      ) : (
        <Section
          title={t('schedules.templates.list')}
          actions={
            <Button variant="ghost" onClick={() => setEditing('new')}>
              <Plus className="size-[1.125rem]" aria-hidden />
              {t('schedules.templates.new')}
            </Button>
          }
        >
          {active.map((tpl) => (
            <TemplateRow key={tpl.id} template={tpl} onOpen={() => setEditing(tpl)} />
          ))}
        </Section>
      )}

      {archived.length > 0 && (
        <Section title={t('schedules.templates.archived')}>
          {archived.map((tpl) => (
            <TemplateRow key={tpl.id} template={tpl} onOpen={() => setEditing(tpl)} />
          ))}
        </Section>
      )}

      <Section title={t('schedules.settings.visibility')}>
        <div className="px-4 py-3">
          {visibility.isLoading ? (
            <ListSkeleton rows={1} />
          ) : (
            <SegmentedControl
              label={t('schedules.settings.visibility')}
              hideLabel
              value={
                setVisibility.isPending ? setVisibility.variables : (visibility.data ?? 'team')
              }
              onChange={(v) => setVisibility.mutate(v)}
              options={[
                { value: 'team', label: t('schedules.settings.team') },
                { value: 'own', label: t('schedules.settings.own') },
              ]}
            />
          )}
        </div>
      </Section>

      <p className="text-sm text-muted">{t('schedules.disclaimer')}</p>

      {editing && (
        <TemplateSheet
          template={editing === 'new' ? null : editing}
          nextOrder={Math.max(0, ...(templates.data ?? []).map((x) => x.sort_order)) + 1}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function TemplateRow({ template, onOpen }: { template: ShiftTemplate; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{template.name}</span>
        <span className="block text-sm text-muted tabular-nums">{describeShift(template)}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
    </button>
  )
}

function TemplateSheet({
  template,
  nextOrder,
  onClose,
}: {
  template: ShiftTemplate | null
  nextOrder: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useScheduleError()
  const [name, setName] = useState(template?.name ?? '')
  const [draft, setDraft] = useState<ShiftDraft>(template ? draftFrom(template) : emptyDraft())
  const [nameError, setNameError] = useState<string | undefined>()
  const [shiftError, setShiftError] = useState<string | undefined>()

  const save = useMutation({
    mutationFn: (values: Parameters<typeof saveShiftTemplate>[2]) =>
      saveShiftTemplate(rid, template?.id ?? null, values),
    onSuccess: (_, values) => {
      toast.show(
        values.archived_at !== undefined && template
          ? t('app.saved')
          : t('schedules.templates.saved'),
      )
      onClose()
    },
    onError: (e) => toast.show(errorMessage(e), { tone: 'error' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: scheduleKeys.templates(rid) }),
  })

  const values = () => {
    const result = draftShape(draft)
    const trimmed = name.trim()
    setNameError(trimmed ? undefined : t('schedules.errors.invalid_name'))
    setShiftError('error' in result ? t(`schedules.errors.${result.error}`) : undefined)
    if (!trimmed || 'error' in result) return null
    return { name: trimmed, sort_order: template?.sort_order ?? nextOrder, ...result.shape }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={template ? t('schedules.templates.edit') : t('schedules.templates.new')}
      closeLabel={t('app.close')}
      footer={
        <>
          {template && (
            <Button
              variant="secondary"
              disabled={save.isPending}
              onClick={() => {
                const v = values()
                if (v)
                  save.mutate({
                    ...v,
                    archived_at: template.archived_at ? null : new Date().toISOString(),
                  })
              }}
            >
              {template.archived_at
                ? t('schedules.templates.restore')
                : t('schedules.templates.archive')}
            </Button>
          )}
          <Button
            loading={save.isPending}
            onClick={() => {
              const v = values()
              if (v) save.mutate(v)
            }}
          >
            {t('app.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t('schedules.templates.name')} error={nameError}>
          <Input
            value={name}
            maxLength={40}
            placeholder={t('schedules.templates.namePlaceholder')}
            onChange={(e) => {
              setName(e.target.value)
              setNameError(undefined)
            }}
          />
        </Field>
        <ShiftFields
          value={draft}
          onChange={(next) => {
            setDraft(next)
            setShiftError(undefined)
          }}
          error={shiftError}
        />
      </div>
    </Sheet>
  )
}
