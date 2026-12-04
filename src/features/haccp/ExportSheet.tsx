import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Download } from 'lucide-react'
import { Alert, Button, Field, Input, Sheet } from '@/components/ui'
import { localDate } from '@/features/operations/api'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { supabase } from '@/lib/supabase'
import { fetchMonth, useEquipment } from './api'
import { buildCsv } from './export'

async function namesFor(ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))]
  if (unique.length === 0) return new Map<string, string>()
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name')
    .in('id', unique)
  if (error) throw error
  return new Map(
    (data as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]),
  )
}

/** Monthly CSV of APPCC temperature records, generated on the device (nothing is uploaded). */
export function ExportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const { restaurant_id: rid, restaurant_name, timezone } = useActiveMembership()
  const equipment = useEquipment()
  const [month, setMonth] = useState(() => localDate(timezone).slice(0, 7))
  const [empty, setEmpty] = useState(false)

  const download = useMutation({
    mutationFn: async () => {
      setEmpty(false)
      // Never export rows without equipment names: require the equipment list first.
      if (!equipment.data) throw new Error('equipment_unavailable')
      const { records, actions } = await fetchMonth(rid, month)
      const names = await namesFor([
        ...records.map((r) => r.recorded_by),
        ...actions.map((a) => a.reviewed_by),
      ])
      const { csv, rows } = buildCsv({
        month,
        timeZone: timezone,
        lang: i18n.language,
        records,
        actions,
        equipment: equipment.data,
        names,
        labels: {
          ...t('haccp.csv', { returnObjects: true }),
          inRange: t('haccp.inRange'),
          outOfRange: t('haccp.outOfRange'),
        },
      })
      if (rows === 0) {
        setEmpty(true)
        return
      }
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `appcc-${restaurant_name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}-${month}.csv`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
  })

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('haccp.exportTitle')}
      description={t('haccp.exportBody')}
      closeLabel={t('app.close')}
      footer={
        <Button
          size="lg"
          icon={<Download className="size-[1.125rem]" />}
          loading={download.isPending}
          disabled={!/^\d{4}-\d{2}$/.test(month)}
          onClick={() => download.mutate()}
        >
          {t('haccp.download')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t('haccp.month')}>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
        {empty && <Alert tone="info">{t('haccp.exportEmpty')}</Alert>}
        {(download.isError || equipment.isError) && (
          <Alert tone="danger">{t('states.errorTitle')}</Alert>
        )}
      </div>
    </Sheet>
  )
}
