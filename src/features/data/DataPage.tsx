import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Download, FileCheck2, FileSpreadsheet, Upload } from 'lucide-react'
import { Alert, Badge, Button, PageHeader, Section, SegmentedControl } from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ForbiddenPage } from '@/components/system/ForbiddenPage'
import { localDate } from '@/features/operations/api'
import { useActiveMembership, useRestaurant } from '@/features/restaurant/RestaurantProvider'
import { csvDocument, downloadFile, fileSlug } from '@/lib/csv'
import { env } from '@/lib/env'
import { rpcErrorCode } from '@/lib/errors'
import { formatCalendarDate, formatDateTime } from '@/lib/format'
import { useOperationId } from '@/lib/useOperationId'
import { fetchExport, importCatalog, type ImportResult } from './api'
import { checkExport, sealExport, type CheckResult } from './exportFile'
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  parseImport,
  TEMPLATE_COLUMNS,
  type ImportKind,
} from './importRows'
import { buildSheets, loose, zipSheets } from './sheets'

export function DataPage() {
  const { t } = useTranslation()
  const { can } = useRestaurant()
  const canExport = can('data.export')
  const canImport = can('data.import')
  if (!canExport && !canImport) return <ForbiddenPage />
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('data.title')} description={t('data.intro')} />
      {canExport && <ExportSection />}
      {canExport && <CheckSection />}
      {canImport && <ImportSection />}
    </div>
  )
}

/** A file picker that looks and behaves like a button (≥ 44 px, keyboard focus visible). */
function FilePick({
  label,
  accept,
  onFile,
  disabled,
}: {
  label: string
  accept: string
  onFile: (file: File) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <label
      htmlFor={id}
      className="inline-flex h-11 cursor-pointer items-center gap-2 self-start rounded-md border border-border-strong bg-surface px-4 text-[0.9375rem] font-medium text-fg shadow-xs focus-within:ring-2 focus-within:ring-primary/40 hover:bg-surface-2 has-disabled:cursor-not-allowed has-disabled:text-subtle"
    >
      <Upload className="size-4" aria-hidden />
      {label}
      <input
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </label>
  )
}

function Block({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 p-4">{children}</div>
}

const stamp = () => new Date().toISOString().slice(0, 10)

/** How much of the logs goes in the copy (catalogues and settings always complete). */
type Period = 'recent' | 'year' | 'all'
const PERIOD_DAYS: Record<Exclude<Period, 'all'>, number> = { recent: 90, year: 365 }

function ExportSection() {
  const { t } = useTranslation()
  const m = useActiveMembership()
  const toast = useToast()
  const [period, setPeriod] = useState<Period>('year')
  const download = useMutation({
    mutationFn: async (as: 'json' | 'sheets') => {
      const from = period === 'all' ? null : localDate(m.timezone, -PERIOD_DAYS[period])
      const file = await fetchExport(m.restaurant_id, from)
      const base = `kitchflow-${fileSlug(m.restaurant_name) || 'restaurante'}-${stamp()}`
      if (as === 'json') {
        downloadFile(`${base}.json`, await sealExport(file, env.appVersion), 'application/json')
      } else {
        const zip = zipSheets(buildSheets(file, t))
        downloadFile(`${base}.zip`, new Blob([zip as Uint8Array<ArrayBuffer>]), 'application/zip')
      }
    },
    onSuccess: () => toast.show(t('data.export.done')),
    onError: (error) =>
      toast.show(
        rpcErrorCode(error) === 'rate_limited'
          ? t('data.export.rateLimited')
          : t('data.export.failed'),
        { tone: 'error' },
      ),
  })
  return (
    <Section title={t('data.export.title')} description={t('data.export.body')}>
      <Block>
        <SegmentedControl
          label={t('data.export.period')}
          value={period}
          options={[
            { value: 'recent', label: t('data.export.periods.recent') },
            { value: 'year', label: t('data.export.periods.year') },
            { value: 'all', label: t('data.export.periods.all') },
          ]}
          onChange={setPeriod}
        />
        <p className="text-sm text-muted">{t('data.export.periodHelp')}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<Download className="size-4" aria-hidden />}
            loading={download.isPending && download.variables === 'json'}
            disabled={download.isPending}
            onClick={() => download.mutate('json')}
          >
            {t('data.export.json')}
          </Button>
          <Button
            variant="secondary"
            icon={<FileSpreadsheet className="size-4" aria-hidden />}
            loading={download.isPending && download.variables === 'sheets'}
            disabled={download.isPending}
            onClick={() => download.mutate('sheets')}
          >
            {t('data.export.sheets')}
          </Button>
        </div>
        <p className="text-sm text-muted">{t('data.export.confidential')}</p>
      </Block>
    </Section>
  )
}

