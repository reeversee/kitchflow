import { useTranslation } from 'react-i18next'
import { Hammer } from 'lucide-react'
import type { ModuleKey } from '@/features/restaurant/types'
import { StatePage } from './StatePage'

/** Honest placeholder: says the module is not built yet and stores nothing. */
export function PlannedModulePage({ module }: { module: ModuleKey }) {
  const { t } = useTranslation()
  const name = t(`nav.${module}`)
  return (
    <StatePage
      icon={<Hammer />}
      title={t('states.plannedTitle', { module: name })}
      body={t('states.plannedBody')}
    />
  )
}
