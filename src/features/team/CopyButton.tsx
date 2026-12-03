import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui'

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function CopyButton({
  text,
  variant = 'secondary',
}: {
  text: string
  variant?: 'secondary' | 'primary'
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant={variant}
      block
      icon={copied ? <Check className="size-[1.125rem]" /> : <Copy className="size-[1.125rem]" />}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 2000)
        }
      }}
    >
      {copied ? t('app.copied') : t('app.copy')}
    </Button>
  )
}