const SHOWN_COUNTS = [
  'members',
  'products',
  'inventory_movements',
  'suppliers',
  'purchase_orders',
  'checklist_runs',
  'temperature_records',
  'product_lots',
  'waste_records',
  'recipes',
  'schedule_entries',
] as const

function CheckSection() {
  const { t } = useTranslation()
  const m = useActiveMembership()
  const [result, setResult] = useState<CheckResult | 'tooBig' | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Section title={t('data.check.title')} description={t('data.check.body')}>
      <Block>
        <FilePick
          label={t('data.check.pick')}
          accept=".json,application/json"
          disabled={busy}
          onFile={async (file) => {
            setBusy(true)
            try {
              setResult(file.size > 200_000_000 ? 'tooBig' : await checkExport(await file.text()))
            } finally {
              setBusy(false)
            }
          }}
        />
        {result === 'tooBig' && <Alert tone="danger">{t('data.check.tooBig')}</Alert>}
        {result && result !== 'tooBig' && !result.ok && (
          <Alert tone="danger" title={t('data.check.notValid')}>
            {t(`data.check.problems.${result.problem}`)}
          </Alert>
        )}
        {result && result !== 'tooBig' && result.ok && (
          <Alert
            tone="success"
            title={t('data.check.ok', {
              restaurant: result.restaurant,
              date: formatDateTime(result.exportedAt, m.timezone),
            })}
          >
            <p>
              {result.historyFrom
                ? t('data.check.historyFrom', {
                    date: formatCalendarDate(result.historyFrom),
                  })
                : t('data.check.historyAll')}
            </p>
            <ul className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              {SHOWN_COUNTS.map((name) => (
                <li key={name}>
                  {t(`data.check.counts.${name}`, { count: result.counts[name] ?? 0 })}
                </li>
              ))}
            </ul>
          </Alert>
        )}
      </Block>
    </Section>
  )
}

type Prepared = {
  /** Bound to the restaurant and kind it was previewed for: switching either hides it. */
  restaurantId: string
  kind: ImportKind
  fileName: string
  rows: Record<string, unknown>[]
  ignored: string[]
  preview: ImportResult
}

