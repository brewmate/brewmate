import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../../../shared/i18n'
import { IconButton } from './Button'

const COPIED_MS = 1500

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <IconButton type="button" label={copied ? t('Copied') : label} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
      {copied ? <Check /> : <Copy />}
    </IconButton>
  )
}
