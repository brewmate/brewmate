import type { ReactNode } from 'react'
import { t } from '../../../../shared/i18n'
import { CopyButton } from './CopyButton'

type Props = {
  code: string
  language?: string
  /** Goes before the copy button. */
  actions?: ReactNode
}

export function CodeBlock({ code, language, actions }: Props) {
  return (
    <div className="code-block">
      <header>
        <span>{language}</span>
        {actions}
        <CopyButton text={code} label={t('Copy the code')} />
      </header>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}