function ImportSection() {
  const { t } = useTranslation()
  const lt = loose(t)
  const m = useActiveMembership()
  const toast = useToast()
  const queryClient = useQueryClient()
  const operationId = useOperationId()
  const [kind, setKind] = useState<ImportKind>('products')
  const [problem, setProblem] = useState<string | null>(null)
  const [stored, setPrepared] = useState<Prepared | null>(null)
  // A late preview for another restaurant or kind (switched while it loaded) is never shown.
  const prepared = stored?.restaurantId === m.restaurant_id && stored.kind === kind ? stored : null

  const reset = () => {
    setProblem(null)
    setPrepared(null)
  }

  const preview = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > IMPORT_MAX_BYTES) throw new Error('too_big')
      const parsed = parseImport(kind, await file.text())
      if (parsed.missingName) throw new Error('missing_name')
      if (!parsed.rows.length) throw new Error('no_rows')
      if (parsed.rows.length > IMPORT_MAX_ROWS) throw new Error('too_many_rows')
      const restaurantId = m.restaurant_id
      const result = await importCatalog(restaurantId, kind, parsed.rows, { dryRun: true })
      return {
        restaurantId,
        kind,
        fileName: file.name,
        rows: parsed.rows,
        ignored: parsed.ignored,
        preview: result,
      }
    },
    onMutate: reset,
    onSuccess: setPrepared,
    onError: (error) => {
      const code =
        error instanceof Error && !('code' in error) ? error.message : rpcErrorCode(error)
      setProblem(
        ['too_big', 'missing_name', 'no_rows', 'too_many_rows', 'rate_limited'].includes(code)
          ? lt(`data.import.problems.${code}`, { max: IMPORT_MAX_ROWS })
          : t('data.import.problems.failed'),
      )
    },
  })

  const run = useMutation({
    mutationFn: async (p: Prepared) =>
      importCatalog(p.restaurantId, p.kind, p.rows, {
        dryRun: false,
        operationId: operationId(`${p.restaurantId}:${p.kind}:${JSON.stringify(p.rows)}`),
        preview: p.preview.preview,
      }),
    onSuccess: (result, p) => {
      toast.show(
        t(`data.import.imported.${p.kind}`, {
          count: result.replayed ? p.preview.new : (result.imported ?? 0),
        }),
      )
      reset()
      // Products bring categories, locations and supplier links; requirements depend on both.
      for (const prefix of ['inventory', 'suppliers', 'purchasing'])
        void queryClient.invalidateQueries({ queryKey: [prefix] })
    },
    onError: (error) => {
      const code = rpcErrorCode(error)
      // The catalogue changed since the preview (e.g. someone added one of these names): preview again.
      setProblem(
        code === 'invalid_rows' || code === 'preview_stale'
          ? t('data.import.problems.changed')
          : code === 'rate_limited'
            ? t('data.import.problems.rate_limited')
            : t('data.import.problems.failed'),
      )
      setPrepared(null)
    },
  })

  const downloadTemplate = () => {
    const header = TEMPLATE_COLUMNS[kind].map((c) => lt(`data.import.columns.${kind}.${c}`))
    downloadFile(
      `${t(`data.import.templateName.${kind}`)}.csv`,
      csvDocument([header]),
      'text/csv;charset=utf-8',
    )
  }

  const p = prepared?.preview
  const invalidRows = p?.rows.filter((r) => r.status === 'invalid') ?? []

  return (
    <Section title={t('data.import.title')} description={t('data.import.body')}>
      <Block>
        <SegmentedControl
          label={t('data.import.kind')}
          value={kind}
          options={[
            { value: 'products', label: t('data.import.products') },
            { value: 'suppliers', label: t('data.import.suppliers') },
          ]}
          onChange={(v) => {
            setKind(v)
            reset()
          }}
        />
        <p className="text-sm text-muted">{t(`data.import.help.${kind}`)}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            icon={<FileSpreadsheet className="size-4" aria-hidden />}
            onClick={downloadTemplate}
          >
            {t('data.import.template')}
          </Button>
          <FilePick
            label={preview.isPending ? t('data.import.checking') : t('data.import.pick')}
            accept=".csv,text/csv,text/plain"
            disabled={preview.isPending || run.isPending}
            onFile={(file) => preview.mutate(file)}
          />
        </div>
        <p className="text-sm text-muted">{t('data.import.excelHint')}</p>

        {problem && <Alert tone="danger">{problem}</Alert>}

        {prepared && p && (
          <div className="flex flex-col gap-3" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <FileCheck2 className="size-5 text-muted" aria-hidden />
              <span className="font-medium">{prepared.fileName}</span>
              <Badge tone="success">{t('data.import.summary.new', { count: p.new })}</Badge>
              {p.exists > 0 && (
                <Badge tone="neutral">{t('data.import.summary.exists', { count: p.exists })}</Badge>
              )}
              {p.invalid > 0 && (
                <Badge tone="danger">
                  {t('data.import.summary.invalid', { count: p.invalid })}
                </Badge>
              )}
            </div>
            {prepared.ignored.length > 0 && (
              <Alert tone="warning">
                {t('data.import.ignored', { columns: prepared.ignored.join(', ') })}
              </Alert>
            )}
            {p.new_categories.length > 0 && (
              <p className="text-sm">
                {t('data.import.newCategories', { names: p.new_categories.join(', ') })}
              </p>
            )}
            {p.new_locations.length > 0 && (
              <p className="text-sm">
                {t('data.import.newLocations', { names: p.new_locations.join(', ') })}
              </p>
            )}
            {p.exists > 0 && <p className="text-sm text-muted">{t('data.import.existsHint')}</p>}
            {invalidRows.length > 0 && (
              <Alert tone="danger" title={t('data.import.fixFirst')}>
                <ul className="mt-1 flex flex-col gap-1">
                  {invalidRows.slice(0, 50).map((r) => (
                    <li key={r.row}>
                      {t('data.import.rowError', {
                        // +1: the header is line 1 of the spreadsheet.
                        line: r.row + 1,
                        name: r.name || '—',
                        errors: r.errors
                          .map((e) => lt(`data.import.errors.${e}`, { defaultValue: e }))
                          .join(' · '),
                      })}
                    </li>
                  ))}
                </ul>
                {invalidRows.length > 50 && (
                  <p className="mt-1">
                    {t('data.import.moreErrors', { count: invalidRows.length - 50 })}
                  </p>
                )}
              </Alert>
            )}
            {p.invalid === 0 && p.new === 0 && <Alert>{t('data.import.nothingNew')}</Alert>}
            {p.invalid === 0 && p.new > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button loading={run.isPending} onClick={() => run.mutate(prepared)}>
                  {t(`data.import.confirm.${kind}`, { count: p.new })}
                </Button>
                <Button variant="ghost" disabled={run.isPending} onClick={reset}>
                  {t('app.cancel')}
                </Button>
              </div>
            )}
          </div>
        )}
        <p className="text-sm">
          <Link
            to={kind === 'products' ? '/inventory' : '/suppliers'}
            className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline"
          >
            {t(`data.import.goTo.${kind}`)}
          </Link>
        </p>
      </Block>
    </Section>
  )
}
