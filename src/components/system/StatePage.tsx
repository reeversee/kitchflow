import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui'

export function StatePage({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode
  title: string
  body: ReactNode
  action?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-[60dvh] items-center justify-center">
      <EmptyState
        titleAs="h1"
        icon={icon}
        title={title}
        body={body}
        action={
          action ?? (
            <Link
              to="/"
              className="inline-flex h-11 items-center rounded-md px-4 font-semibold text-accent hover:bg-primary-soft"
            >
              {t('states.goHome')}
            </Link>
          )
        }
      />
    </div>
  )
}
