import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Document } from '../../../../shared/documents'
import { t } from '../../../../shared/i18n'
import type { PromptAnswer } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import { Prose } from '../chat/Prose'
import { Select } from '../ui/Select'
import { Button, IconButton } from '../ui/Button'

type Props = {
  /** A thread de onde vêm os documentos. */
  id: string
  documents: Document[]
  shown?: Document
  /** Muda quando o agente pode ter mexido na pasta. */
  version: number
  onChoose: (id: string) => void
  /** Presente quando o plano mostrado espera uma resposta. */
  onAnswer?: (answer: PromptAnswer) => void
  onClose: () => void
}

const titleOf = (document: Document): string => document.title || t('Plan')

/** Planos e Markdown da thread, ao lado da conversa. */
export function DocumentsPanel({ id, documents, shown, version, onChoose, onAnswer, onClose }: Props) {
  return (
    <aside className="changes documents" aria-label={t('Plans and documents')}>
      <div className="topbar changes-top">
        {shown && documents.length > 1 ? (
          <Select
            aria-label={t('Document')}
            value={shown.id}
            onChange={onChoose}
            options={[...documents].reverse().map((document) => ({
              value: document.id,
              label: titleOf(document),
              description: document.kind === 'plan' ? t('Plan') : document.path
            }))}
          />
        ) : (
          <h2 className="truncate">{shown ? titleOf(shown) : t('Plans and documents')}</h2>
        )}
        <IconButton title={t('Close (Esc)')} label={t('Close')} onClick={onClose}>
          <X />
        </IconButton>
      </div>
      {/* A chave volta a rolagem ao começo ao trocar de documento. */}
      <div key={`${id}:${shown?.id}`} className="documents-body" tabIndex={0} role="region" aria-label={shown ? titleOf(shown) : t('Plans and documents')}>
        {!shown && <p className="changes-empty">{t('Plans and Markdown files written in this thread appear here.')}</p>}
        {shown?.kind === 'plan' && <Prose text={shown.text} />}
        {shown?.kind === 'markdown' && <MarkdownFile id={id} path={shown.path} version={version} />}
      </div>
      {onAnswer && (
        <div className="documents-actions">
          <Button onClick={() => onAnswer({ type: 'deny' })}>{t('Deny')}</Button>
          <Button variant="primary" onClick={() => onAnswer({ type: 'allow' })}>
            {t('Follow the plan')}
          </Button>
        </div>
      )}
    </aside>
  )
}

function MarkdownFile({ id, path, version }: { id: string; path: string; version: number }) {
  const [file, setFile] = useState<{ text: string } | { error: string }>()
  useEffect(() => {
    let stale = false
    window.ade
      .readDocument(id, path)
      .then((text) => ({ text }), (cause: unknown) => ({ error: errorMessage(cause) }))
      .then((next) => !stale && setFile(next))
    return () => {
      stale = true
    }
  }, [id, path, version])
  if (!file) return <p className="changes-empty">{t('Loading…')}</p>
  if ('error' in file) return <p className="changes-empty">{file.error}</p>
  // O cabeçalho YAML é para programas, não para leitura.
  return <Prose text={file.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')} />
}
